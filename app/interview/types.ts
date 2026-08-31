export const TOTAL_QUESTIONS = 3 as const;

export interface InterviewTurn {
  question: string;
  answer: string;
}

export interface InterviewRequest {
  jobDescription: string;
  turns?: InterviewTurn[];
}

export interface InterviewQuestionResponse {
  phase: "question";
  questionNumber: number;
  totalQuestions: typeof TOTAL_QUESTIONS;
  question: string;
}

export interface InterviewResultResponse {
  phase: "result";
  score: number;
  summary: string;
  strengths: string[];
  suggestions: string[];
}

export type InterviewResponse =
  | InterviewQuestionResponse
  | InterviewResultResponse;
