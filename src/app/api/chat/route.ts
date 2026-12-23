import { chatWindow } from "@/lib/chatWindow";
import { SERVER_CONFIG } from "@/lib/config";
import { getServerApiKey } from "@/lib/runtimeSecret";
import { getWebSearchContext } from "@/lib/server/webSearch";
import {
  beginChatRequest,
  estimateTokenCount,
  finishChatRequest,
  recordApiRequest,
  recordUpstreamRequest,
} from "@/lib/metrics";
import { NextRequest } from "next/server";
import type { SearchResult } from "@/types";
import { ChatSseDecoder, classifyCompletion } from "@/lib/chatStream";
import { memoText } from "@/lib/comparison";
import { directChat, DirectAnswer, usesNativeChat } from "@/lib/directChat";
import { buildResponsesRequest } from "@/lib/chatRequest";
import {
  extractResponsesStreamDelta,
  extractResponsesText,
  hasResponsesReasoning,
  ImplicitThinkingFilter,
  ReportedModel,
  responseModel,
  responsesTerminal,
  chatUsage,
  type ResponsesTerminal,
} from "@/lib/responsesAdapter";
 

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const body = await req.json();
  const { messages, model, stream = true } = body;
  // Search runs here before inference. Text-only models need no tool support.
  const doSearch = body.web_search === true;
  const encoder = new TextEncoder();

  let searchResults: SearchResult[] = [];
  let searchQuery = "";
  let evidence: { status?: string; selected?: number[] } = {};
  let searchAttempted = false;
  let outboundMessages = Array.isArray(messages) ? [...messages] : [];

  const configuredPrompt = process.env.WORKSTATION_SYSTEM_PROMPT?.trim();
  if (!outboundMessages.some((m: { role: string }) => m.role === "system") && configuredPrompt) {
    outboundMessages = [
      { role: "system", content: configuredPrompt },
      ...outboundMessages,
    ];
  }

  if (doSearch) {
    const lastUserMessage = outboundMessages.at(-1)?.role === "user" ? outboundMessages.at(-1) : undefined;
    searchQuery = typeof lastUserMessage?.content === "string" ? lastUserMessage.content.slice(0, 200).trim() : "";
    if (searchQuery) {
      const searchContext = await getWebSearchContext(searchQuery, true);
      searchAttempted = searchContext.attempted || searchContext.status === "disabled";
      evidence = { status: searchContext.status, selected: searchContext.selected };
      searchResults = searchContext.results;
      searchQuery = searchContext.query;
      if (searchContext.context) {
        outboundMessages = outboundMessages.map((message, index) => {
          if (index === outboundMessages.lastIndexOf(lastUserMessage)) {
            return {
              ...message,
              content: `${searchContext.context}\n用户问题：${message.content}`,
            };
          }
          return message;
        });
      }
    }
  }

  // Add summaries only after retrieval so they cannot become search queries.
  if (typeof body.context_memo === "string" && body.context_memo.trim()) {
    const index = outboundMessages.findIndex(message => message?.role === "user");
    if (index >= 0) {
      const message = outboundMessages[index];
      const prefix = memoText(body.context_memo);
      const content = Array.isArray(message.content)
        ? [{ type: "input_text", text: prefix }, ...message.content]
        : prefix + message.content;
      outboundMessages[index] = { ...message, content };
    }
  }

  let upstreamBody;
  try {
    upstreamBody = buildResponsesRequest(body, outboundMessages);
  } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: 400 });
  }
  const direct = directChat(body, upstreamBody);
  // Do not silently change an explicit opt-in into a plain Responses request.
  if (!direct && usesNativeChat(upstreamBody.model) && body.enable_thinking === true &&
      !upstreamBody.chat_template_kwargs.enable_thinking) {
    return Response.json({error:"当前请求选项不支持深度思考，请使用普通文本对话。"}, {status:400});
  }
  const answer = direct && new DirectAnswer(direct.chat_template_kwargs.enable_thinking);
  const target = direct ? "/workstation/v1/chat/completions" : "/v1/responses";
  const upstream = SERVER_CONFIG.baseUrl + target;
  const implicitThinkingModels = (process.env.WORKSTATION_IMPLICIT_THINKING_MODELS ?? "")
    .split(",").map(id => id.trim());
  const thinkingFilter = new ImplicitThinkingFilter(
    upstreamBody.chat_template_kwargs.enable_thinking && implicitThinkingModels.includes(upstreamBody.model)
  );
  const upstreamAbort = new AbortController();

  let display: ReturnType<typeof chatWindow.start> | undefined;
  const requestStart = performance.now();
  beginChatRequest();

  try {
    const upstreamStart = performance.now();
    const response = await fetch(upstream, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${getServerApiKey()}`,
      },
      body: JSON.stringify(direct ?? upstreamBody),
      redirect: "manual",
      signal: AbortSignal.any([req.signal, upstreamAbort.signal]),
    });
    recordUpstreamRequest(
      "/api/chat",
      direct ? "/v1/chat/completions" : target,
      response.status,
      (performance.now() - upstreamStart) / 1000
    );

    // A dedicated router generates a random 128-bit trace. Never forward
    // backend addresses, credentials, opaque upstream response IDs or worker IDs.
    const routerTrace = response.headers.get("X-Trace-Id");
    const trace = routerTrace && /^[a-f0-9]{32}$/.test(routerTrace)
      ? routerTrace : crypto.randomUUID().replaceAll("-", "");
    const traceHeaders = { "X-Trace-Id": trace, "Cache-Control": "no-store" };
    if (!response.ok || !response.body) {
      const err = await response.text();
      const totalDurationSeconds = (performance.now() - requestStart) / 1000;
      finishChatRequest({
        model,
        durationSeconds: totalDurationSeconds,
        approxTokens: 0,
        status: "failed",
      });
      recordApiRequest("/api/chat", "POST", response.status, totalDurationSeconds);
      const overWindow = [400, 413, 422].includes(response.status) &&
        /context[_ -](?:length[_ -]exceeded|limit|window|overflow|too[_ -]long)|maximum context length|prompt[_ -]too[_ -]long|输入过长|超出上下文/i.test(err);
      const errorText = overWindow
        ? "输入已超出上下文窗口。请缩短问题、移除附件、压缩历史或新建对话后重试。"
        : response.status === 400 && err.includes("engine_request_failed")
          ? "推理服务拒绝了输入，未说明具体原因。如上下文过长，请缩短问题、压缩历史或新建对话后重试。"
          : err.slice(0, 240).replace(/\n/g, " ");
      return Response.json(
        {
          error: errorText || "上游服务返回错误",
          search: searchAttempted
            ? {
                query: searchQuery,
                results: searchResults, ...evidence,
              }
            : undefined,
        },
        { status: response.status || 502, headers: traceHeaders }
      );
    }

    if(usesNativeChat(upstreamBody.model)) display=chatWindow.start("workstation",
      (direct ?? upstreamBody).chat_template_kwargs.enable_thinking === true);
    const contentType = response.headers.get("content-type") || "";
    if (answer && !contentType.includes(stream ? "text/event-stream" : "application/json")) {
      upstreamAbort.abort();
      throw Error("Invalid chat response type");
    }
    if (!stream && contentType.includes("application/json")) {
      const payload = await response.json();
      const generatedFields = answer ? {content:answer.push(payload, false), reasoning:""} : extractResponsesText(payload);
      if (hasResponsesReasoning(payload)) thinkingFilter.acceptStructuredReasoning();
      generatedFields.content = thinkingFilter.push(generatedFields.content);
      const terminal = answer ? answer.end() : responsesTerminal(payload)!;
      const completion = classifyCompletion(generatedFields.content, terminal.finishReason, true);
      display?.finish(completion.status==="completed",answer ? terminal.usage : chatUsage(payload?.usage));
      const generated = [generatedFields.reasoning, generatedFields.content]
        .filter(Boolean)
        .join("\n");
      const totalDurationSeconds = (performance.now() - requestStart) / 1000;
      finishChatRequest({
        model,
        durationSeconds: totalDurationSeconds,
        approxTokens: estimateTokenCount(generated),
        status: completion.status === "completed" ? "completed" : "failed",
      });
      recordApiRequest("/api/chat", "POST", completion.status === "completed" ? 200 : 502, totalDurationSeconds);

      return Response.json({
        id: trace,
        object: "chat.completion",
        model: responseModel(payload) || undefined,
        choices: [
          {
            index: 0,
            message: {
              role: "assistant",
              content: generatedFields.content,
              reasoning: generatedFields.reasoning,
            },
            finish_reason: terminal.finishReason,
          },
        ],
        usage: answer ? terminal.usage : chatUsage(payload?.usage),
        completion,
        ...(completion.status === "empty" || completion.status === "failed" || completion.status === "interrupted"
          ? { error: completion.message } : {}),
        search: searchAttempted
          ? { query: searchQuery, results: searchResults, ...evidence }
          : undefined,
      }, { status: ["empty", "failed", "interrupted"].includes(completion.status) ? 502 : 200, headers: traceHeaders });
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    // The body is transformed: never forward upstream length/encoding headers.
    const headers = new Headers({ "Content-Type": "text/event-stream; charset=utf-8" });
    if(display) headers.set("X-Display-Receipt",display.id);
    headers.set("X-Trace-Id", trace);
    headers.set("Cache-Control", "no-cache, no-store, no-transform");
    headers.set("Server-Timing", "upstream;dur=" + Math.round(performance.now() - upstreamStart));
    headers.set("Connection", "keep-alive");

    const sse = new ChatSseDecoder(Boolean(answer));
    let generatedText = "";
    let generatedReasoning = "";
    const identity = new ReportedModel();
    let finalized = false;
    let terminal: ResponsesTerminal | null = null;
    let cancelled = false;
    let lastThinkingHeartbeat = 0;

    const finalize = (status: "completed" | "failed") => {
      if (finalized) {
        return;
      }
      finalized = true;
      display?.finish(status==="completed",answer ? terminal?.usage : chatUsage(terminal?.usage));
      const durationSeconds = (performance.now() - requestStart) / 1000;
      const approxTokens = estimateTokenCount(
        [generatedReasoning, generatedText].filter(Boolean).join("\n")
      );
      finishChatRequest({
        model,
        durationSeconds,
        approxTokens,
        status,
      });
      recordApiRequest(
        "/api/chat",
        "POST",
        status === "completed" ? 200 : cancelled ? 499 : 502,
        durationSeconds
      );
    };

    const streamBody = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (payload: unknown) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        const processEvents = (text: string, eof = false) => {
          const received=performance.now()-upstreamStart;
          for (const event of sse.push(text, eof)) {
            if (answer && event.kind === "done") {
              terminal = answer.end();
              continue;
            }
            if (event.kind !== "payload") continue;
            identity.observe(event.payload);
            const end = answer ? null : responsesTerminal(event.payload, true);
            if (end) {
              if (terminal) throw new Error("duplicate upstream terminal event");
              terminal = end;
              continue;
            }
            if (hasResponsesReasoning(event.payload)) thinkingFilter.acceptStructuredReasoning();
            const started = answer && answer.reasoningStarted;
            const delta = answer ? { content: answer.push(event.payload), reasoning: "" }
              : extractResponsesStreamDelta(event.payload);
            if(delta.content || delta.reasoning || (answer && answer.reasoningStarted)) display?.token(received);
            // A single SSE comment confirms a real reasoning frame without
            // sending the private text or counting it as visible output.
            if (answer && !started && answer.reasoningStarted) {
              controller.enqueue(encoder.encode(": thinking\n\n"));
            }
            if (!delta.content && !delta.reasoning) continue;
            if (terminal) throw new Error("text after upstream terminal event");
            if (delta.reasoning) thinkingFilter.acceptStructuredReasoning();
            delta.content = thinkingFilter.push(delta.content);
            if (!delta.content && !delta.reasoning) {
              const now = Date.now();
              if (now - lastThinkingHeartbeat >= 1000) {
                controller.enqueue(encoder.encode(": thinking\n\n"));
                lastThinkingHeartbeat = now;
              }
              continue;
            }
            if(delta.content.trim()) display?.body();
            generatedText += delta.content;
            generatedReasoning += delta.reasoning;
            send({ id: trace, object: "chat.completion.chunk",
              choices: [{ index: 0, delta, finish_reason: null }] });
          }
        };
        try {
          if (searchAttempted) {
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({ type: "search_results", query: searchQuery, results: searchResults, ...evidence })}\n\n`
              )
            );
          }

          while (true) {
            const { done, value } = await reader.read();
            if (done) {
              processEvents(decoder.decode(), true);
              const finishReason = terminal?.finishReason ?? "incomplete";
              const completion = classifyCompletion(generatedText, finishReason, terminal !== null);
              send({ id: trace, object: "chat.completion.chunk", model: identity.value || undefined,
                choices: [{ index: 0, delta: {}, finish_reason: finishReason }],
                usage: answer ? terminal?.usage : chatUsage(terminal?.usage), completion });
              controller.enqueue(encoder.encode("data: [DONE]\n\n"));
              finalize(completion.status === "completed" ? "completed" : "failed");
              controller.close();
              return;
            }

            if (value) {
              processEvents(decoder.decode(value, { stream: true }));
            }
          }
        } catch {
          upstreamAbort.abort();
          finalize("failed");
          if (!cancelled) {
            send({ id: trace, choices: [{ index: 0, delta: {}, finish_reason: "error" }],
              error: { code: "upstream_stream_error", message: "上游响应中断，生成未完成。" } });
            controller.enqueue(encoder.encode("data: [DONE]\n\n"));
            controller.close();
          }
        } finally {
          reader.releaseLock();
        }
      },
      async cancel(reason) {
        cancelled = true;
        upstreamAbort.abort();
        finalize("failed");
        await reader.cancel(reason);
      },
    });

    return new Response(streamBody, {
      status: 200,
      headers,
    });
  } catch (error) {
    const totalDurationSeconds = (performance.now() - requestStart) / 1000;
    finishChatRequest({
      model,
      durationSeconds: totalDurationSeconds,
      approxTokens: 0,
      status: "failed",
    });
    display?.finish(false);
    recordApiRequest("/api/chat", "POST", 500, totalDurationSeconds);
    return new Response(
      JSON.stringify({
        error: error instanceof Error ? error.message : "upstream request failed",
      }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      }
    );
  }
}
