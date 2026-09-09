import { handleModelsRequest } from "./handler";

/** 讓模型 discovery 在 Node.js runtime 執行 DNS 與 TLS pin。 */
export const runtime = "nodejs";

/** 公開 Route Handler 保持最小匯出面，實際驗證與 provider 呼叫在 handler。 */
export async function POST(request: Request): Promise<Response> {
  return handleModelsRequest(request);
}
