/**
 * 面試流程可接受的最少題數；設定頁與 `/interview` Route Handler 共用這個邊界。
 */
export const MIN_QUESTIONS = 1 as const;
/**
 * 面試流程可接受的最多題數；限制請求大小與一次練習的回饋範圍。
 */
export const MAX_QUESTIONS = 10 as const;
/**
 * 沒有指定題數時採用的預設值，前後端都以此值建立一場新練習。
 */
export const DEFAULT_QUESTIONS = 3 as const;

/** `/interview` 與 `/models` 可選用的上游 provider。 */
export type ProviderId = "openai" | "openrouter" | "custom";

/**
 * 使用者本次請求選用的 provider 與模型。
 *
 * `baseUrl` 只供 `custom` provider 使用；固定 provider 的 base URL 由服務端
 * 決定，避免把任意上游位置交給瀏覽器輸入。
 */
export interface ProviderSelection {
  id: ProviderId;
  model: string;
  baseUrl?: string;
}

/** 瀏覽器送往 `/models` 的 provider discovery 請求。 */
export interface ModelsRequest {
  provider: ProviderId;
  baseUrl?: string;
}

/** `/models` 對前端公開的模型 ID 清單。 */
export interface ModelsResponse {
  models: string[];
}

/**
 * 一場面試中已完成的一輪問答。
 *
 * 陣列順序代表實際面試順序；前端只在該輪請求成功後才把它納入歷史，
 * 因此同一份資料既是下一題的上下文，也是最終逐題回饋的對應基準。
 */
export interface InterviewTurn {
  /** 面試官已提出的問題文字，會與同一輪的回答成對傳送。 */
  question: string;
  /** 使用者提交的回答文字；請求邊界會再做型別、空白與長度驗證。 */
  answer: string;
}

/**
 * 瀏覽器送往 `/interview` 的 JSON 請求資料。
 *
 * `totalQuestions` 與 `turns` 可省略，代表交由服務端採用預設題數或空的歷史；
 * 若存在，服務端會把職缺描述、題數與每一輪文字視為不可信輸入並重新驗證。
 */
export interface InterviewRequest {
  /** 用來選擇問題與評分標準的職缺描述。 */
  jobDescription: string;
  /** 本次請求使用的 provider、模型與（僅 custom 允許的）base URL。 */
  provider: ProviderSelection;
  /** 本次練習的固定題數，範圍由共享題數常數及服務端驗證共同界定。 */
  totalQuestions?: number;
  /** 先前已成功完成的問答，順序不可重排。 */
  turns?: InterviewTurn[];
}

/**
 * `/interview` 在面試進行中的回應。
 *
 * `phase` 是判別聯集的標記；題號採一為起始，且服務端會以目前歷史長度
 * 推導下一題，讓前端能拒絕與本地進度不一致的回應。
 */
export interface InterviewQuestionResponse {
  phase: "question";
  /** 即將回答的題目序號，從 1 開始。 */
  questionNumber: number;
  /** 本次練習建立時承諾的總題數。 */
  totalQuestions: number;
  /** 下一題的非空問題文字。 */
  question: string;
}

/**
 * 對單一 `InterviewTurn` 的回答指導。
 *
 * 陣列位置與輸入的 turns 一一對應，不另以問題文字作為識別碼，避免文字
 * 重複或改寫時破壞對應關係；服務端會限制架構項目數與內容長度。
 */
export interface InterviewQuestionReview {
  /** 將回答拆成可執行步驟的建議架構。 */
  approach: string[];
  /** 供使用者改寫的參考回答；模型 prompt 要求不得捏造未提供的個人經歷。 */
  exampleAnswer: string;
}

/**
 * `/interview` 在完成所有題目後的總結回應。
 *
 * 回饋必須涵蓋整場練習：分數落在 0–100，兩組清單提供整體方向，
 * `questionReviews` 則依 turns 原順序提供每題的對應指導。
 */
export interface InterviewResultResponse {
  phase: "result";
  /** 本次練習的整體分數，服務端輸出 0–100 的數值。 */
  score: number;
  /** 對整體表現的非空摘要。 */
  summary: string;
  /** 已展現的優勢清單。 */
  strengths: string[];
  /** 下一次練習可採取的改善清單。 */
  suggestions: string[];
  /** 與每一輪 turns 依索引對應的逐題回饋。 */
  questionReviews: InterviewQuestionReview[];
}

/**
 * 面試端點的所有成功回應形狀。
 *
 * 呼叫端應先檢查 `phase`，再讀取對應分支欄位；這個判別聯集不包含錯誤
 * 回應，錯誤會以 HTTP 狀態與 `{ error: string }` 物件另行傳回。
 */
export type InterviewResponse =
  | InterviewQuestionResponse
  | InterviewResultResponse;
