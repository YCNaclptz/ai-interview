import type { Metadata, Viewport } from "next";
import "./globals.css";

/**
 * 根路由的頁面 metadata；由 Next.js 轉成文件 head 內容，讓分享與搜尋摘要
 * 直接描述這個面試練習工具，而不把互動狀態帶進伺服器端文件設定。
 */
export const metadata: Metadata = {
  title: "面談室｜AI 面試模擬器",
  description: "依照職缺內容進行可自訂題數的 AI 模擬面試，並取得逐題與整體回饋。",
};

/**
 * 根文件的行動裝置視口契約；`viewportFit: "cover"` 允許版面延伸至螢幕邊緣，
 * 再由 globals.css 的 safe-area inset 避開瀏海與手勢區；`themeColor` 則讓
 * 瀏覽器外框與頁面底色保持一致。
 */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f4efe5",
};

/**
 * 應用程式的根 layout。
 *
 * 這個元件維持 Next.js App Router 所需的唯一 `html`/`body` 邊界，並以
 * `lang="zh-Hant"` 宣告主要語言；`children` 是目前路由頁面，原樣放入 body
 * 以保留各頁面的互動與焦點管理。
 */
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-Hant">
      <body>{children}</body>
    </html>
  );
}
