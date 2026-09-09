import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "AI 設定",
  description: "設定你要使用的 AI 供應商、API key 與模型。",
};

export default function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
