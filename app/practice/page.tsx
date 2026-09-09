"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import BrandLockup from "@/app/_components/brand-lockup";
import {
  loadByokSettings,
  providerLabel,
  type StoredByokSettings,
} from "@/app/_lib/byok-settings";
import {
  DEFAULT_QUESTIONS,
  MAX_QUESTIONS,
  MIN_QUESTIONS,
} from "@/app/interview/types";
import type {
  InterviewResponse,
  InterviewResultResponse as InterviewResult,
  InterviewTurn,
} from "@/app/interview/types";
import {
  exportResultAsDocx,
  exportResultAsPdf,
  type ExportResultData,
} from "@/app/_lib/export-result";

// 本頁是面試工作階段的 Client Component：狀態留在瀏覽器，並透過
// `/interview` 與伺服器交換已驗證的面試資料；頁面不直接信任任何回應內容。
/** 角色描述的最短輸入長度，需與 Route Handler 的請求驗證保持一致。 */
const MIN_JOB_DESCRIPTION_LENGTH = 20;
/** 角色描述的前端輸入上限，避免在請求送出前累積超出服務端契約的內容。 */
const MAX_JOB_DESCRIPTION_LENGTH = 6_000;
/** 單一回答的前端輸入上限，與服務端每輪回答的資料邊界一致。 */
const MAX_ANSWER_LENGTH = 4_000;

/**
 * 只描述畫面階段，不代表伺服器的 phase；兩者在請求成功後才由事件處理器同步。
 */
type Screen = "setup" | "interview" | "result";

/**
 * 從 HTTP 回應邊界擷取可供使用者閱讀的錯誤。
 *
 * 回應先以 `unknown` 接收，因為網路資料可能不是預期 JSON；只有明確的
 * `{ error: string }` 才會穿透，其他形狀一律使用不洩漏內部細節的通用訊息。
 */
function responseErrorMessage(payload: unknown) {
  if (
    typeof payload === "object" &&
    payload !== null &&
    "error" in payload &&
    typeof payload.error === "string"
  ) {
    return payload.error;
  }

  return "面試官暫時無法回應，請稍後再試一次。";
}

/**
 * 驗證值是否為可顯示的非空字串。
 *
 * 這個 type guard 只負責判斷，不會回傳去除空白後的新值；呼叫端若要送出
 * 正規化文字，仍須明確呼叫 `trim()`。
 */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * 驗證未知資料是否為由非空字串組成的陣列。
 *
 * `requireItems` 是回饋清單的最低內容邊界；預設允許空陣列，供只需檢查元素
 * 型別的逐題架構驗證使用。
 */
function isStringArray(value: unknown, requireItems = false): value is string[] {
  return (
    Array.isArray(value) &&
    (!requireItems || value.length > 0) &&
    value.every(isNonEmptyString)
  );
}

/**
 * 驗證一筆逐題回饋的最小可用形狀，讓 UI 可安全讀取架構與參考回答。
 *
 * 項目數與非空條件是前端對服務端回應的防禦性檢查；此函式不負責清理或
 * 修改文字，亦不以問題文字作為回饋識別碼。
 */
function isQuestionReview(
  value: unknown,
): value is InterviewResult["questionReviews"][number] {
  return (
    typeof value === "object" &&
    value !== null &&
    "approach" in value &&
    isStringArray(value.approach) &&
    value.approach.length >= 2 &&
    value.approach.length <= 4 &&
    "exampleAnswer" in value &&
    isNonEmptyString(value.exampleAnswer)
  );
}

/**
 * 驗證未知值是否為包含邊界的整數。
 *
 * 題數與題號使用同一個判斷，拒絕小數、`NaN`、無限大及超出協定範圍的值，
 * 以免未可信回應改變本地流程進度。
 */
function isIntegerInRange(
  value: unknown,
  minimum: number,
  maximum: number,
): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= minimum &&
    value <= maximum
  );
}

/**
 * 在瀏覽器資料邊界建立可供畫面使用的面試成功回應。
 *
 * `phase` 會決定後續欄位契約：進行中回應必須有合法題號與問題，完成回應
 * 必須有合法評分與清單欄位；逐題數量另由 `requestInterview` 對照本地歷史。
 * 驗證失敗時回傳 `false`，不會部分接受資料。
 */
function isInterviewResponse(payload: unknown): payload is InterviewResponse {
  if (typeof payload !== "object" || payload === null || !("phase" in payload)) {
    return false;
  }

  if (payload.phase === "question") {
    return (
      "questionNumber" in payload &&
      isIntegerInRange(payload.questionNumber, MIN_QUESTIONS, MAX_QUESTIONS) &&
      "totalQuestions" in payload &&
      isIntegerInRange(payload.totalQuestions, MIN_QUESTIONS, MAX_QUESTIONS) &&
      payload.questionNumber <= payload.totalQuestions &&
      "question" in payload &&
      isNonEmptyString(payload.question)
    );
  }

  return (
    payload.phase === "result" &&
    "score" in payload &&
    typeof payload.score === "number" &&
    Number.isFinite(payload.score) &&
    payload.score >= 0 &&
    payload.score <= 100 &&
    "summary" in payload &&
    isNonEmptyString(payload.summary) &&
    "strengths" in payload &&
    isStringArray(payload.strengths, true) &&
    "suggestions" in payload &&
    isStringArray(payload.suggestions, true) &&
    "questionReviews" in payload &&
    Array.isArray(payload.questionReviews) &&
    payload.questionReviews.every(isQuestionReview)
  );
}

/**
 * 面談室練習工作台的完整狀態機。
 *
 * 畫面依序經過設定、問答與結果三個階段；只有伺服器回應通過
 * `isInterviewResponse` 及進度檢查後，才會提交下一個階段的本地狀態。
 * 這使失敗的網路請求不會覆寫正在編輯的回答，也讓結果頁的逐題資料保持
 * 與 `turns` 的順序一致。
 */
export default function PracticePage() {
  // `questionCountInput` 保留欄位原始文字；`totalQuestions` 是送出後固定的工作階段題數。
  // 兩者刻意分離，讓使用者編輯中的無效值不會改寫進行中的面試進度。
  const [screen, setScreen] = useState<Screen>("setup");
  const [jobDescription, setJobDescription] = useState("");
  const [questionCountInput, setQuestionCountInput] = useState(
    String(DEFAULT_QUESTIONS),
  );
  const [totalQuestions, setTotalQuestions] = useState<number>(
    DEFAULT_QUESTIONS,
  );
  const [turns, setTurns] = useState<InterviewTurn[]>([]);
  const [currentQuestion, setCurrentQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [result, setResult] = useState<InterviewResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [error, setError] = useState("");
  // Provider 設定在瀏覽器完成 mount 後才讀取，避免伺服器端碰觸 localStorage。
  const [storedProvider, setStoredProvider] =
    useState<StoredByokSettings | null>(null);
  const [sessionProvider, setSessionProvider] =
    useState<StoredByokSettings | null>(null);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  // 問題或結果標題設為可程式聚焦但不進 Tab 順序，供階段切換後讀屏器立即得知新內容。
  const focusTarget = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setStoredProvider(loadByokSettings());
      setSettingsLoaded(true);
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    // 設定頁保留表單焦點；只有進入問答或結果，才把焦點移到新的主要標題。
    if (screen !== "setup") {
      focusTarget.current?.focus();
    }
  }, [currentQuestion, result, screen]);

  /**
   * 向面試端點請求下一題或最終回饋，並在本地提交前檢查流程契約。
   *
   * `nextTurns` 是這次請求要交給伺服器的完整已完成歷史；題數則使用建立
   * 工作階段時固定的 `totalQuestions`。函式本身不更新 React state，只有
   * 回應形狀、phase、題號及逐題數量都與歷史一致時才把資料交還呼叫端。
   * 因此網路失敗或不可信回應不會消耗題目，也不會清掉使用者正在編輯的回答。
   *
   * @param nextTurns 送往服務端的完整問答歷史，順序即面試順序。
   * @param requestedTotalQuestions 本次工作階段承諾的題數；省略時沿用已固定值。
   * @returns 通過資料與進度檢查的題目或結果回應。
   */
  async function requestInterview(
    nextTurns: InterviewTurn[],
    requestedTotalQuestions = totalQuestions,
    providerSettings = sessionProvider,
  ) {
    if (!providerSettings) {
      throw new Error("請先完成 AI 供應商設定，再開始面試。");
    }

    const response = await fetch("/interview", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${providerSettings.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        jobDescription: jobDescription.trim(),
        totalQuestions: requestedTotalQuestions,
        turns: nextTurns,
        provider: {
          id: providerSettings.provider,
          model: providerSettings.model,
          ...(providerSettings.provider === "custom"
            ? { baseUrl: providerSettings.baseUrl }
            : {}),
        },
      }),
    });

    const payload: unknown = await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(responseErrorMessage(payload));
    }

    if (!isInterviewResponse(payload)) {
      throw new Error("面試官回傳了無法辨識的內容，請再試一次。");
    }

    const shouldReturnResult =
      nextTurns.length === requestedTotalQuestions;
    if (
      (shouldReturnResult && payload.phase !== "result") ||
      (!shouldReturnResult && payload.phase !== "question")
    ) {
      throw new Error("面試官回傳了不符合目前進度的內容，請再試一次。");
    }

    if (
      payload.phase === "question" &&
      (payload.totalQuestions !== requestedTotalQuestions ||
        payload.questionNumber !== nextTurns.length + 1)
    ) {
      throw new Error("面試官回傳了不符合目前題數的內容，請再試一次。");
    }

    if (
      payload.phase === "result" &&
      payload.questionReviews.length !== nextTurns.length
    ) {
      throw new Error("面試官回傳的逐題回饋不完整，請再試一次。");
    }

    return payload;
  }

  /**
   * 驗證設定表單並啟動新的面試工作階段。
   *
   * 表單值在送出時才成為本次題數；成功取得第一題後才清空舊歷史並切到
   * 問答畫面，讓失敗請求保留原設定以便重試。瀏覽器原生 submit 行為由此處
   * 接管，避免頁面重新載入而遺失 Client Component 狀態。
   */
  async function startInterview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const description = jobDescription.trim();
    const requestedTotalQuestions = Number(questionCountInput);

    if (!settingsLoaded || !storedProvider) {
      setError("請先前往 AI 設定，儲存供應商、API key 與模型。");
      return;
    }

    if (description.length < MIN_JOB_DESCRIPTION_LENGTH) {
      setError(`請至少輸入 ${MIN_JOB_DESCRIPTION_LENGTH} 個字，讓面試官理解職缺需求。`);
      return;
    }

    if (
      !isIntegerInRange(
        requestedTotalQuestions,
        MIN_QUESTIONS,
        MAX_QUESTIONS,
      )
    ) {
      setError(`題數請設定在 ${MIN_QUESTIONS} 至 ${MAX_QUESTIONS} 題之間。`);
      return;
    }

    setError("");
    setIsLoading(true);
    setTotalQuestions(requestedTotalQuestions);
    const providerSnapshot = { ...storedProvider };
    setSessionProvider(providerSnapshot);

    try {
      const payload = await requestInterview(
        [],
        requestedTotalQuestions,
        providerSnapshot,
      );

      if (payload.phase !== "question") {
        throw new Error("面試尚未開始，卻收到評分結果，請再試一次。");
      }

      setTurns([]);
      setResult(null);
      setCurrentQuestion(payload.question);
      setScreen("interview");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "面試無法開始，請稍後再試一次。",
      );
    } finally {
      setIsLoading(false);
    }
  }

  /**
   * 提交目前回答並依服務端 phase 推進工作階段。
   *
   * 送出的 `nextTurns` 只在請求成功後寫回 `turns`；所以發生錯誤時回答仍留在
   * textarea，使用者可以直接修正或重送。回傳 `question` 代表繼續問答，
   * `result` 代表已完成固定題數並顯示回饋。
   */
  async function submitAnswer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedAnswer = answer.trim();

    if (!trimmedAnswer) {
      setError("請先寫下你的回答，再交給面試官。");
      return;
    }

    const nextTurns = [
      ...turns,
      { question: currentQuestion, answer: trimmedAnswer },
    ];

    setError("");
    setIsLoading(true);

    try {
      const payload = await requestInterview(nextTurns);
      setTurns(nextTurns);
      setAnswer("");

      if (payload.phase === "question") {
        setCurrentQuestion(payload.question);
        setScreen("interview");
      } else {
        setResult(payload);
        setScreen("result");
      }
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "回答送出失敗，內容仍保留在欄位中，請再試一次。",
      );
    } finally {
      setIsLoading(false);
    }
  }

  /**
   * 重新使用目前職缺開始練習，保留職缺描述與題數欄位但清除本次對話。
   *
   * 回到設定畫面而不是直接發送請求，讓使用者能在同一職缺下重新確認設定。
   */
  function restartSameRole() {
    setTurns([]);
    setCurrentQuestion("");
    setAnswer("");
    setResult(null);
    setSessionProvider(null);
    setError("");
    setScreen("setup");
  }

  /** 清除目前職缺後重設整場練習，提供從空白設定重新開始的入口。 */
  function clearRole() {
    restartSameRole();
    setJobDescription("");
  }

  /**
   * 從目前結果頁 state 組出匯出所需的資料。
   *
   * 只在 `result` 階段且 `result` 存在時呼叫；`questionReviews` 與 `turns`
   * 依索引對應，與結果頁的顯示順序一致。
   */
  function buildExportData(): ExportResultData {
    if (!result) {
      throw new Error("目前沒有可匯出的回饋。");
    }

    return {
      jobDescription: jobDescription.trim(),
      totalQuestions,
      score: result.score,
      summary: result.summary,
      strengths: result.strengths,
      suggestions: result.suggestions,
      turns,
      questionReviews: result.questionReviews,
    };
  }

  // 顯示用流程編號只由畫面階段推導；它不會反過來驅動請求或修改伺服器進度。
  const activeStep = screen === "setup" ? 1 : screen === "interview" ? 2 : 3;
  // 已完成題數加一是下一題；結果頁會以 totalQuestions 封頂，避免進度顯示超出總題數。
  const questionNumber = Math.min(turns.length + 1, totalQuestions);
  const selectedQuestionCount = Number(questionCountInput);
  // 設定頁只在原始輸入已是合法整數時顯示題數，避免把 NaN 或越界值當成承諾。
  const setupQuestionCount = isIntegerInRange(
    selectedQuestionCount,
    MIN_QUESTIONS,
    MAX_QUESTIONS,
  )
    ? selectedQuestionCount
    : null;

  return (
    <div className="page-shell" data-screen={screen}>
      <a className="skip-link" href="#main-content">
        跳到主要內容
      </a>

      <header className="masthead">
        <BrandLockup />

        <div className="masthead-tools">
          <nav className="utility-links" aria-label="工作台導覽">
            <Link className="home-link" href="/">
              <span>面談室首頁</span>
              <span aria-hidden="true">↗</span>
            </Link>
            <Link className="home-link" href="/settings">
              <span>AI 設定</span>
              <span aria-hidden="true">↗</span>
            </Link>
          </nav>

          <ol className="stage-nav" aria-label="面試流程">
            {["設定職缺", "問答練習", "面試回饋"].map((label, index) => {
              const step = index + 1;
              return (
                <li
                  key={label}
                  className={step === activeStep ? "is-active" : ""}
                  aria-current={step === activeStep ? "step" : undefined}
                >
                  <span>{String(step).padStart(2, "0")}</span>
                  {label}
                </li>
              );
            })}
          </ol>
        </div>
      </header>

      <main id="main-content" className={`workspace workspace--${screen}`}>
        <aside className={`editorial-intro editorial-intro--${screen}`} aria-label="目前階段說明">
          {screen === "setup" && (
            <div className="reveal">
              <p className="eyebrow">ROLE-SPECIFIC PRACTICE</p>
              <h1>把職缺需求，變成一場真正的面試。</h1>
              <p className="lede">
                貼上職缺描述。面試官會依你的回答選擇追問或換題，完成所選題數後整理出具體評分與下一步建議。
              </p>
              <dl className="session-notes">
                <div>
                  <dt>題數</dt>
                  <dd>{setupQuestionCount === null ? "待設定" : `${setupQuestionCount} 題`}</dd>
                </div>
                <div>
                  <dt>語言</dt>
                  <dd>繁體中文</dd>
                </div>
                <div>
                  <dt>回饋</dt>
                  <dd>評分＋建議</dd>
                </div>
              </dl>
            </div>
          )}

          {screen === "interview" && (
            <div className="reveal">
              <p className="eyebrow">LIVE SESSION</p>
              <p className="round-number" aria-hidden="true">
                {String(questionNumber).padStart(2, "0")}
              </p>
              <p className="round-caption">第 {questionNumber} 題，共 {totalQuestions} 題</p>
              <div className="progress-track" aria-hidden="true">
                <span
                  style={{ width: `${(questionNumber / totalQuestions) * 100}%` }}
                />
              </div>

              {turns.length > 0 && (
                <div className="answer-history">
                  <p className="history-label">前一輪摘要</p>
                  <p>{turns.at(-1)?.answer}</p>
                </div>
              )}
            </div>
          )}

          {screen === "result" && result && (
            <div className="reveal score-panel">
              <p className="eyebrow">INTERVIEW NOTES</p>
              <p className="score-label">本次表現</p>
              <p className="score-value">
                <strong>{result.score}</strong>
                <span>/ 100</span>
              </p>
              <p className="score-caption">這是本次回答的練習回饋，不是錄取預測。</p>
            </div>
          )}
        </aside>

        <section className={`content-panel content-panel--${screen}`} aria-busy={isLoading}>
          {screen === "setup" && (
            <form className="setup-form reveal reveal-delay" onSubmit={startInterview}>
              <div className="section-heading">
                <span>01</span>
                <div>
                  <p className="kicker">先設定這次練習</p>
                  <h2>面試設定</h2>
                </div>
              </div>

              <div
                id="provider-settings-status"
                className={`provider-status ${storedProvider ? "is-ready" : "is-missing"}`}
                aria-live="polite"
              >
                <div>
                  <p className="provider-status-label">AI 供應商</p>
                  {!settingsLoaded ? (
                    <p>正在讀取這個瀏覽器的設定……</p>
                  ) : storedProvider ? (
                    <p>
                      <strong>{providerLabel(storedProvider.provider)}</strong>
                      <span aria-hidden="true"> · </span>
                      <span>{storedProvider.model}</span>
                    </p>
                  ) : (
                    <p>尚未儲存 provider、API key 與模型，暫時無法開始面試。</p>
                  )}
                </div>
                <Link className="provider-settings-link" href="/settings">
                  {storedProvider ? "變更 AI 設定" : "前往 AI 設定"}
                  <span aria-hidden="true">↗</span>
                </Link>
              </div>

              <div className="question-count-field">
                <label className="field-label" htmlFor="total-questions">
                  面試題數
                </label>
                <input
                  id="total-questions"
                  className="text-field number-field"
                  type="number"
                  min={MIN_QUESTIONS}
                  max={MAX_QUESTIONS}
                  step="1"
                  inputMode="numeric"
                  value={questionCountInput}
                  onChange={(event) => {
                    setQuestionCountInput(event.target.value);
                    if (error) setError("");
                  }}
                  aria-describedby="question-count-help form-error"
                  aria-invalid={
                    questionCountInput.length > 0 &&
                    !isIntegerInRange(
                      Number(questionCountInput),
                      MIN_QUESTIONS,
                      MAX_QUESTIONS,
                    )
                  }
                  disabled={isLoading}
                  required
                />
                <p className="field-help" id="question-count-help">
                  可設定 {MIN_QUESTIONS} 至 {MAX_QUESTIONS} 題，預設 {DEFAULT_QUESTIONS} 題。
                </p>
              </div>

              <label className="field-label" htmlFor="job-description">
                貼上職缺內容
              </label>
              <textarea
                id="job-description"
                className="text-field job-field"
                value={jobDescription}
                onChange={(event) => {
                  setJobDescription(event.target.value);
                  if (error) setError("");
                }}
                placeholder="例如：負責設計與維護 REST API、與前端及產品團隊合作，熟悉 TypeScript、Node.js 與資料庫設計……"
                minLength={MIN_JOB_DESCRIPTION_LENGTH}
                maxLength={MAX_JOB_DESCRIPTION_LENGTH}
                aria-describedby="job-description-help form-error"
                disabled={isLoading}
                required
              />
              <div className="field-meta" id="job-description-help">
                <span>可包含職責、技能要求與年資條件</span>
                <span>{jobDescription.length.toLocaleString()} / 6,000</span>
              </div>

              <InlineStatus error={error} isLoading={isLoading} loadingText="面試官正在閱讀職缺……" />

              <button
                className="primary-action"
                type="submit"
                disabled={isLoading || !settingsLoaded || !storedProvider}
                aria-describedby="provider-settings-status form-error"
              >
                <span>{isLoading ? "正在準備第一題" : "開始模擬面試"}</span>
                <span aria-hidden="true">↗</span>
              </button>
            </form>
          )}

          {screen === "interview" && (
            <form className="interview-form reveal" onSubmit={submitAnswer}>
              <p className="question-meta">
                QUESTION {String(questionNumber).padStart(2, "0")} / {String(totalQuestions).padStart(2, "0")}
              </p>
              <h1 ref={focusTarget} className="question" tabIndex={-1}>
                {currentQuestion}
              </h1>

              <div className="answer-block">
                <label className="field-label" htmlFor="answer">
                  你的回答
                </label>
                <textarea
                  id="answer"
                  className="text-field answer-field"
                  value={answer}
                  onChange={(event) => {
                    setAnswer(event.target.value);
                    if (error) setError("");
                  }}
                  placeholder="用具體情境、你的行動與結果來回答；不知道也可以誠實說明思考方式。"
                  maxLength={MAX_ANSWER_LENGTH}
                  aria-describedby="answer-help form-error"
                  disabled={isLoading}
                  required
                />
                <div className="field-meta" id="answer-help">
                  <span>建議包含情境、行動、結果</span>
                  <span>{answer.length.toLocaleString()} / 4,000</span>
                </div>
              </div>

              <InlineStatus
                error={error}
                isLoading={isLoading}
                loadingText={
                  questionNumber === totalQuestions
                    ? "面試官正在整理回饋……"
                    : "面試官正在判斷下一題……"
                }
              />

              <button className="primary-action" type="submit" disabled={isLoading}>
                <span>
                  {isLoading
                    ? "正在分析回答"
                    : questionNumber === totalQuestions
                      ? "送出並查看回饋"
                      : "送出回答"}
                </span>
                <span aria-hidden="true">↗</span>
              </button>
            </form>
          )}

          {screen === "result" && result && (
            <div className="result-content reveal">
              <p className="question-meta">FINAL REVIEW</p>
              <h1 ref={focusTarget} tabIndex={-1}>
                你已完成這場 {totalQuestions} 題面試。
              </h1>
              <p className="result-summary">{result.summary}</p>

              <section className="question-reviews" aria-labelledby="question-reviews-heading">
                <div className="result-section-heading">
                  <p className="question-meta">QUESTION BY QUESTION</p>
                  <h2 id="question-reviews-heading">逐題回答指導</h2>
                </div>

                <div className="question-review-list">
                  {turns.map((turn, index) => {
                    const review = result.questionReviews[index];

                    return (
                      <article className="question-review" key={`${index}-${turn.question}`}>
                        <div className="question-review-heading">
                          <span className="question-review-index">
                            {String(index + 1).padStart(2, "0")}
                          </span>
                          <h3>{turn.question}</h3>
                        </div>

                        <div className="review-grid">
                          <section className="review-card review-card-original">
                            <h4>你的回答</h4>
                            <p>{turn.answer}</p>
                          </section>

                          <div className="review-followups">
                            <section className="review-card review-card-guidance">
                              <h4>建議回答架構</h4>
                              <ul className="approach-list">
                                {review.approach.map((step, stepIndex) => (
                                  <li key={`${stepIndex}-${step}`}>{step}</li>
                                ))}
                              </ul>
                            </section>

                            <section className="review-card review-card-reference">
                              <h4>參考回答</h4>
                              <p>{review.exampleAnswer}</p>
                            </section>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>

              <div className="feedback-columns">
                <section>
                  <h2>做得好的地方</h2>
                  <ol className="feedback-list strengths-list">
                    {result.strengths.map((strength, index) => (
                      <li key={`${index}-${strength}`}>
                        <span>{String(index + 1).padStart(2, "0")}</span>
                        <p>{strength}</p>
                      </li>
                    ))}
                  </ol>
                </section>

                <section>
                  <h2>下一次可以更好</h2>
                  <ol className="feedback-list">
                    {result.suggestions.map((suggestion, index) => (
                      <li key={`${index}-${suggestion}`}>
                        <span>{String(index + 1).padStart(2, "0")}</span>
                        <p>{suggestion}</p>
                      </li>
                    ))}
                  </ol>
                </section>
              </div>

              <div className="export-actions">
                <p className="export-actions-label">匯出回饋，方便之後複習</p>
                <div className="export-actions-buttons">
                  <button
                    className="text-action"
                    type="button"
                    onClick={() => {
                      void exportResultAsDocx(buildExportData());
                    }}
                  >
                    匯出 Word
                  </button>
                  <button
                    className="text-action"
                    type="button"
                    disabled={isExportingPdf}
                    onClick={() => {
                      void (async () => {
                        setIsExportingPdf(true);
                        try {
                          await exportResultAsPdf(buildExportData());
                        } finally {
                          setIsExportingPdf(false);
                        }
                      })();
                    }}
                  >
                    {isExportingPdf ? "產生中…" : "匯出 PDF"}
                  </button>
                </div>
              </div>

              <div className="result-actions">
                <button className="primary-action" type="button" onClick={restartSameRole}>
                  <span>用同一職缺再練一次</span>
                  <span aria-hidden="true">↗</span>
                </button>
                <button className="text-action" type="button" onClick={clearRole}>
                  更換職缺
                </button>
              </div>
            </div>
          )}
        </section>
      </main>

      <footer className="footer-note">
        <span>PRIVATE PRACTICE SESSION</span>
        <span>送出時，回答與 BYOK 金鑰會經由本站伺服器轉送至所選 AI 服務</span>
      </footer>
    </div>
  );
}

/**
 * 顯示表單共用的錯誤或忙碌狀態。
 *
 * 容器固定使用 `aria-live="polite"`，讓狀態變化能被輔助技術讀到而不打斷
 * 使用者；錯誤優先於 loading 文字，且沒有訊息時保持空容器以維持
 * `aria-describedby="form-error"` 的穩定目標。
 */
function InlineStatus({
  error,
  isLoading,
  loadingText,
}: {
  error: string;
  isLoading: boolean;
  loadingText: string;
}) {
  return (
    <div id="form-error" className="inline-status" aria-live="polite">
      {error ? (
        <p className="error-message">{error}</p>
      ) : isLoading ? (
        <p className="loading-message">
          <span className="loading-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          {loadingText}
        </p>
      ) : null}
    </div>
  );
}
