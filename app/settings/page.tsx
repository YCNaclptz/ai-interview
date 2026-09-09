"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import BrandLockup from "@/app/_components/brand-lockup";
import {
  BYOK_PROVIDERS,
  clearByokSettings,
  isSafeBaseUrl,
  loadByokSettings,
  providerLabel,
  saveByokSettings,
  validateByokSettings,
  type ByokProvider,
  type StoredByokSettings,
} from "@/app/_lib/byok-settings";
import styles from "./settings.module.css";

type StatusKind = "neutral" | "success" | "error";

type Status = {
  kind: StatusKind;
  message: string;
};

const PROVIDER_OPTIONS: Array<{
  value: ByokProvider;
  label: string;
  description: string;
}> = [
  {
    value: "openai",
    label: "OpenAI",
    description: "使用 OpenAI 的相容模型服務",
  },
  {
    value: "openrouter",
    label: "OpenRouter",
    description: "從 OpenRouter 選用不同模型",
  },
  {
    value: "custom",
    label: "自訂相容服務",
    description: "連接你信任的 OpenAI-compatible endpoint",
  },
];

const INITIAL_STATUS: Status = {
  kind: "neutral",
  message: "正在讀取這個瀏覽器的設定……",
};

function isByokProvider(value: string): value is ByokProvider {
  return (BYOK_PROVIDERS as readonly string[]).includes(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * 只接受模型識別字串，並限制數量與長度；模型名稱來自 API，不能直接信任
 * 其 shape，也不能讓異常回應把頁面變成任意文字清單。
 */
function readModelNames(payload: unknown): string[] {
  let candidates: unknown[] | null = null;

  if (Array.isArray(payload)) {
    candidates = payload;
  } else if (isRecord(payload) && Array.isArray(payload.models)) {
    candidates = payload.models;
  } else if (isRecord(payload) && Array.isArray(payload.data)) {
    candidates = payload.data;
  } else {
    return [];
  }

  const names: string[] = [];
  const seen = new Set<string>();

  for (const candidate of candidates) {
    const name =
      typeof candidate === "string"
        ? candidate.trim()
        : isRecord(candidate) && typeof candidate.id === "string"
          ? candidate.id.trim()
          : "";

    if (name.length === 0 || name.length > 256 || seen.has(name)) {
      continue;
    }

    seen.add(name);
    names.push(name);

    if (names.length >= 1_000) {
      break;
    }
  }

  return names;
}

/**
 * 從 408/504 回應擷取伺服器回傳的固定錯誤訊息。
 *
 * 逾時有「本服務主動放棄」與「上游回報逾時」兩種來源，只有回應本文能分辨；
 * 形狀不符時退回通用訊息，不顯示未預期的內容。
 */
function serverTimeoutMessage(payload: unknown): string {
  if (
    typeof payload === "object" &&
    payload !== null &&
    "error" in payload &&
    typeof payload.error === "string"
  ) {
    return payload.error;
  }

  return "模型服務回應逾時，請稍後再試。";
}

/**
 * 把 HTTP 邊界映射成不含上游細節或 API key 的固定訊息；失敗時仍保留手動
 * 輸入模型的入口。408/504 優先沿用伺服器訊息，讓使用者能分辨逾時來源。
 */
function mapModelsError(status: number, payload: unknown): string {
  if (status === 400) {
    return "請檢查供應商與自訂 Base URL 設定。";
  }

  if (status === 401 || status === 403) {
    return "API key 無法通過驗證，請檢查後再試。";
  }

  if (status === 404) {
    return "這個供應商目前沒有可載入的模型。";
  }

  if (status === 408 || status === 504) {
    return serverTimeoutMessage(payload);
  }

  if (status === 429) {
    return "模型服務目前受到流量限制，請稍後再試。";
  }

  return "模型服務暫時無法回應，請稍後再試。";
}

function errorStatus(message: string, allowManualModel = false): Status {
  return {
    kind: "error",
    message: allowManualModel
      ? `${message} 你仍可手動輸入模型名稱。`
      : message,
  };
}

export default function SettingsPage() {
  const [provider, setProvider] = useState<ByokProvider>("openai");
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [model, setModel] = useState("");
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [savedSettings, setSavedSettings] =
    useState<StoredByokSettings | null>(null);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [status, setStatus] = useState<Status>(INITIAL_STATUS);

  useEffect(() => {
    const stored = loadByokSettings();
    const timer = window.setTimeout(() => {
      if (stored) {
        setProvider(stored.provider);
        setBaseUrl(stored.provider === "custom" ? stored.baseUrl ?? "" : "");
        setModel(stored.model);
        setAvailableModels([]);
        setSavedSettings(stored);
        setStatus({
          kind: "success",
          message: `已載入 ${providerLabel(stored.provider)} 設定；API key 仍保存在本機，欄位留白即可沿用。`,
        });
      } else {
        setStatus({
          kind: "neutral",
          message: "尚未儲存 AI 設定，完成下方欄位後再按儲存。",
        });
      }

      setSettingsLoaded(true);
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  const statusClass =
    status.kind === "success"
      ? styles.statusSuccess
      : status.kind === "error"
        ? styles.statusError
        : styles.statusNeutral;

  function handleProviderChange(nextValue: string) {
    if (!isByokProvider(nextValue)) {
      return;
    }

    setProvider(nextValue);
    setAvailableModels([]);
    if (nextValue !== "custom") {
      setBaseUrl("");
    }
    setStatus({
      kind: "neutral",
      message: `已選擇 ${providerLabel(nextValue)}；需要時按「載入模型」，也可以直接輸入模型名稱。`,
    });
  }

  function effectiveApiKey() {
    const enteredKey = apiKey.trim();
    if (enteredKey.length > 0) {
      return enteredKey;
    }

    return savedSettings?.provider === provider ? savedSettings.apiKey : "";
  }

  function buildSettings(): StoredByokSettings | null {
    const key = effectiveApiKey();
    const normalizedModel = model.trim();

    if (key.length === 0) {
      setStatus(errorStatus("請輸入 API key；若要沿用目前設定，可以留白。"));
      return null;
    }

    if (normalizedModel.length === 0) {
      setStatus(errorStatus("請輸入模型名稱；模型欄位可以手動填寫。"));
      return null;
    }

    if (provider === "custom" && !isSafeBaseUrl(baseUrl)) {
      setStatus(
        errorStatus(
          "自訂 Base URL 必須是 HTTPS、使用預設或 443 埠、沒有 query/hash 或帳密的網址。",
        ),
      );
      return null;
    }

    const nextSettings: StoredByokSettings =
      provider === "custom"
        ? {
            provider,
            apiKey: key,
            model: normalizedModel,
            baseUrl: baseUrl.trim(),
          }
        : {
            provider,
            apiKey: key,
            model: normalizedModel,
          };

    if (!validateByokSettings(nextSettings)) {
      setStatus(errorStatus("設定格式不完整，請檢查欄位後再試。"));
      return null;
    }

    return nextSettings;
  }

  async function loadModels() {
    const key = effectiveApiKey();

    if (key.length === 0) {
      setStatus(errorStatus("請先輸入 API key，才能載入模型清單。"));
      return;
    }

    if (provider === "custom" && !isSafeBaseUrl(baseUrl)) {
      setStatus(
        errorStatus(
          "請先填入有效的 custom Base URL，再載入模型清單。",
        ),
      );
      return;
    }

    setIsLoadingModels(true);
    setStatus({ kind: "neutral", message: "正在載入模型清單……" });

    try {
      const response = await fetch("/models", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          provider,
          ...(provider === "custom" ? { baseUrl: baseUrl.trim() } : {}),
        }),
      });

      const payload: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        setStatus(
          errorStatus(mapModelsError(response.status, payload), true),
        );
        return;
      }

      const names = readModelNames(payload);
      if (names.length === 0) {
        setStatus(
          errorStatus("目前找不到可用模型清單。", true),
        );
        return;
      }

      setAvailableModels(names);
      setStatus({
        kind: "success",
        message: `已載入 ${names.length} 個模型選項；你仍可直接編輯模型欄位。`,
      });
    } catch {
      setStatus(errorStatus("無法連線模型服務，請稍後再試。", true));
    } finally {
      setIsLoadingModels(false);
    }
  }

  function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextSettings = buildSettings();

    if (!nextSettings) {
      return;
    }

    try {
      saveByokSettings(nextSettings);
      setSavedSettings(nextSettings);
      setApiKey("");
      setStatus({
        kind: "success",
        message: `已儲存 ${providerLabel(nextSettings.provider)} 設定；API key 不會顯示在畫面上。`,
      });
    } catch {
      setStatus(
        errorStatus("瀏覽器目前無法儲存設定，請確認本機儲存功能已開啟。"),
      );
    }
  }

  function handleClear() {
    try {
      clearByokSettings();
      setProvider("openai");
      setApiKey("");
      setBaseUrl("");
      setModel("");
      setAvailableModels([]);
      setSavedSettings(null);
      setStatus({ kind: "success", message: "已清除本機儲存的 AI 設定。" });
    } catch {
      setStatus(
        errorStatus("瀏覽器目前無法清除設定，請確認本機儲存功能已開啟。"),
      );
    }
  }

  const hasSavedKeyForProvider = savedSettings?.provider === provider;

  return (
    <div className={styles.page}>
      <a className={styles.skipLink} href="#main-content">
        跳到主要內容
      </a>

      <header className={styles.masthead}>
        <BrandLockup />

        <nav className={styles.nav} aria-label="主要導覽">
          <Link className={styles.navLink} href="/">
            <span>回到首頁</span>
            <span aria-hidden="true">↗</span>
          </Link>
          <Link className={styles.navLink} href="/practice">
            <span>前往練習</span>
            <span aria-hidden="true">↗</span>
          </Link>
        </nav>
      </header>

      <main id="main-content" className={styles.main}>
        <section className={styles.intro} aria-labelledby="settings-title">
          <div className={styles.introCopy}>
            <p className={styles.eyebrow}>LOCAL PROVIDER / 01</p>
            <h1 id="settings-title">把模型選擇，留在你的手上。</h1>
            <p className={styles.lede}>
              面談室不替你決定要使用哪一家 AI。你可以在這裡設定供應商、API key
              與模型，再回到練習工作台開始一場專注的模擬面試。
            </p>

            <dl className={styles.notes}>
              <div>
                <dt>儲存位置</dt>
                <dd>這個瀏覽器</dd>
              </div>
              <div>
                <dt>送出時機</dt>
                <dd>你主動按下後</dd>
              </div>
              <div>
                <dt>可用供應商</dt>
                <dd>03 種</dd>
              </div>
            </dl>
          </div>

          <section className={styles.formPanel} aria-labelledby="form-title">
            <div className={styles.sectionHeading}>
              <span>02</span>
              <div>
                <p className={styles.kicker}>建立你的連線設定</p>
                <h2 id="form-title">AI 供應商</h2>
              </div>
            </div>

            <form className={styles.form} onSubmit={handleSave}>
              <div className={styles.field}>
                <label className={styles.fieldLabel} htmlFor="provider">
                  Provider
                </label>
                <select
                  id="provider"
                  className={styles.fieldControl}
                  value={provider}
                  onChange={(event) => handleProviderChange(event.target.value)}
                  disabled={!settingsLoaded || isLoadingModels}
                >
                  {PROVIDER_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label} — {option.description}
                    </option>
                  ))}
                </select>
                <p className={styles.fieldHelp}>
                  目前選擇：{providerLabel(provider)}。不同供應商的模型名稱格式可能不同。
                </p>
              </div>

              {provider === "custom" && (
                <div className={styles.field}>
                  <label className={styles.fieldLabel} htmlFor="base-url">
                    Custom Base URL
                  </label>
                  <input
                    id="base-url"
                    className={styles.fieldControl}
                    type="url"
                    inputMode="url"
                    value={baseUrl}
                    onChange={(event) => setBaseUrl(event.target.value)}
                    placeholder="https://api.example.com/v1"
                    aria-describedby="base-url-help"
                    autoComplete="url"
                    disabled={!settingsLoaded || isLoadingModels}
                    required
                  />
                  <p className={styles.fieldHelp} id="base-url-help">
                    僅接受 HTTPS 與預設／443 埠；可保留像 <code>/v1</code> 的 path，不能含 query、hash 或帳密。
                  </p>
                </div>
              )}

              <div className={styles.field}>
                <label className={styles.fieldLabel} htmlFor="api-key">
                  API key
                </label>
                <input
                  id="api-key"
                  className={styles.fieldControl}
                  type="password"
                  value={apiKey}
                  onChange={(event) => setApiKey(event.target.value)}
                  placeholder={
                    hasSavedKeyForProvider
                      ? "留白以沿用已儲存的 API key"
                      : "貼上 API key"
                  }
                  aria-describedby="api-key-help"
                  autoComplete="new-password"
                  disabled={!settingsLoaded || isLoadingModels}
                  required={!hasSavedKeyForProvider}
                />
                <p className={styles.fieldHelp} id="api-key-help">
                  必須由你明確儲存才會留在本機；畫面不會顯示 key 內容。
                </p>
              </div>

              <div className={styles.field}>
                <div className={styles.modelLabelRow}>
                  <label className={styles.fieldLabel} htmlFor="model">
                    Model
                  </label>
                  <button
                    className={styles.loadAction}
                    type="button"
                    onClick={loadModels}
                    disabled={!settingsLoaded || isLoadingModels}
                    aria-describedby="models-help"
                  >
                    {isLoadingModels ? "載入中……" : "載入模型"}
                    <span aria-hidden="true">↗</span>
                  </button>
                </div>
                <input
                  id="model"
                  className={styles.fieldControl}
                  type="text"
                  value={model}
                  onChange={(event) => setModel(event.target.value)}
                  list="model-options"
                  placeholder="輸入模型名稱"
                  aria-describedby="models-help"
                  autoComplete="off"
                  disabled={!settingsLoaded}
                  required
                />
                <datalist id="model-options">
                  {availableModels.map((modelName) => (
                    <option key={modelName} value={modelName} />
                  ))}
                </datalist>
                <p className={styles.fieldHelp} id="models-help">
                  下拉清單只是建議；Model 欄位永遠可以手動編輯。
                </p>
              </div>

              <div
                className={`${styles.status} ${statusClass}`}
                aria-live="polite"
                aria-atomic="true"
                role="status"
              >
                {status.message}
              </div>

              <div className={styles.actions}>
                <button
                  className={styles.primaryAction}
                  type="submit"
                  disabled={!settingsLoaded || isLoadingModels}
                >
                  <span>儲存設定</span>
                  <span aria-hidden="true">↗</span>
                </button>
                <button
                  className={styles.secondaryAction}
                  type="button"
                  onClick={handleClear}
                  disabled={!settingsLoaded || isLoadingModels}
                >
                  清除本機設定
                </button>
              </div>
            </form>

            <aside className={styles.risk} aria-labelledby="risk-title">
              <p className={styles.riskLabel}>RISK NOTE</p>
              <h2 id="risk-title">BYOK 代表你自己承擔供應商與裝置風險。</h2>
              <p>
                API key 會儲存在此瀏覽器的 localStorage。開始載入模型或送出面試回答時，key
                會透過本站請求轉送到你選的 AI 服務；同源 XSS、瀏覽器擴充套件，以及共用瀏覽器使用者都可能讀取這份明文 key，請不要在共用裝置輸入，也不要貼上不必要的敏感資料。
              </p>
              <p>
                自訂 Base URL 只應指向你信任的 HTTPS 服務。請依供應商政策管理權限、輪替與撤銷 key；面談室不會在畫面文字或錯誤訊息中顯示它。
              </p>
            </aside>
          </section>
        </section>
      </main>

      <footer className={styles.footer}>
        <span>PRIVATE PROVIDER SETTINGS</span>
        <Link href="/practice">
          返回練習工作台 <span aria-hidden="true">↗</span>
        </Link>
      </footer>
    </div>
  );
}
