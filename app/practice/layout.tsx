import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "開始練習",
  description:
    "使用你在瀏覽器儲存的 AI provider 設定，貼上職缺描述並開始繁體中文模擬面試。",
};

export default function PracticeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
