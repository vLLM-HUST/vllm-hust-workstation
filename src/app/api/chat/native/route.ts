import { chatWindow } from "@/lib/chatWindow";
import { SERVER_CONFIG } from "@/lib/config";
import { getServerApiKey } from "@/lib/runtimeSecret";
import { extractChatTextFields } from "@/lib/chatStream";
import { nativeModel as model } from "@/lib/nativeWindow";
import { beginNativeSample, beginChatRequest, finishChatRequest, recordApiRequest, recordUpstreamRequest, recordFirstToken } from "@/lib/metrics";

export const runtime = "nodejs";
const route = "/api/chat/native";
const target = "/v1/chat/completions";
const headers = { "Cache-Control": "no-store, no-transform" };

async function input(req: Request) {
  if (!req.body || !req.headers.get("content-type")?.startsWith("application/json")) throw Error();
  const reader = req.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0, raw = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((size += value.length) > 51200) { await reader.cancel(); throw Error(); }
    raw += decoder.decode(value, { stream: true });
  }
  const data = JSON.parse(raw + decoder.decode());
  const rows = data.messages;
  const thinking = data.enable_thinking === undefined ? false : data.enable_thinking;
  if (data.model !== model || typeof thinking !== "boolean" || data.stream !== true ||
      data.max_output_tokens !== 2048 || Object.keys(data).some(k =>
        !["model","messages","enable_thinking","stream","max_output_tokens"].includes(k)) ||
      !Array.isArray(rows) || rows.length % 2 !== 1 || rows.length > 9) throw Error();
  const messages = rows.map(({ role, content }, i) => {
    if (role !== (i % 2 ? "assistant" : "user") || typeof content !== "string" ||
        !content.trim() || content.length > (i % 2 ? 16384 : 6000)) throw Error();
    return { role, content };
  });
  return { model, messages, stream: true, stream_options: { include_usage: true },
    max_tokens: 2048, chat_template_kwargs: { enable_thinking: thinking } };
}

// The website uses its own bounded entry on the shared Chat service.
export async function POST(req: Request) {
  let body;
  try { body = await input(req); } catch { return new Response(null, { status: 400, headers }); }
  const thinking = body.chat_template_kwargs.enable_thinking;
  const upstreamAbort = new AbortController();
  const signal = AbortSignal.any([req.signal, upstreamAbort.signal, AbortSignal.timeout(90000)]);
  const options = { method: "POST", signal, redirect: "manual" as const, body: JSON.stringify(body),
    headers: { "Content-Type":"application/json", "Accept":"text/event-stream",
      Authorization: "Bearer " + getServerApiKey() } };
  beginChatRequest();
  const sample = beginNativeSample();
  const start = performance.now();
  const elapsed = () => (performance.now() - start) / 1000;
  const display = process.env.WORKSTATION_DASHBOARD_SITE === "9460" ? chatWindow.start("website",thinking) : null;
  let admitted=false;
  let finished = false;
  let ttft: number | undefined, last: number | undefined;
  function finish(status: number, usage?: {prompt_tokens:number;completion_tokens:number}) {
    if (finished) return;
    finished = true;
    const durationSeconds = elapsed();
    if(admitted) display?.finish(status===200,usage);
    sample(status === 200, ttft, last, usage);
    finishChatRequest({ model, durationSeconds, approxTokens: usage?.completion_tokens ?? 0, status: status === 200 ? "completed" : "failed" });
    recordApiRequest(route, "POST", status, durationSeconds);
    if (status !== 200 && status !== 422) upstreamAbort.abort();
  }
  try {
    const response = await fetch(SERVER_CONFIG.baseUrl + target, options);
    const headMs = Math.round(elapsed()*1000);
    recordUpstreamRequest(route, target, response.status, elapsed());
    if (response.status !== 200 || !response.body ||
        response.headers.get("content-type")?.split(";")[0].trim() !== "text/event-stream") {
      const status = response.status === 429 ? 429 : 502;
      finish(status);
      return new Response(null, { status, headers });
    }
    admitted=true;
    const reader = response.body.getReader();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const encoder = new TextEncoder(), decoder = new TextDecoder("utf-8", {fatal:true});
        const send = (data: unknown) => controller.enqueue(encoder.encode("data: " + JSON.stringify(data) + "\n\n"));
        let pending = "", bytes = 0, visible = false, done = false;
        let stop: "stop" | "length" | undefined;
        let usage: {prompt_tokens:number;completion_tokens:number} | undefined;
        try {
          while (!done) {
            const chunk = await reader.read();
            if (chunk.done || (bytes += chunk.value.byteLength) > 2097152) throw Error();
            const received = elapsed();
            pending += decoder.decode(chunk.value, {stream:true});
            const lines = pending.split("\n");
            pending = lines.pop()!;
            for (const raw of lines) {
              const line = raw.trim();
              if (!line || line.startsWith(":")) continue;
              if (!line.startsWith("data:") || done) throw Error();
              const payload = line.slice(5).trim();
              if (payload === "[DONE]") { done = true; continue; }
              const item = JSON.parse(payload);
              if (item.error || item.model !== model || !Array.isArray(item.choices) || item.choices.length > 1) throw Error();
              if (item.usage) {
                const {prompt_tokens,completion_tokens} = item.usage;
                if (Number.isSafeInteger(prompt_tokens) && prompt_tokens >= 0 &&
                    Number.isSafeInteger(completion_tokens) && completion_tokens >= 0)
                  usage = { prompt_tokens, completion_tokens };
              }
              const choice = item.choices[0];
              if (!choice) continue;
              if (stop) throw Error();
              const { content, reasoning } = extractChatTextFields(choice.delta);
              if (reasoning && !thinking) throw Error();
              // Ignore HTTP headers, SSE comments, role-only events and empty deltas.
              // Timestamp at the router client, before parsing or sending website data.
              if (content || reasoning) last = Math.round(received * 1000000) / 1000;
              if (ttft === undefined && last !== undefined) {
                ttft = last;
                display?.token(ttft);
                recordFirstToken(thinking, received);
                send({ timing:{ttft_ms:ttft,first:reasoning ? "reasoning" : "content",thinking} });
              }
              if (content) {
                if (content.trim()) { visible = true; display?.body(); }
                send({ choices:[{delta:{content},finish_reason:null}] });
              }
              if (choice.finish_reason != null) {
                if (!["length","stop"].includes(choice.finish_reason)) throw Error();
                stop = choice.finish_reason;
              }
            }
          }
          if (!stop || ttft === undefined || (stop === "stop" && !visible)) throw Error();
          // DONE terminates SSE, not necessarily HTTP. Let the authenticated
          // router close its response before a downstream client can disconnect.
          // A broken transport must not hold the connection until the full deadline.
          const drain = setTimeout(() => upstreamAbort.abort(), 1500);
          try {
            if (pending.trim()) throw Error();
            for (;;) {
              const tail = await reader.read();
              if (tail.done) break;
              if ((bytes += tail.value.byteLength) > 2097152 ||
                  decoder.decode(tail.value, {stream:true}).trim()) throw Error();
            }
            if (decoder.decode().trim() || finished) throw Error();
          } finally { clearTimeout(drain); }
          send({model,choices:[{delta:{},finish_reason:stop}],usage});
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
          finish(stop === "stop" ? 200 : 422, usage);
        } catch {
          if (!finished) {
            finish(req.signal.aborted ? 499 : 502);
            controller.error(new Error("Generation interrupted"));
          }
        } finally { reader.releaseLock(); }
      },
      cancel() { finish(499); return reader.cancel().catch(()=>{}); },
    });
    return new Response(stream, { headers:{ ...headers, ...(display ? {"X-Display-Receipt":display.id}:{}), "Server-Timing":"upstream;dur="+headMs, "Content-Type":"text/event-stream; charset=utf-8" } });
  } catch {
    finish(502);
    return new Response(null, {status:502,headers});
  }
}
