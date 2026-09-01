# 面談室 AI 面試模擬器

面談室是以職缺需求為起點的 AI 面試練習工具。產品首頁 `/` 先介紹練習方式，實際練習從 `/practice` 開始：輸入一份職缺描述並選擇 1 到 10 題（預設 3 題）後，AI 面試官會進行繁體中文問答。每一題會依職缺內容與先前回答決定追問或切換主題；完成所選題數後，系統會提供總分、表現摘要、優點、改善建議，以及逐題的回答架構與參考回答。

## 環境設定

在專案根目錄的 `.env.local` 設定 OpenAI-compatible LiteLLM 端點：

```dotenv
LITELLM_BASE_URL=https://your-litellm-host/v1
LITELLM_API_KEY=your-api-key
LITELLM_MODEL=your-model-name
```

這些變數只由伺服器端的 `/interview` Route Handler 讀取，不需要也不應加上 `NEXT_PUBLIC_` 前綴。

目前版本是無登入、由瀏覽器攜帶完整問答內容的 MVP。若要公開部署，請在平台閘道或既有登入層加入可跨執行個體運作的 rate limit；不要用單一 Node.js 程序內的計數器當成正式防護。

## 本機執行

```bash
npm install
npm run dev
```

啟動後可依下列路由使用：

- [http://localhost:3000](http://localhost:3000)：產品首頁，了解面談室的練習流程。
- [http://localhost:3000/practice](http://localhost:3000/practice)：開始設定職缺並進行面試練習。
- `POST /interview`：由 `/practice` 呼叫的伺服器端 Route Handler，負責取得下一題或最終回饋，不是使用者瀏覽的頁面。

## 驗證

```bash
npm run lint
npm run build
```
