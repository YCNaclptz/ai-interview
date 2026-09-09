/**
 * 本機 BYOK 設定的儲存契約。
 *
 * API key 只會作為值存在於瀏覽器的 localStorage；呼叫端不應把它放入
 * log、畫面文字或 URL。`baseUrl` 僅在 `custom` provider 時存在。
 */

export const BYOK_STORAGE_KEY = "ai-interview.byok.v1" as const;

export const BYOK_PROVIDERS = ["openai", "openrouter", "custom"] as const;

export type ByokProvider = (typeof BYOK_PROVIDERS)[number];

type StoredByokSettingsCommon = {
  apiKey: string;
  model: string;
};

export type StoredByokSettings =
  | (StoredByokSettingsCommon & {
      provider: "custom";
      baseUrl: string;
    })
  | (StoredByokSettingsCommon & {
      provider: "openai" | "openrouter";
      baseUrl?: never;
    });

const MAX_API_KEY_LENGTH = 4_096;
const MAX_MODEL_LENGTH = 256;
const MAX_BASE_URL_LENGTH = 2_000;

const PROVIDER_LABELS: Record<ByokProvider, string> = {
  openai: "OpenAI",
  openrouter: "OpenRouter",
  custom: "自訂相容服務",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isProvider(value: unknown): value is ByokProvider {
  return (
    typeof value === "string" &&
    (BYOK_PROVIDERS as readonly string[]).includes(value)
  );
}

function isNonEmptyString(value: unknown, maxLength: number): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.trim().length <= maxLength
  );
}

/**
 * 驗證自訂 OpenAI-compatible base URL 的瀏覽器端邊界。
 *
 * 這不是 DNS 或 public-address 檢查；服務端仍須重新驗證解析結果。前端先
 * 拒絕非 HTTPS、非 443 埠、認證資料、query/hash 與 IP literal，並保留合法
 * URL path 供例如 `/v1` 這類相容端點使用。
 */
export function isSafeBaseUrl(value: unknown): value is string {
  if (!isNonEmptyString(value, MAX_BASE_URL_LENGTH)) {
    return false;
  }

  const trimmed = value.trim();
  // URL 會把結尾的裸 `?`／`#` 正規化成空 search/hash；在 parse 前檢查原文，
  // 讓這些 delimiter 也維持明確拒絕的輸入契約。
  if (trimmed.includes("?") || trimmed.includes("#")) {
    return false;
  }

  try {
    const url = new URL(trimmed);
    const hostname = url.hostname.toLowerCase();
    const isIpv4Literal =
      /^(?:\d{1,3}\.){3}\d{1,3}$/.test(hostname) &&
      hostname.split(".").every((part) => Number(part) <= 255);
    const isIpv6Literal = hostname.startsWith("[") || hostname.includes(":");

    return (
      url.protocol === "https:" &&
      (url.port === "" || url.port === "443") &&
      hostname.length > 0 &&
      !isIpv4Literal &&
      !isIpv6Literal &&
      url.username.length === 0 &&
      url.password.length === 0 &&
      url.search.length === 0 &&
      url.hash.length === 0
    );
  } catch {
    return false;
  }
}

/**
 * 驗證未知資料是否符合目前 v1 的設定 shape。
 *
 * 驗證採嚴格欄位集合，讓舊版本或被竄改的資料不會被當作已設定；provider
 * 不是 `custom` 時也拒絕 `baseUrl`，避免把不適用的 endpoint 帶入其他流程。
 */
export function validateByokSettings(
  value: unknown,
): value is StoredByokSettings {
  if (!isRecord(value) || !isProvider(value.provider)) {
    return false;
  }

  const keys = Object.keys(value);
  const allowedKeys =
    value.provider === "custom"
      ? ["provider", "apiKey", "model", "baseUrl"]
      : ["provider", "apiKey", "model"];

  if (
    keys.length !== allowedKeys.length ||
    keys.some((key) => !allowedKeys.includes(key))
  ) {
    return false;
  }

  if (
    !isNonEmptyString(value.apiKey, MAX_API_KEY_LENGTH) ||
    !isNonEmptyString(value.model, MAX_MODEL_LENGTH)
  ) {
    return false;
  }

  if (value.provider === "custom") {
    return isSafeBaseUrl(value.baseUrl);
  }

  return true;
}

function normalizeSettings(settings: StoredByokSettings): StoredByokSettings {
  return settings.provider === "custom"
    ? {
        provider: settings.provider,
        apiKey: settings.apiKey.trim(),
        model: settings.model.trim(),
        baseUrl: settings.baseUrl.trim(),
      }
    : {
        provider: settings.provider,
        apiKey: settings.apiKey.trim(),
        model: settings.model.trim(),
      };
}

function getStorage(): Storage | null {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * 讀取並驗證本機設定；SSR、儲存權限錯誤、JSON 損壞與舊 shape 都視為未設定。
 */
export function loadByokSettings(): StoredByokSettings | null {
  const storage = getStorage();
  if (!storage) {
    return null;
  }

  try {
    const raw = storage.getItem(BYOK_STORAGE_KEY);
    if (!raw) {
      return null;
    }

    const parsed: unknown = JSON.parse(raw);
    return validateByokSettings(parsed)
      ? normalizeSettings(parsed)
      : null;
  } catch {
    return null;
  }
}

/**
 * 驗證後才寫入 v1 設定；不接受不適用的 base URL，也不把未知欄位持久化。
 * 儲存不可用或輸入無效時只拋出不含敏感資料的通用錯誤。
 */
export function saveByokSettings(settings: StoredByokSettings): void {
  if (!validateByokSettings(settings)) {
    throw new TypeError("無法儲存無效的 AI 設定。");
  }

  const storage = getStorage();
  if (!storage) {
    throw new Error("瀏覽器儲存功能目前無法使用。");
  }

  try {
    storage.setItem(BYOK_STORAGE_KEY, JSON.stringify(normalizeSettings(settings)));
  } catch {
    throw new Error("瀏覽器儲存功能目前無法使用。");
  }
}

/** 清除目前 v1 設定；SSR 沒有 localStorage 時安全地略過。 */
export function clearByokSettings(): void {
  const storage = getStorage();
  if (!storage) {
    return;
  }

  try {
    storage.removeItem(BYOK_STORAGE_KEY);
  } catch {
    throw new Error("瀏覽器儲存功能目前無法使用。");
  }
}

export function providerLabel(provider: ByokProvider): string {
  return PROVIDER_LABELS[provider];
}
