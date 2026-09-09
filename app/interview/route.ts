import { handleInterviewRequest } from "./handler";

/** 明確選用 Node.js runtime，讓部署平台以伺服器執行環境處理模型請求。 */
export const runtime = "nodejs";

/** 公開 Route Handler 保持最小匯出面，實際驗證與 provider 呼叫在 handler。 */
export async function POST(request: Request): Promise<Response> {
  return handleInterviewRequest(request);
}
