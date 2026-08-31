export const MIN_QUESTIONS = 1 as const;
export const MAX_QUESTIONS = 10 as const;
export const DEFAULT_QUESTIONS = 3 as const;

export interface InterviewTurn {
  question: string;
  answer: string;
}

export interface InterviewRequest {
  jobDescription: string;
  totalQuestions?: number;
  turns?: InterviewTurn[];
}

export interface InterviewQuestionResponse {
  phase: "question";
  questionNumber: number;
  totalQuestions: number;
  question: string;
}

export interface InterviewQuestionReview {
  approach: string[];
  exampleAnswer: string;
}

export interface InterviewResultResponse {
  phase: "result";
  score: number;
  summary: string;
  strengths: string[];
  suggestions: string[];
  questionReviews: InterviewQuestionReview[];
}

export type InterviewResponse =
  | InterviewQuestionResponse
  | InterviewResultResponse;
