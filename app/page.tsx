"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type {
  InterviewResponse,
  InterviewResultResponse as InterviewResult,
  InterviewTurn,
} from "@/app/interview/types";

const MIN_JOB_DESCRIPTION_LENGTH = 20;
const MAX_JOB_DESCRIPTION_LENGTH = 6_000;
const MAX_ANSWER_LENGTH = 4_000;

type Screen = "setup" | "interview" | "result";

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

function isInterviewResponse(payload: unknown): payload is InterviewResponse {
  if (typeof payload !== "object" || payload === null || !("phase" in payload)) {
    return false;
  }

  if (payload.phase === "question") {
    return "question" in payload && typeof payload.question === "string";
  }

  return (
    payload.phase === "result" &&
    "score" in payload &&
    typeof payload.score === "number" &&
    "summary" in payload &&
    typeof payload.summary === "string" &&
    "strengths" in payload &&
    Array.isArray(payload.strengths) &&
    "suggestions" in payload &&
    Array.isArray(payload.suggestions)
  );
}

export default function Home() {
  const [screen, setScreen] = useState<Screen>("setup");
  const [jobDescription, setJobDescription] = useState("");
  const [turns, setTurns] = useState<InterviewTurn[]>([]);
  const [currentQuestion, setCurrentQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [result, setResult] = useState<InterviewResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const focusTarget = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (screen !== "setup") {
      focusTarget.current?.focus();
    }
  }, [currentQuestion, result, screen]);

  async function requestInterview(nextTurns: InterviewTurn[]) {
    const response = await fetch("/interview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jobDescription: jobDescription.trim(),
        turns: nextTurns,
      }),
    });

    const payload: unknown = await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(responseErrorMessage(payload));
    }

    if (!isInterviewResponse(payload)) {
      throw new Error("面試官回傳了無法辨識的內容，請再試一次。");
    }

    return payload;
  }

  async function startInterview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const description = jobDescription.trim();

    if (description.length < MIN_JOB_DESCRIPTION_LENGTH) {
      setError(`請至少輸入 ${MIN_JOB_DESCRIPTION_LENGTH} 個字，讓面試官理解職缺需求。`);
      return;
    }

    setError("");
    setIsLoading(true);

    try {
      const payload = await requestInterview([]);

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

  function restartSameRole() {
    setTurns([]);
    setCurrentQuestion("");
    setAnswer("");
    setResult(null);
    setError("");
    setScreen("setup");
  }

  function clearRole() {
    restartSameRole();
    setJobDescription("");
  }

  const activeStep = screen === "setup" ? 1 : screen === "interview" ? 2 : 3;
  const questionNumber = Math.min(turns.length + 1, 3);

  return (
    <div className="page-shell">
      <header className="masthead">
        <Link className="brand" href="/" aria-label="面談室首頁">
          <span className="brand-mark" aria-hidden="true" />
          <span>
            <strong>面談室</strong>
            <small>AI INTERVIEW STUDIO</small>
          </span>
        </Link>

        <ol className="stage-nav" aria-label="面試流程">
          {["設定職缺", "三輪問答", "面試回饋"].map((label, index) => {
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
      </header>

      <main id="main-content" className="workspace">
        <aside className="editorial-intro" aria-label="目前階段說明">
          {screen === "setup" && (
            <div className="reveal">
              <p className="eyebrow">ROLE-SPECIFIC PRACTICE</p>
              <h1>把職缺需求，變成一場真正的面試。</h1>
              <p className="lede">
                貼上職缺描述。面試官會依你的回答選擇追問或換題，三題後整理出具體評分與下一步建議。
              </p>
              <dl className="session-notes">
                <div>
                  <dt>題數</dt>
                  <dd>3 題</dd>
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
                0{questionNumber}
              </p>
              <p className="round-caption">第 {questionNumber} 題，共 3 題</p>
              <div className="progress-track" aria-hidden="true">
                <span style={{ width: `${(questionNumber / 3) * 100}%` }} />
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

        <section className="content-panel" aria-busy={isLoading}>
          {screen === "setup" && (
            <form className="setup-form reveal reveal-delay" onSubmit={startInterview}>
              <div className="section-heading">
                <span>01</span>
                <div>
                  <p className="kicker">先讓面試官讀懂這份工作</p>
                  <h2>職缺描述</h2>
                </div>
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

              <button className="primary-action" type="submit" disabled={isLoading}>
                <span>{isLoading ? "正在準備第一題" : "開始模擬面試"}</span>
                <span aria-hidden="true">↗</span>
              </button>
            </form>
          )}

          {screen === "interview" && (
            <form className="interview-form reveal" onSubmit={submitAnswer}>
              <p className="question-meta">
                QUESTION {String(questionNumber).padStart(2, "0")} / 03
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
                loadingText={questionNumber === 3 ? "面試官正在整理回饋……" : "面試官正在判斷下一題……"}
              />

              <button className="primary-action" type="submit" disabled={isLoading}>
                <span>
                  {isLoading
                    ? "正在分析回答"
                    : questionNumber === 3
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
                你已完成這場面試。
              </h1>
              <p className="result-summary">{result.summary}</p>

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
        <span>回答會送至已設定的 AI 服務產生本次內容</span>
      </footer>
    </div>
  );
}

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
