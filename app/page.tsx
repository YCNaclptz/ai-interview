"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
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

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isStringArray(value: unknown, requireItems = false): value is string[] {
  return (
    Array.isArray(value) &&
    (!requireItems || value.length > 0) &&
    value.every(isNonEmptyString)
  );
}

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

export default function Home() {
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
  const [error, setError] = useState("");
  const focusTarget = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (screen !== "setup") {
      focusTarget.current?.focus();
    }
  }, [currentQuestion, result, screen]);

  async function requestInterview(
    nextTurns: InterviewTurn[],
    requestedTotalQuestions = totalQuestions,
  ) {
    const response = await fetch("/interview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jobDescription: jobDescription.trim(),
        totalQuestions: requestedTotalQuestions,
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

  async function startInterview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const description = jobDescription.trim();
    const requestedTotalQuestions = Number(questionCountInput);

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

    try {
      const payload = await requestInterview([], requestedTotalQuestions);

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
  const questionNumber = Math.min(turns.length + 1, totalQuestions);
  const selectedQuestionCount = Number(questionCountInput);
  const setupQuestionCount = isIntegerInRange(
    selectedQuestionCount,
    MIN_QUESTIONS,
    MAX_QUESTIONS,
  )
    ? selectedQuestionCount
    : null;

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
      </header>

      <main id="main-content" className="workspace">
        <aside className="editorial-intro" aria-label="目前階段說明">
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

        <section className="content-panel" aria-busy={isLoading}>
          {screen === "setup" && (
            <form className="setup-form reveal reveal-delay" onSubmit={startInterview}>
              <div className="section-heading">
                <span>01</span>
                <div>
                  <p className="kicker">先設定這次練習</p>
                  <h2>面試設定</h2>
                </div>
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

              <button className="primary-action" type="submit" disabled={isLoading}>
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
                          <div className="review-card">
                            <h4>你的回答</h4>
                            <p>{turn.answer}</p>
                          </div>

                          <div className="review-card">
                            <h4>建議回答架構</h4>
                            <ul className="approach-list">
                              {review.approach.map((step, stepIndex) => (
                                <li key={`${stepIndex}-${step}`}>{step}</li>
                              ))}
                            </ul>
                          </div>

                          <div className="review-card">
                            <h4>參考回答</h4>
                            <p>{review.exampleAnswer}</p>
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
