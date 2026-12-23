import { extractChatTextFields } from "./chatStream";
import { nativeModel } from "./nativeWindow";
import type { buildResponsesRequest } from "./chatRequest";

const supported = new Set(["model","messages","stream","max_tokens","max_output_tokens",
  "web_search","context_memo","enable_thinking","temperature","top_p"]);

// The 9460 native Chat path has independent capability checks. The shared
// Responses bridge advertises its own, narrower policy in /v1/models.
export function usesNativeChat(model: string) {
  return process.env.WORKSTATION_DASHBOARD_SITE === "9460" && model === nativeModel;
}

// Use the already validated budget and post-search messages. Never retry an
// accepted generation on another protocol. Retain Responses for its own options.
export function directChat(body: Record<string, unknown>, req: ReturnType<typeof buildResponsesRequest>) {
  if (!usesNativeChat(req.model) ||
      !Object.keys(body).every(k => supported.has(k)) || !req.input.length ||
      !req.input.every(m => record(m) && typeof m.role === "string" && ["user","system","assistant"].includes(m.role) &&
        typeof m.content === "string" && Object.keys(m).every(k=>k==="role" || k==="content"))) return null;
  return {model:req.model, messages:req.input, stream:req.stream,
    stream_options:req.stream ? {include_usage:true} : undefined,
    temperature:body.temperature, top_p:body.top_p, max_tokens:req.max_output_tokens,
    chat_template_kwargs:{enable_thinking:body.enable_thinking === true}};
}

function record(v: unknown): v is Record<string,unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

// Chat sends its finish reason, usage and [DONE] separately. Keep the last
// token in a chunk that also carries the finish reason. Export no raw thoughts.
export class DirectAnswer {
  private finish = "";
  private usage?: {prompt_tokens:number;completion_tokens:number;total_tokens:number};
  private done = false;
  private observedReasoning = false;
  get reasoningStarted() { return this.observedReasoning; }
  constructor(private thinking:boolean) {}

  push(item:unknown, stream=true) {
    if (!record(item) || this.done || item.error || item.model !== nativeModel ||
        !Array.isArray(item.choices) || item.choices.length > 1) throw Error("Invalid chat response");
    const u = item.usage;
    if (u != null) {
      if (!record(u)) throw Error("Invalid usage");
      const {prompt_tokens:p,completion_tokens:c}=u;
      if (typeof p !== "number" || typeof c !== "number" || !Number.isSafeInteger(p) ||
          !Number.isSafeInteger(c) || p < 0 || c < 0) throw Error("Invalid counts");
      this.usage = {prompt_tokens:p,completion_tokens:c,total_tokens:p+c};
    }
    if (!item.choices.length && stream && u) return "";
    const choice:unknown = item.choices[0];
    if (this.finish || !record(choice)) throw Error("Unexpected choice");
    const {content,reasoning}=extractChatTextFields(stream ? choice.delta : choice.message);
    if (reasoning && !this.thinking) throw Error("Unexpected thinking");
    if (reasoning.trim()) this.observedReasoning = true;
    if (choice.finish_reason != null) {
      const reason=choice.finish_reason;
      if (reason !== "stop" && reason !== "length" && reason !== "content_filter") throw Error("Invalid finish");
      this.finish=reason;
    }
    return content;
  }

  end() {
    if (this.done || !this.finish) throw Error("Incomplete chat");
    this.done=true;
    return {finishReason:this.finish,status:this.finish,usage:this.usage};
  }
}
