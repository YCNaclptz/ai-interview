# 面談室 AI 面試模擬器

面談室是以職缺需求為起點的 AI 面試練習工具。產品首頁 `/` 先介紹練習方式，實際練習從 `/practice` 開始：輸入一份職缺描述並選擇 1 到 10 題（預設 3 題）後，AI 面試官會進行繁體中文問答。每一題會依職缺內容與先前回答決定追問或切換主題；完成所選題數後，系統會提供總分、表現摘要、優點、改善建議，以及逐題的回答架構與參考回答。結果頁可把這份回饋匯出成 Word（`.docx`）或 PDF，方便之後複習；匯出完全在瀏覽器端進行，資料不會離開目前的工作階段。

## 快速開始

```bash
npm install
npm run dev
```

啟動後開啟 [http://localhost:3000](http://localhost:3000)，先到 `/settings` 儲存 AI provider、API key 與 model，再到 `/practice` 開始練習。

## BYOK 與 AI provider

面談室採用 BYOK（Bring Your Own Key）：API key 由使用者提供，不由面談室代管。設定頁會把 provider、API key、model 與自訂 base URL 保存在目前瀏覽器的 `localStorage`，直到使用者清除；面談內容本身只存在這次瀏覽器工作階段，不提供跨工作階段的練習紀錄。

目前的使用模式如下：

- **OpenAI**：使用 OpenAI 的 OpenAI-compatible Chat Completions 端點。
- **OpenRouter**：使用 OpenRouter 的 OpenAI-compatible 端點，可在同一個 gateway 選擇其提供的模型。
- **Custom**：填入另一個符合 OpenAI Chat Completions 格式的自訂 provider；`baseUrl` 必須是可從部署伺服器連線的公開 HTTPS URL。

面談室不提供 Anthropic 或 Gemini 的原生 API adapter。若要使用這些模型，必須由支援 OpenAI-compatible 介面的 gateway/provider 暴露端點，並依該 gateway 的規則設定 model；不能直接把 Anthropic 或 Gemini 原生 endpoint 當成 Custom endpoint。

## 路由與 API 契約

- `/`：產品首頁、流程說明、資料使用說明與 AI 設定入口。
- `/settings`：在瀏覽器設定 BYOK provider、API key、model，以及 Custom provider 的 base URL；也可清除已儲存設定。
- `/models`：供設定頁取得 provider 的模型清單。這是便利的 discovery 路徑，不是每個 provider 都必須支援的能力。
- `/practice`：輸入職缺並進行問答；瀏覽器記憶完整的本次 `turns`。
- `POST /interview`：透過本站伺服器把請求轉送到選定的 provider，回傳下一題或最終回饋。

### `POST /interview`

API key 放在 `Authorization` header，不放進 JSON body：

```http
POST /interview
Authorization: Bearer <provider-api-key>
Content-Type: application/json
```

```json
{
  "jobDescription": "職缺描述，至少 20 個字",
  "totalQuestions": 3,
  "turns": [
    {
      "question": "面試官先前提出的問題",
      "answer": "使用者對該問題的回答"
    }
  ],
  "provider": {
    "id": "openai",
    "model": "model-id"
  }
}
```

`totalQuestions` 必須是 1 到 10 的整數；`turns` 必須依原本問答順序傳送完整的已完成前綴，每一筆只有 `question` 與 `answer`。題目尚未完成時，回應的 `phase` 是 `question`；當 `turns.length === totalQuestions` 時，回應的 `phase` 是 `result`，並包含逐題對應的回饋。錯誤回應以 HTTP status 搭配 `{ "error": "..." }` 傳回。

使用 Custom provider 時，body 的 provider 物件要改為：

```json
{
  "id": "custom",
  "model": "model-id",
  "baseUrl": "https://public-provider.example.com/v1"
}
```

伺服器會將 base URL 正規化為 provider 的 OpenAI-compatible Chat Completions 路徑。`baseUrl` 必須是公開、可由部署環境連線的 HTTPS 絕對 URL；`localhost`、loopback、私有網路位址、僅在使用者電腦可見的服務，以及明文 HTTP 都不在支援範圍。部署在雲端時，使用者電腦上的 Ollama 或其他本機服務不會因為瀏覽器能連線就變成部署伺服器可連線。

### `POST /models` 與手動 fallback

設定頁只會在使用者按下「載入模型」時，以相同的 `Authorization: Bearer <provider-api-key>` header 呼叫 `POST /models`。body 為 `{ "provider": "openai" }`、`{ "provider": "openrouter" }`，或 Custom 使用的 `{ "provider": "custom", "baseUrl": "https://public-provider.example.com/v1" }`；本站再向上游送出 `GET /models`，並回傳 `{ "models": ["model-id"] }`。

provider 沒有模型清單端點、端點拒絕請求、回傳格式不相容或清單為空時，仍可在設定頁手動輸入 model ID；清單載入失敗不應阻止已知 model 的使用。這個 fallback 只負責讓使用者填入 ID，實際模型是否存在仍由所選 provider 回應決定。

## 資料流與隱私邊界

面談內容與 provider 設定是兩種不同的瀏覽器資料：

- 職缺描述、問題與回答只留在目前的練習工作階段；面談室不提供登入後的跨工作階段紀錄。
- provider、API key、model 與 base URL 會留在 `localStorage`，直到使用者在 `/settings` 清除，或自行清除該瀏覽器資料。
- 每次取得下一題、送出回答或整理最終回饋時，面試資料與 API key 都會經由本站伺服器轉送到所選 provider。面談室程式不會持久化或記錄 API key；但 provider 與 hosting 平台自己的請求保留、存取記錄、監控與訓練政策仍適用。
- 請不要貼上身分證號、聯絡方式、密碼、存取 token 或公司機密等不必要的敏感資料。BYOK 不代表資料不會離開瀏覽器，也不代表 provider 或 hosting 沒有 retention/logging。

## 公開部署要求

這個 MVP 沒有帳號系統，也不應把單一 Node.js 程序內的計數器當成正式防護。公開部署前，請在反向代理、平台 gateway 或既有 edge 層完成下列邊界：

- 對 `/interview` 與 `/models` 設定可跨執行個體的 rate limit、timeout、request body 大小上限與必要的拒絕策略；可依 IP、使用者或已建立的外部 session 做限制。
- 在 access log、反向代理 log、trace、error telemetry 與平台 request log 中 redact `Authorization` header；不要把 API key、完整 request body、職缺內容或回答寫入可查詢的診斷資料。
- 允許部署伺服器對已核准的 provider host 與 Custom 公開 HTTPS endpoint 做 outbound egress，並維持 TLS 驗證與公開 HTTPS 限制；不要為了連本機模型而放寬成任意內網或明文 URL。
- 關閉面試資料與 API 回應的快取，並依 hosting/provider 的 retention、logging、egress 與資料處理政策做部署評估。

## 驗證

```bash
npm run lint
npm run build
```

本機檢查可以驗證 Next.js 編譯與靜態契約；它不等同於已登入的瀏覽器流程、實際 provider 回應、部署 gateway rate limit、hosting log redaction 或雲端 egress 已完成驗證。
