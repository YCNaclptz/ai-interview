import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "開始練習",
  description: "貼上職缺描述、選擇題數，開始一場專屬於你的繁體中文 AI 模擬面試。",
};

export default function PracticeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
