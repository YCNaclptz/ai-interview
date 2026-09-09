import { lookup as dnsLookup } from "node:dns/promises";
import type { IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import type { RequestOptions } from "node:https";
import { isIP } from "node:net";
import type { ProviderId } from "./types";

/** 固定 provider 的服務位置；custom 不會使用環境變數或其他註冊表覆寫。 */
export const OPENAI_BASE_URL = "https://api.openai.com/v1";
export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

/** 面試模型呼叫可用的 provider operation。 */
export type ProviderOperation = "chat" | "models";

/** `/models` 不需要模型名稱，但共用同一份 provider URL 驗證。 */
export interface ProviderEndpointInput {
  id: ProviderId;
  model?: string;
  baseUrl?: string;
}

/** 上游請求逾時；Route Handler 會將它轉成 HTTP 504。 */
export class ProviderTimeoutError extends Error {
  constructor() {
    super("provider request timed out");
    this.name = "ProviderTimeoutError";
  }
}

/** provider 選擇或 custom URL 不符合公開輸入契約。 */
export class ProviderValidationError extends Error {
  constructor() {
    super("invalid provider configuration");
    this.name = "ProviderValidationError";
  }
}

/** DNS 解析本身失敗；不同於已解析出私有位址的 SSRF 驗證失敗。 */
export class ProviderDnsError extends Error {
  constructor() {
    super("provider DNS resolution failed");
    this.name = "ProviderDnsError";
  }
}

/** 上游 HTTP、TLS、JSON 或傳輸錯誤；只保留可安全映射的 HTTP status。 */
export class ProviderUpstreamError extends Error {
  readonly status?: number;

  constructor(status?: number) {
    super("provider upstream request failed");
    this.name = "ProviderUpstreamError";
    this.status =
      typeof status === "number" && Number.isInteger(status) && status > 0
        ? status
        : undefined;
  }
}

/** 上游本文超過本服務允許的解析上限。 */
export class ProviderResponseTooLargeError extends Error {
  constructor() {
    super("provider response too large");
    this.name = "ProviderResponseTooLargeError";
  }
}

const MAX_PROVIDER_MODEL_LENGTH = 256;
const MAX_API_KEY_LENGTH = 4_096;
const MODEL_ENDPOINT_PATH = "models";
const CHAT_ENDPOINT_PATH = "chat/completions";

/** 只接受不含空白的 Bearer credential，避免 header 解析歧義。 */
export function parseBearerApiKey(value: string | null): string {
  const match = /^Bearer ([^\s]+)$/i.exec(value?.trim() ?? "");
  if (!match || match[1].length > MAX_API_KEY_LENGTH) {
    throw new ProviderValidationError();
  }

  return match[1];
}

/** 將上游狀態收斂為公開 API 的固定錯誤集合。 */
export function mapProviderUpstreamStatus(
  status: number | undefined,
): 400 | 401 | 404 | 429 | 502 | 504 {
  if (
    status === 400 ||
    status === 404 ||
    status === 429 ||
    status === 502 ||
    status === 504
  ) {
    return status;
  }
  if (status === 401 || status === 403) {
    return 401;
  }
  if (status === 408) {
    return 504;
  }
  return 502;
}

/**
 * 檢查 custom base URL 的 SSRF 輸入邊界。
 *
 * 只允許 HTTPS 的預設 443 port，保留 pathname 作為 API path prefix；query、hash、
 * userinfo 與 IP literal 都拒絕，讓後續 DNS 檢查只處理 hostname。
 */
export function validateCustomBaseUrl(value: string): URL {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new ProviderValidationError();
  }

  // URL normalisation drops an empty trailing `?`/`#`; inspect raw input first
  // so those delimiters cannot bypass the no-query/no-fragment contract.
  const trimmedValue = value.trim();
  if (trimmedValue.includes("?") || trimmedValue.includes("#")) {
    throw new ProviderValidationError();
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmedValue);
  } catch {
    throw new ProviderValidationError();
  }

  const hostname = normalizeHostname(parsed.hostname);
  if (
    parsed.protocol !== "https:" ||
    parsed.port !== "" ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.search !== "" ||
    parsed.hash !== "" ||
    hostname.length === 0 ||
    isIP(hostname) !== 0
  ) {
    throw new ProviderValidationError();
  }

  return parsed;
}

/**
 * 驗證 provider shape，並拒絕 fixed provider 的 base URL 覆寫。
 *
 * URL 的 DNS 公開性會在每次實際 custom request 時重新檢查；此函式只處理不需要
 * 網路的 shape/URL syntax 驗證，方便 Route Handler 先回傳 400。
 */
export function validateProviderInput(
  input: ProviderEndpointInput,
  requireModel = false,
): void {
  if (
    input === null ||
    typeof input !== "object" ||
    (input.id !== "openai" &&
      input.id !== "openrouter" &&
      input.id !== "custom")
  ) {
    throw new ProviderValidationError();
  }

  if (input.model !== undefined) {
    if (
      typeof input.model !== "string" ||
      input.model.trim().length === 0 ||
      input.model.trim().length > MAX_PROVIDER_MODEL_LENGTH
    ) {
      throw new ProviderValidationError();
    }
  } else if (requireModel) {
    throw new ProviderValidationError();
  }

  if (input.id === "custom") {
    if (input.baseUrl === undefined) {
      throw new ProviderValidationError();
    }

    validateCustomBaseUrl(input.baseUrl);
    return;
  }

  if (input.baseUrl !== undefined) {
    throw new ProviderValidationError();
  }
}

/** 依固定 provider 或已驗證的 custom base URL 建立單一上游 endpoint。 */
export function getProviderEndpoint(
  input: ProviderEndpointInput,
  operation: ProviderOperation,
): URL {
  validateProviderInput(input, operation === "chat");

  let baseUrl: URL;
  if (input.id === "openai") {
    baseUrl = new URL(OPENAI_BASE_URL);
  } else if (input.id === "openrouter") {
    baseUrl = new URL(OPENROUTER_BASE_URL);
  } else {
    // validateProviderInput 已確認 custom baseUrl 存在且符合 syntax。
    baseUrl = validateCustomBaseUrl(input.baseUrl as string);
  }

  const suffix = operation === "chat" ? CHAT_ENDPOINT_PATH : MODEL_ENDPOINT_PATH;
  const prefix = baseUrl.pathname.replace(/\/+$/, "");
  baseUrl.pathname = `${prefix}/${suffix}`;
  baseUrl.search = "";
  baseUrl.hash = "";
  return baseUrl;
}

/** DNS lookup 回傳的已通過公開位址檢查結果。 */
export interface ResolvedPublicAddress {
  address: string;
  family: 4 | 6;
}

/** Node 內建測試 harness 使用的窄範圍 transport seam；正式呼叫採下方預設實作。 */
export interface ProviderRequestDependencies {
  resolveAddress?: (
    hostname: string,
    signal?: AbortSignal,
  ) => Promise<ResolvedPublicAddress>;
  sendPinnedHttps?: (
    endpoint: URL,
    resolved: ResolvedPublicAddress,
    apiKey: string,
    method: "GET" | "POST",
    body: string | undefined,
    maxResponseBytes: number,
    signal: AbortSignal,
  ) => Promise<string>;
}

/** 驗證 DNS 的全部答案，並選出這次連線要固定的第一個公開位址。 */
export function selectPublicAddress(
  addresses: ReadonlyArray<{ address: string; family: number }>,
): ResolvedPublicAddress {
  if (addresses.length === 0) {
    throw new ProviderDnsError();
  }

  if (
    addresses.some(
      (entry) =>
        (entry.family !== 4 && entry.family !== 6) ||
        !isPublicAddress(entry.address),
    )
  ) {
    throw new ProviderValidationError();
  }

  const first = addresses[0];
  if (first.family !== 4 && first.family !== 6) {
    throw new ProviderValidationError();
  }

  return { address: first.address, family: first.family };
}

/**
 * 每次 custom request 重新解析 hostname，並要求所有答案都是公開位址。
 *
 * 同一 hostname 同時回傳公開 A 與 AAAA 是正常的 dual-stack 配置；真正拒絕的是
 * 任何一筆非公開位址，避免 caller 只挑出其中一筆而繞過 SSRF guard。
 */
export async function resolvePublicAddress(
  hostname: string,
  signal?: AbortSignal,
): Promise<ResolvedPublicAddress> {
  if (signal?.aborted) {
    throw new ProviderTimeoutError();
  }

  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await dnsLookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new ProviderDnsError();
  }

  // dns.lookup itself is not cancellable; this post-check guarantees a late
  // result cannot proceed to a socket or expose the Authorization header.
  if (signal?.aborted) {
    throw new ProviderTimeoutError();
  }

  return selectPublicAddress(addresses);
}

/**
 * 供窄範圍測試與 DNS guard 共用的公開 IP 判斷；private、loopback、link-local、
 * multicast、documentation、benchmark、unspecified 與 IPv4-mapped IPv6 都拒絕。
 */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) {
    return isPublicIpv4(address);
  }

  if (family === 6) {
    return isPublicIpv6(address);
  }

  return false;
}

/** 從 provider `/models` payload 取出排序後最多 1,000 個去重模型 ID。 */
export function normalizeModelIds(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const seen = new Set<string>();
  const ids: string[] = [];
  for (const item of value) {
    const candidate =
      typeof item === "string"
        ? item
        : isJsonRecord(item) && typeof item.id === "string"
          ? item.id
          : "";
    const id = candidate.trim();
    if (
      id.length > 0 &&
      id.length <= MAX_PROVIDER_MODEL_LENGTH &&
      !seen.has(id)
    ) {
      seen.add(id);
      ids.push(id);
    }

  }

  return ids.sort().slice(0, 1_000);
}

/**
 * 以 provider selection 呼叫固定或 custom endpoint。
 *
 * fixed 與 custom request 都不使用 global fetch：先完成本次 DNS 公開性檢查，再用固定 lookup
 * callback 連線到該位址，同時以原始 hostname 作 TLS SNI 與 HTTP Host；Node HTTPS 本身不會追蹤 redirect。
 */
export async function requestProviderJson(
  input: ProviderEndpointInput,
  apiKey: string,
  operation: ProviderOperation,
  body: unknown | undefined,
  options: { timeoutMs: number; maxResponseBytes: number },
  dependencies: ProviderRequestDependencies = {},
): Promise<unknown> {
  validateProviderInput(input, operation === "chat");
  if (
    typeof apiKey !== "string" ||
    apiKey.length === 0 ||
    apiKey.length > MAX_API_KEY_LENGTH ||
    /\s/.test(apiKey)
  ) {
    throw new ProviderValidationError();
  }
  if (
    !Number.isFinite(options.timeoutMs) ||
    options.timeoutMs <= 0 ||
    !Number.isFinite(options.maxResponseBytes) ||
    options.maxResponseBytes <= 0
  ) {
    throw new ProviderValidationError();
  }

  const endpoint = getProviderEndpoint(input, operation);
  return withProviderTimeout(options.timeoutMs, (signal) => {
    return requestPinnedJson(
      endpoint,
      operation === "chat" ? "POST" : "GET",
      apiKey,
      body,
      options.maxResponseBytes,
      signal,
      dependencies,
    );
  });
}

/** 取得 URL hostname，不讓 IPv6 bracket 影響 IP literal 判斷。 */
function normalizeHostname(hostname: string): string {
  return hostname.replace(/^\[|\]$/g, "").toLowerCase();
}

function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPublicIpv4(address: string): boolean {
  const octets = address.split(".").map((part) => Number(part));
  if (
    octets.length !== 4 ||
    octets.some(
      (octet, index) =>
        !/^\d+$/.test(address.split(".")[index]) ||
        !Number.isInteger(octet) ||
        octet < 0 ||
        octet > 255,
    )
  ) {
    return false;
  }

  const numeric =
    octets[0] * 0x1000000 +
    octets[1] * 0x10000 +
    octets[2] * 0x100 +
    octets[3];
  const blockedRanges: Array<[number, number]> = [
    [0x00000000, 0x00ffffff], // 0.0.0.0/8
    [0x0a000000, 0x0affffff], // 10.0.0.0/8
    [0x64400000, 0x647fffff], // 100.64.0.0/10
    [0x7f000000, 0x7fffffff], // 127.0.0.0/8
    [0xa9fe0000, 0xa9feffff], // 169.254.0.0/16
    [0xac100000, 0xac1fffff], // 172.16.0.0/12
    [0xc0000000, 0xc00000ff], // 192.0.0.0/24
    [0xc0000200, 0xc00002ff], // 192.0.2.0/24
    [0xc0586300, 0xc05863ff], // 192.88.99.0/24
    [0xc0a80000, 0xc0a8ffff], // 192.168.0.0/16
    [0xc6120000, 0xc613ffff], // 198.18.0.0/15
    [0xc6336400, 0xc63364ff], // 198.51.100.0/24
    [0xcb007100, 0xcb0071ff], // 203.0.113.0/24
    [0xe0000000, 0xffffffff], // multicast and reserved
  ];

  return !blockedRanges.some(
    ([minimum, maximum]) => numeric >= minimum && numeric <= maximum,
  );
}

function isPublicIpv6(address: string): boolean {
  const value = parseIpv6(address);
  if (value === null) {
    return false;
  }

  // 2000::/3 is the IPv6 global-unicast space. Requiring this allow-list first
  // rejects unspecified, loopback, link-local, ULA, multicast and other special
  // ranges without relying on an incomplete deny-list.
  const globalUnicastStart = parseIpv6("2000::");
  const globalUnicastEnd = parseIpv6("3fff:ffff:ffff:ffff:ffff:ffff:ffff:ffff");
  if (
    globalUnicastStart === null ||
    globalUnicastEnd === null ||
    value < globalUnicastStart ||
    value > globalUnicastEnd
  ) {
    return false;
  }

  // IPv4-mapped IPv6 (including mappings to otherwise public IPv4 addresses).
  if ((value >> BigInt(32)) === BigInt("0xffffffffffffffffffff")) {
    return false;
  }

  // IANA special-purpose ranges inside 2000::/3: reserved 2001::/23,
  // deprecated 6to4 2002::/16, documentation 2001:db8::/32 and 3fff::/20.
  const blockedRanges: Array<[string, string]> = [
    ["2001::", "2001:1ff:ffff:ffff:ffff:ffff:ffff:ffff"],
    ["2001:db8::", "2001:db8:ffff:ffff:ffff:ffff:ffff:ffff"],
    ["2002::", "2002:ffff:ffff:ffff:ffff:ffff:ffff:ffff"],
    ["3fff::", "3fff:0fff:ffff:ffff:ffff:ffff:ffff:ffff"],
  ];

  return !blockedRanges.some(([start, end]) => {
    const startValue = parseIpv6(start);
    const endValue = parseIpv6(end);
    return (
      startValue !== null &&
      endValue !== null &&
      value >= startValue &&
      value <= endValue
    );
  });
}

function parseIpv6(address: string): bigint | null {
  if (address.includes("%")) {
    return null;
  }

  const sections = address.split("::");
  if (sections.length > 2) {
    return null;
  }

  const left = parseIpv6Sections(sections[0]);
  const right = sections.length === 2 ? parseIpv6Sections(sections[1]) : [];
  if (left === null || right === null) {
    return null;
  }

  const presentGroups = left.length + right.length;
  if (
    presentGroups > 8 ||
    (sections.length === 1 && presentGroups !== 8)
  ) {
    return null;
  }

  const groups =
    sections.length === 2
      ? [...left, ...new Array(8 - presentGroups).fill(0), ...right]
      : [...left];
  if (groups.length !== 8) {
    return null;
  }

  return groups.reduce(
    (result, group) => (result << BigInt(16)) | BigInt(group),
    BigInt(0),
  );
}

function parseIpv6Sections(section: string): number[] | null {
  if (section.length === 0) {
    return [];
  }

  const groups: number[] = [];
  for (const part of section.split(":")) {
    if (part.includes(".")) {
      const octets = part.split(".").map((octet) => Number(octet));
      if (
        octets.length !== 4 ||
        octets.some(
          (octet, index) =>
            !/^\d+$/.test(part.split(".")[index]) ||
            !Number.isInteger(octet) ||
            octet < 0 ||
            octet > 255,
        )
      ) {
        return null;
      }
      groups.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
      continue;
    }

    if (!/^[0-9a-f]{1,4}$/i.test(part)) {
      return null;
    }
    groups.push(Number.parseInt(part, 16));
  }

  return groups;
}

export async function withProviderTimeout<T>(
  timeoutMs: number,
  operation: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const operationPromise = Promise.resolve().then(() => operation(controller.signal));
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(new ProviderTimeoutError());
    }, timeoutMs);
  });

  try {
    return await Promise.race([operationPromise, timeoutPromise]);
  } catch (error) {
    if (timedOut || error instanceof ProviderTimeoutError) {
      throw new ProviderTimeoutError();
    }
    throw error;
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
  }
}

async function requestPinnedJson(
  endpoint: URL,
  method: "GET" | "POST",
  apiKey: string,
  body: unknown | undefined,
  maxResponseBytes: number,
  signal: AbortSignal,
  dependencies: ProviderRequestDependencies,
): Promise<unknown> {
  const resolveAddress = dependencies.resolveAddress ?? resolvePublicAddress;
  const sendPinnedHttps =
    dependencies.sendPinnedHttps ?? requestPinnedHttps;
  const resolved = await resolveAddress(endpoint.hostname, signal);
  // 自訂 resolver 也必須遵守逾時後不建立 socket 的邊界。
  if (signal.aborted) {
    throw new ProviderTimeoutError();
  }
  let serializedBody: string | undefined;
  try {
    serializedBody = body === undefined ? undefined : JSON.stringify(body);
  } catch {
    throw new ProviderValidationError();
  }

  const text = await sendPinnedHttps(
    endpoint,
    resolved,
    apiKey,
    method,
    serializedBody,
    maxResponseBytes,
    signal,
  );
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ProviderUpstreamError();
  }
}

/** 建立會保留原 hostname/SNI、但只連到已驗證位址的 HTTPS options。 */
export function createPinnedRequestOptions(
  endpoint: URL,
  resolved: ResolvedPublicAddress,
  apiKey: string,
  method: "GET" | "POST",
  body: string | undefined,
  signal: AbortSignal,
): RequestOptions & { autoSelectFamily: boolean } {
  return {
    protocol: "https:",
    hostname: endpoint.hostname,
    port: 443,
    path: `${endpoint.pathname}${endpoint.search}`,
    method,
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${apiKey}`,
      Host: endpoint.host,
      ...(body === undefined
        ? {}
        : {
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(body),
          }),
    },
    agent: false,
    autoSelectFamily: false,
    family: resolved.family,
    lookup: (_hostname, _options, callback) => {
      callback(null, resolved.address, resolved.family);
    },
    rejectUnauthorized: true,
    servername: endpoint.hostname,
    signal,
  };
}

function requestPinnedHttps(
  endpoint: URL,
  resolved: ResolvedPublicAddress,
  apiKey: string,
  method: "GET" | "POST",
  body: string | undefined,
  maxResponseBytes: number,
  signal: AbortSignal,
): Promise<string> {
  return new Promise((resolve, reject) => {
    let settled = false;

    const finish = (error?: Error, text?: string) => {
      if (settled) {
        return;
      }
      settled = true;
      signal.removeEventListener("abort", onAbort);
      if (error !== undefined) {
        reject(error);
      } else {
        resolve(text ?? "");
      }
    };

    const onAbort = () => {
      request.destroy();
      finish(new ProviderUpstreamError());
    };

    let request: ReturnType<typeof httpsRequest>;
    try {
      const requestOptions = createPinnedRequestOptions(
        endpoint,
        resolved,
        apiKey,
        method,
        body,
        signal,
      );
      request = httpsRequest(
        requestOptions,
        (response) => {
          void readProviderResponse(
            response,
            () => request.destroy(),
            maxResponseBytes,
          ).then(
            (text) => finish(undefined, text),
            (error: unknown) =>
              finish(
                error instanceof Error
                  ? error
                  : new ProviderUpstreamError(),
              ),
          );
        },
      );
    } catch {
      finish(new ProviderUpstreamError());
      return;
    }

    request.on("error", () => {
      finish(new ProviderUpstreamError());
    });
    signal.addEventListener("abort", onAbort, { once: true });
    if (signal.aborted) {
      onAbort();
      return;
    }
    if (body === undefined) {
      request.end();
    } else {
      request.end(body);
    }
  });
}

/**
 * 讀取單一上游 response，並在 redirect／非 2xx 或本文超限時同時關閉兩端。
 * 匯出僅供 Node 內建測試以可控 stream 驗證 close 行為。
 */
export function readProviderResponse(
  response: IncomingMessage,
  closeRequest: () => void,
  maxResponseBytes: number,
): Promise<string> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    const finish = (error?: Error, text?: string) => {
      if (settled) {
        return;
      }
      settled = true;
      if (error !== undefined) {
        reject(error);
      } else {
        resolve(text ?? "");
      }
    };

    const closeWithError = (error: Error) => {
      response.destroy();
      closeRequest();
      finish(error);
    };

    const status = response.statusCode;
    if (typeof status !== "number" || status < 200 || status >= 300) {
      // Node HTTPS 不追蹤 redirect；直接關閉以免在回應後背景排空未知大小本文。
      closeWithError(new ProviderUpstreamError(status));
      return;
    }

    const contentLengthValue = response.headers["content-length"];
    const contentLength = Number(
      Array.isArray(contentLengthValue)
        ? contentLengthValue[0]
        : contentLengthValue,
    );
    if (Number.isFinite(contentLength) && contentLength > maxResponseBytes) {
      closeWithError(new ProviderResponseTooLargeError());
      return;
    }

    response.on("data", (chunk: Buffer | string) => {
      if (settled) {
        return;
      }
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buffer.byteLength;
      if (totalBytes > maxResponseBytes) {
        closeWithError(new ProviderResponseTooLargeError());
        return;
      }
      chunks.push(buffer);
    });
    response.on("end", () => {
      finish(undefined, Buffer.concat(chunks).toString("utf8"));
    });
    response.on("error", () => {
      finish(new ProviderUpstreamError());
    });
  });
}
