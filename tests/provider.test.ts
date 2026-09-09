import assert from "node:assert/strict";
import test from "node:test";
import type { IncomingMessage } from "node:http";
import { PassThrough } from "node:stream";

import {
  createPinnedRequestOptions,
  getProviderEndpoint,
  isPublicAddress,
  mapProviderUpstreamStatus,
  normalizeModelIds,
  parseBearerApiKey,
  ProviderDnsError,
  ProviderResponseTooLargeError,
  ProviderTimeoutError,
  ProviderUpstreamError,
  ProviderValidationError,
  readProviderResponse,
  requestProviderJson,
  selectPublicAddress,
  validateCustomBaseUrl,
  withProviderTimeout,
} from "../app/interview/provider";
import {
  JsonRequestError,
  readLimitedJsonRequest,
} from "../app/interview/request";
import { handleInterviewRequest } from "../app/interview/handler";
import { handleModelsRequest } from "../app/models/handler";

const SECRET = "sk-route-secret";
const VALID_INTERVIEW_BODY = {
  jobDescription:
    "負責設計與維護 TypeScript API，並與產品和前端團隊協作完成穩定交付。",
  totalQuestions: 1,
  turns: [],
  provider: { id: "openai", model: "example-model" },
} as const;

function createJsonRequest(
  path: string,
  body: unknown,
  authorization: string | null = `Bearer ${SECRET}`,
): Request {
  return new Request(`http://local.test${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(authorization === null ? {} : { Authorization: authorization }),
    },
    body: JSON.stringify(body),
  });
}

function createIncomingResponse(
  statusCode: number,
  headers: IncomingMessage["headers"] = {},
): { response: IncomingMessage; stream: PassThrough } {
  const stream = new PassThrough();
  const response = stream as unknown as IncomingMessage;
  response.statusCode = statusCode;
  response.headers = headers;
  return { response, stream };
}

test("fixed provider endpoints cannot be overridden and use the expected paths", () => {
  assert.equal(
    getProviderEndpoint({ id: "openai", model: "gpt-4o" }, "chat").toString(),
    "https://api.openai.com/v1/chat/completions",
  );
  assert.equal(
    getProviderEndpoint({ id: "openrouter" }, "models").toString(),
    "https://openrouter.ai/api/v1/models",
  );
  assert.throws(
    () => getProviderEndpoint({ id: "openai", baseUrl: "https://example.com" }, "models"),
    ProviderValidationError,
  );
});

test("custom base URL keeps a path prefix and rejects unsafe URL parts", () => {
  assert.equal(
    getProviderEndpoint(
      { id: "custom", model: "my-model", baseUrl: "https://api.example.com/gateway/v1/" },
      "chat",
    ).toString(),
    "https://api.example.com/gateway/v1/chat/completions",
  );

  for (const value of [
    "http://api.example.com",
    "https://api.example.com:8443",
    "https://user:pass@api.example.com",
    "https://api.example.com?redirect=http://127.0.0.1",
    "https://api.example.com?",
    "https://api.example.com/#fragment",
    "https://api.example.com/#",
    "https://127.0.0.1",
    "https://[::1]",
  ]) {
    assert.throws(() => validateCustomBaseUrl(value), ProviderValidationError);
  }

  assert.equal(
    validateCustomBaseUrl("https://api.example.com:443/v1").toString(),
    "https://api.example.com/v1",
  );
});

test("Bearer parser accepts one credential and rejects malformed headers", () => {
  assert.equal(parseBearerApiKey("Bearer sk-test"), "sk-test");
  assert.equal(parseBearerApiKey("bearer key_123"), "key_123");

  for (const value of [
    null,
    "",
    "Token sk-test",
    "Bearer",
    "Bearer  sk-test",
    "Bearer sk test",
    `Bearer ${"x".repeat(4_097)}`,
  ]) {
    assert.throws(() => parseBearerApiKey(value), ProviderValidationError);
  }
});

test("DNS answers allow public dual stack but reject any mixed private answer", () => {
  assert.deepEqual(
    selectPublicAddress([
      { address: "8.8.8.8", family: 4 },
      { address: "2606:4700:4700::1111", family: 6 },
    ]),
    { address: "8.8.8.8", family: 4 },
  );

  assert.throws(
    () =>
      selectPublicAddress([
        { address: "8.8.8.8", family: 4 },
        { address: "10.0.0.1", family: 4 },
      ]),
    ProviderValidationError,
  );
  assert.throws(() => selectPublicAddress([]), ProviderDnsError);
});

test("pinned HTTPS options keep Host and SNI while fixing the selected address", async () => {
  const secret = "sk-header-only";
  const body = JSON.stringify({ model: "example-model", messages: [] });
  const controller = new AbortController();
  const options = createPinnedRequestOptions(
    new URL("https://provider.example.com/v1/chat/completions"),
    { address: "8.8.8.8", family: 4 },
    secret,
    "POST",
    body,
    controller.signal,
  );

  assert.equal(options.hostname, "provider.example.com");
  assert.equal(options.servername, "provider.example.com");
  assert.equal(options.family, 4);
  assert.equal(options.autoSelectFamily, false);
  const headers = options.headers as Record<string, string | number>;
  assert.equal(headers.Authorization, `Bearer ${secret}`);
  assert.equal(headers.Host, "provider.example.com");
  assert.equal(body.includes(secret), false);
  assert.equal(Object.hasOwn(options, "redirect"), false);

  const lookupResult = await new Promise((resolve, reject) => {
    assert.ok(options.lookup);
    options.lookup("provider.example.com", {}, (error, address, family) => {
      if (error) {
        reject(error);
      } else {
        resolve({ address, family });
      }
    });
  });
  assert.deepEqual(lookupResult, { address: "8.8.8.8", family: 4 });
});

test("IPv6 guard only allows public global-unicast addresses", () => {
  assert.equal(isPublicAddress("2003::1"), true);
  for (const value of [
    "100::1",
    "2001::1",
    "2001:db8::1",
    "2002::1",
    "3fff::1",
    "fc00::1",
    "fe80::1",
    "::ffff:8.8.8.8",
  ]) {
    assert.equal(isPublicAddress(value), false, value);
  }
});

test("IPv4 guard rejects loopback, private, link-local, reserved, and test ranges", () => {
  assert.equal(isPublicAddress("8.8.8.8"), true);
  for (const value of [
    "0.0.0.0",
    "10.0.0.1",
    "100.64.0.1",
    "127.0.0.1",
    "169.254.1.1",
    "172.16.0.1",
    "192.168.0.1",
    "192.0.2.1",
    "198.18.0.1",
    "198.51.100.1",
    "203.0.113.1",
    "224.0.0.1",
    "255.255.255.255",
  ]) {
    assert.equal(isPublicAddress(value), false, value);
  }
});

test("model IDs are trimmed, deduplicated, sorted, and capped at 1,000", () => {
  const source = [
    { id: " z-model " },
    { id: "a-model" },
    { id: "a-model" },
    { id: "" },
    { id: 42 },
    ...Array.from({ length: 1_005 }, (_, index) => ({
      id: `model-${String(index).padStart(4, "0")}`,
    })),
  ];

  const ids = normalizeModelIds(source);
  assert.equal(ids.length, 1_000);
  assert.deepEqual(ids.slice(0, 2), ["a-model", "model-0000"]);
  assert.equal(ids.at(-1), "model-0998");
  assert.equal(ids.includes("model-0999"), false);
});

test("upstream errors map to the documented public statuses without body details", () => {
  assert.equal(mapProviderUpstreamStatus(400), 400);
  assert.equal(mapProviderUpstreamStatus(401), 401);
  assert.equal(mapProviderUpstreamStatus(403), 401);
  assert.equal(mapProviderUpstreamStatus(404), 404);
  assert.equal(mapProviderUpstreamStatus(408), 504);
  assert.equal(mapProviderUpstreamStatus(429), 429);
  assert.equal(mapProviderUpstreamStatus(502), 502);
  assert.equal(mapProviderUpstreamStatus(504), 504);
  assert.equal(mapProviderUpstreamStatus(302), 502);
  assert.equal(mapProviderUpstreamStatus(500), 502);

  const secret = "must-not-appear";
  const error = new ProviderUpstreamError(401);
  assert.equal(String(error).includes(secret), false);
  assert.equal(JSON.stringify(error).includes(secret), false);
});

test("provider timeout aborts the operation signal and returns a fixed error", async () => {
  let observedSignal: AbortSignal | undefined;
  await assert.rejects(
    withProviderTimeout(10, (signal) => {
      observedSignal = signal;
      return new Promise<never>(() => {});
    }),
    ProviderTimeoutError,
  );
  assert.equal(observedSignal?.aborted, true);
  assert.equal(await withProviderTimeout(50, async () => "ok"), "ok");
});

test("a DNS result arriving after timeout never reaches the pinned socket sender", async () => {
  let releaseResolution:
    | ((value: { address: string; family: 4 }) => void)
    | undefined;
  let sendCount = 0;

  const pending = requestProviderJson(
    {
      id: "custom",
      model: "example-model",
      baseUrl: "https://provider.example.com/v1",
    },
    "sk-timeout-test",
    "chat",
    { model: "example-model", messages: [] },
    { timeoutMs: 10, maxResponseBytes: 128 },
    {
      resolveAddress: async () =>
        new Promise((resolve) => {
          releaseResolution = resolve;
        }),
      sendPinnedHttps: async () => {
        sendCount += 1;
        return "{}";
      },
    },
  );

  await assert.rejects(pending, ProviderTimeoutError);
  assert.ok(releaseResolution);
  releaseResolution({ address: "8.8.8.8", family: 4 });
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(sendCount, 0);
});

test("redirect and oversized provider responses close both response and request", async () => {
  {
    const { response } = createIncomingResponse(302, { location: "https://elsewhere.test" });
    let requestClosed = false;
    await assert.rejects(
      readProviderResponse(
        response,
        () => {
          requestClosed = true;
        },
        64,
      ),
      (error: unknown) =>
        error instanceof ProviderUpstreamError && error.status === 302,
    );
    assert.equal(response.destroyed, true);
    assert.equal(requestClosed, true);
  }

  {
    const { response, stream } = createIncomingResponse(200);
    let requestClosed = false;
    const result = readProviderResponse(
      response,
      () => {
        requestClosed = true;
      },
      5,
    );
    stream.end("123456");
    await assert.rejects(result, ProviderResponseTooLargeError);
    assert.equal(response.destroyed, true);
    assert.equal(requestClosed, true);
  }
});

test("interview route keeps the key in the header seam and returns safe no-store JSON", async () => {
  const serializedBody = JSON.stringify(VALID_INTERVIEW_BODY);
  assert.equal(serializedBody.includes(SECRET), false);

  let observedKey = "";
  const response = await handleInterviewRequest(
    createJsonRequest("/interview", VALID_INTERVIEW_BODY),
    async (provider, apiKey, messages) => {
      observedKey = apiKey;
      assert.deepEqual(provider, {
        id: "openai",
        model: "example-model",
        baseUrl: undefined,
      });
      assert.equal(messages.length, 2);
      return {
        choices: [
          { message: { content: JSON.stringify({ question: "請分享一次跨團隊協作的經驗。" }) } },
        ],
      };
    },
  );

  const responseText = await response.text();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(observedKey, SECRET);
  assert.equal(responseText.includes(SECRET), false);
  assert.equal(JSON.parse(responseText).phase, "question");
});

test("interview route maps 400/401/404/429/502/504 without leaking the key", async () => {
  const missingKey = await handleInterviewRequest(
    createJsonRequest("/interview", VALID_INTERVIEW_BODY, null),
  );
  assert.equal(missingKey.status, 401);
  assert.equal(missingKey.headers.get("cache-control"), "no-store");

  const invalidProvider = await handleInterviewRequest(
    createJsonRequest("/interview", {
      ...VALID_INTERVIEW_BODY,
      provider: { id: "unknown", model: "example-model" },
    }),
  );
  assert.equal(invalidProvider.status, 400);

  const cases: Array<{ error: Error; status: number }> = [
    { error: new ProviderUpstreamError(400), status: 400 },
    { error: new ProviderUpstreamError(401), status: 401 },
    { error: new ProviderUpstreamError(404), status: 404 },
    { error: new ProviderUpstreamError(429), status: 429 },
    { error: new ProviderUpstreamError(500), status: 502 },
    { error: new ProviderTimeoutError(), status: 504 },
  ];

  for (const entry of cases) {
    const response = await handleInterviewRequest(
      createJsonRequest("/interview", VALID_INTERVIEW_BODY),
      async () => {
        throw entry.error;
      },
    );
    const responseText = await response.text();
    assert.equal(response.status, entry.status);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(responseText.includes(SECRET), false);
  }
});

test("models route forwards only the header key and normalizes the provider payload", async () => {
  const body = { provider: "openrouter" } as const;
  assert.equal(JSON.stringify(body).includes(SECRET), false);
  let observedKey = "";

  const response = await handleModelsRequest(
    createJsonRequest("/models", body),
    async (input, apiKey) => {
      observedKey = apiKey;
      assert.deepEqual(input, body);
      return { data: [{ id: "z-model" }, { id: "a-model" }, { id: "a-model" }] };
    },
  );
  const responseText = await response.text();

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(observedKey, SECRET);
  assert.equal(responseText.includes(SECRET), false);
  assert.deepEqual(JSON.parse(responseText), { models: ["a-model", "z-model"] });
});

test("504 responses distinguish the local timeout from the upstream timeout", async () => {
  const interviewLocal = await handleInterviewRequest(
    createJsonRequest("/interview", VALID_INTERVIEW_BODY),
    async () => {
      throw new ProviderTimeoutError();
    },
  );
  const interviewUpstream = await handleInterviewRequest(
    createJsonRequest("/interview", VALID_INTERVIEW_BODY),
    async () => {
      throw new ProviderUpstreamError(504);
    },
  );
  const modelsLocal = await handleModelsRequest(
    createJsonRequest("/models", { provider: "openai" }),
    async () => {
      throw new ProviderTimeoutError();
    },
  );
  const modelsUpstream = await handleModelsRequest(
    createJsonRequest("/models", { provider: "openai" }),
    async () => {
      throw new ProviderUpstreamError(504);
    },
  );

  for (const response of [
    interviewLocal,
    interviewUpstream,
    modelsLocal,
    modelsUpstream,
  ]) {
    assert.equal(response.status, 504);
    assert.equal(response.headers.get("cache-control"), "no-store");
  }

  const interviewLocalBody = JSON.parse(await interviewLocal.text());
  const interviewUpstreamBody = JSON.parse(await interviewUpstream.text());
  const modelsLocalBody = JSON.parse(await modelsLocal.text());
  const modelsUpstreamBody = JSON.parse(await modelsUpstream.text());

  assert.ok(String(interviewLocalBody.error).includes("面談室已中止"));
  assert.ok(String(modelsLocalBody.error).includes("面談室已中止"));
  assert.ok(String(interviewUpstreamBody.error).includes("服務端回報逾時"));
  assert.ok(String(modelsUpstreamBody.error).includes("服務端回報逾時"));
  assert.notEqual(interviewLocalBody.error, interviewUpstreamBody.error);
  assert.notEqual(modelsLocalBody.error, modelsUpstreamBody.error);
});

test("JSON request reader enforces content type and stream byte caps", async () => {
  const parsed = await readLimitedJsonRequest(
    new Request("http://local.test", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ ok: true }),
    }),
    128,
  );
  assert.deepEqual(parsed, { ok: true });

  await assert.rejects(
    readLimitedJsonRequest(
      new Request("http://local.test", {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: "{}",
      }),
      128,
    ),
    JsonRequestError,
  );

  let cancelled = false;
  const oversizedStream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"part":"'));
      controller.enqueue(new TextEncoder().encode('too-large"}'));
    },
    cancel() {
      cancelled = true;
    },
  });
  await assert.rejects(
    readLimitedJsonRequest(
      new Request("http://local.test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: oversizedStream,
        duplex: "half",
      } as RequestInit & { duplex: "half" }),
      10,
    ),
    JsonRequestError,
  );
  assert.equal(cancelled, true);
});
