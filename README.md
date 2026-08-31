# 面談室 AI 面試模擬器

輸入一份職缺描述並選擇 1 到 10 題（預設 3 題）後，AI 面試官會進行繁體中文問答。每一題會依職缺內容與先前回答決定追問或切換主題；完成所選題數後，系統會提供總分、表現摘要、優點、改善建議，以及逐題的回答架構與參考回答。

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

開啟 [http://localhost:3000](http://localhost:3000) 後即可開始練習。

## 驗證

```bash
npm run lint
npm run build
```
