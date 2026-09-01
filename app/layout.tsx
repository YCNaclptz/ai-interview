import { Noto_Sans_TC, Noto_Serif_TC } from "next/font/google";
import type { Metadata, Viewport } from "next";
import "./globals.css";

const notoSerifTC = Noto_Serif_TC({
  variable: "--font-display",
  subsets: ["latin"],
  display: "swap",
  fallback: ["Songti TC", "PMingLiU", "ui-serif", "serif"],
});

const notoSansTC = Noto_Sans_TC({
  variable: "--font-body",
  subsets: ["latin"],
  display: "swap",
  fallback: ["Microsoft JhengHei", "PingFang TC", "ui-sans-serif", "sans-serif"],
});

/**
 * 根路由的頁面 metadata；由 Next.js 轉成文件 head 內容，讓分享與搜尋摘要
 * 直接描述這個面試練習工具，而不把互動狀態帶進伺服器端文件設定。
 */
export const metadata: Metadata = {
  title: {
    default: "面談室｜AI 面試模擬器",
    template: "%s｜面談室",
  },
  description: "把職缺需求變成一場真正的面試，取得具體的逐題與整體練習回饋。",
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
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-Hant" className={`${notoSerifTC.variable} ${notoSansTC.variable}`}>
      <body>{children}</body>
    </html>
  );
}
