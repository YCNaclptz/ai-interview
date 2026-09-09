import {
  mapProviderUpstreamStatus,
  normalizeModelIds,
  parseBearerApiKey,
  ProviderDnsError,
  ProviderResponseTooLargeError,
  ProviderTimeoutError,
  ProviderUpstreamError,
  ProviderValidationError,
  requestProviderJson,
  validateProviderInput,
} from "../interview/provider";
import type {
  ModelsRequest,
  ModelsResponse,
} from "../interview/types";
import { readLimitedJsonRequest } from "../interview/request";

// 模型清單屬於輕量 discovery 請求，使用比面試 completion 更短的逾時與本文上限。
const MODELS_TIMEOUT_MS = 10_000;
const MAX_MODELS_RESPONSE_BYTES = 512_000;
const MAX_MODELS_REQUEST_BODY_BYTES = 16_000;
const MAX_BASE_URL_LENGTH = 2_000;

class RequestValidationError extends Error {}
class ModelListError extends Error {}

/** Route harness 可替換的窄範圍模型清單 loader；正式請求固定使用 provider transport。 */
export type ModelsLoader = (
  input: ModelsRequest,
  apiKey: string,
) => Promise<unknown>;

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactlyKeys(
  value: JsonRecord,
  requiredKeys: readonly string[],
  optionalKeys: readonly string[] = [],
): boolean {
  const allowedKeys = new Set([...requiredKeys, ...optionalKeys]);
  return (
    requiredKeys.every((key) => Object.prototype.hasOwnProperty.call(value, key)) &&
    Object.keys(value).every((key) => allowedKeys.has(key))
  );
}

function readInputString(value: unknown, maxLength: number): string {
  if (typeof value !== "string") {
    throw new RequestValidationError();
  }
  const normalized = value.trim();
  if (normalized.length === 0 || normalized.length > maxLength) {
    throw new RequestValidationError();
  }
  return normalized;
}

function readBearerToken(request: Request): string {
  return parseBearerApiKey(request.headers.get("authorization"));
}

function parseModelsRequest(value: unknown): ModelsRequest {
  if (
    !isRecord(value) ||
    !hasExactlyKeys(value, ["provider"], ["baseUrl"])
  ) {
    throw new RequestValidationError();
  }

  const provider = value.provider;
  if (provider !== "openai" && provider !== "openrouter" && provider !== "custom") {
    throw new RequestValidationError();
  }

  const baseUrl =
    value.baseUrl === undefined
      ? undefined
      : readInputString(value.baseUrl, MAX_BASE_URL_LENGTH);
  const input: ModelsRequest = { provider, ...(baseUrl === undefined ? {} : { baseUrl }) };
  try {
    validateProviderInput({ id: provider, baseUrl }, false);
  } catch {
    throw new RequestValidationError();
  }
  return input;
}

function parseModelsPayload(value: unknown): string[] {
  if (!isRecord(value) || !Array.isArray(value.data)) {
    throw new ModelListError();
  }
  return normalizeModelIds(value.data);
}

function response(
  payload: ModelsResponse | { error: string },
  status = 200,
  additionalHeaders: Record<string, string> = {},
): Response {
  return Response.json(payload, {
    status,
    headers: { "Cache-Control": "no-store", ...additionalHeaders },
  });
}

function upstreamErrorMessage(status: number): string {
  switch (status) {
    case 400:
      return "AI 服務拒絕了這次請求。";
    case 401:
      return "AI 服務驗證失敗，請確認 API key。";
    case 404:
      return "找不到指定的 AI 模型或端點。";
    case 429:
      return "AI 服務目前忙碌，請稍後再試。";
    case 504:
      return "AI 服務端回報逾時，請稍後再試。";
    default:
      return "AI 服務暫時無法使用，請稍後再試。";
  }
}

async function loadProviderModels(
  input: ModelsRequest,
  apiKey: string,
): Promise<unknown> {
  return requestProviderJson(
    {
      id: input.provider,
      ...(input.baseUrl === undefined ? {} : { baseUrl: input.baseUrl }),
    },
    apiKey,
    "models",
    undefined,
    {
      timeoutMs: MODELS_TIMEOUT_MS,
      maxResponseBytes: MAX_MODELS_RESPONSE_BYTES,
    },
  );
}

export async function handleModelsRequest(
  request: Request,
  loadModels: ModelsLoader = loadProviderModels,
): Promise<Response> {
  let apiKey: string;
  try {
    apiKey = readBearerToken(request);
  } catch {
    return response({ error: "需要 Bearer API key。" }, 401, {
      "WWW-Authenticate": "Bearer",
    });
  }

  let input: ModelsRequest;
  try {
    input = parseModelsRequest(
      await readLimitedJsonRequest(
        request,
        MAX_MODELS_REQUEST_BODY_BYTES,
      ),
    );
  } catch {
    return response({ error: "請提供有效的 provider 設定。" }, 400);
  }

  try {
    const payload = await loadModels(input, apiKey);
    return response({ models: parseModelsPayload(payload) });
  } catch (error) {
    if (error instanceof ProviderValidationError) {
      return response({ error: "請提供有效的 provider 設定。" }, 400);
    }
    if (error instanceof ProviderTimeoutError) {
      return response(
        {
          error: `等待模型清單回應超過 ${MODELS_TIMEOUT_MS / 1000} 秒，面談室已中止這次請求，請稍後再試。`,
        },
        504,
      );
    }
    if (error instanceof ProviderUpstreamError) {
      const status = mapProviderUpstreamStatus(error.status);
      return response({ error: upstreamErrorMessage(status) }, status);
    }
    if (
      error instanceof ProviderDnsError ||
      error instanceof ProviderResponseTooLargeError ||
      error instanceof ModelListError
    ) {
      return response({ error: "AI 服務暫時無法使用，請稍後再試。" }, 502);
    }
    return response({ error: "AI 服務暫時無法使用，請稍後再試。" }, 502);
  }
}
