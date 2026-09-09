/** 不符合 JSON request 契約或本文上限。 */
export class JsonRequestError extends Error {
  constructor() {
    super("invalid JSON request");
    this.name = "JsonRequestError";
  }
}

/**
 * 逐段讀取 JSON request，在配置完整字串前就中止超出上限的本文。
 *
 * `Content-Length` 只作預檢；真正的安全邊界是 stream 累積的 UTF-8 bytes。
 */
export async function readLimitedJsonRequest(
  request: Request,
  maxBytes: number,
  maxTextLength = maxBytes,
): Promise<unknown> {
  if (
    !Number.isSafeInteger(maxBytes) ||
    maxBytes <= 0 ||
    !Number.isSafeInteger(maxTextLength) ||
    maxTextLength <= 0
  ) {
    throw new JsonRequestError();
  }

  const contentType = request.headers
    .get("content-type")
    ?.split(";", 1)[0]
    .trim()
    .toLowerCase();
  if (contentType !== "application/json") {
    throw new JsonRequestError();
  }

  const rawContentLength = request.headers.get("content-length");
  if (rawContentLength !== null) {
    const contentLength = Number(rawContentLength);
    if (
      !Number.isSafeInteger(contentLength) ||
      contentLength < 0 ||
      contentLength > maxBytes
    ) {
      throw new JsonRequestError();
    }
  }

  if (request.body === null || request.bodyUsed) {
    throw new JsonRequestError();
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      let result: ReadableStreamReadResult<Uint8Array>;
      try {
        result = await reader.read();
      } catch {
        throw new JsonRequestError();
      }

      if (result.done) {
        break;
      }

      totalBytes += result.value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new JsonRequestError();
      }
      chunks.push(result.value);
    }
  } finally {
    reader.releaseLock();
  }

  if (totalBytes === 0) {
    throw new JsonRequestError();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const text = new TextDecoder().decode(bytes);
  if (text.length === 0 || text.length > maxTextLength) {
    throw new JsonRequestError();
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new JsonRequestError();
  }
}
