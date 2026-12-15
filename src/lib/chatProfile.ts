import { plainText } from "./attachments";
import type { Message } from "@/types";

export interface ChatProfile {
  context?: number;
  output?: number;
  thinking?: boolean;
  vision?: boolean;
  system?: boolean;
  description?: string;
}

export type Profiles = Record<string, ChatProfile>;

function positive(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

function smallest(...values: unknown[]) {
  const limits = values.map(positive).filter((n): n is number => n !== undefined);
  return limits.length ? Math.min(...limits) : undefined;
}

// Read only public, explicitly supported fields. Model IDs must remain routing IDs.
export function discoverProfile(item: Record<string, unknown>): ChatProfile {
  return {
    context: smallest(item.context_tokens, item.max_model_len, item.max_context_length, item.context_length),
    output: positive(item.max_output_tokens),
    thinking: typeof item.supports_thinking === "boolean" ? item.supports_thinking : undefined,
    system: typeof item.supports_system === "boolean" ? item.supports_system : undefined,
    vision: typeof item.supports_vision === "boolean" ? item.supports_vision : undefined,
  };
}

export function profilesFor(ids: string[], upstream: Profiles = {}, config = "", budget?: number): Profiles {
  let custom: Profiles = {};
  if (config) {
    try { custom = JSON.parse(config) ?? {}; }
    catch { console.warn("Invalid WORKSTATION_CHAT_PROFILES JSON"); }
  }
  return Object.fromEntries(ids.map(id => {
    const profile = Object.hasOwn(custom, id) ? custom[id] : undefined;
    const live = Object.hasOwn(upstream, id) ? upstream[id] : undefined;
    // Match the shared workstation's text routes. Leave arbitrary standalone gateways alone.
    const compact = ["Sage-A1.5", "Qwen3.5-35B-A3B", "GLM-4-9B-Chat", "Yi-1.5-9B-Chat"].includes(id)
      || (ids.includes("qwen4-35b-a3b") && id!=="qwen4-35b-a3b");
    const context = smallest(profile?.context, live?.context);
    // No declaration means unknown. Leave the request field absent so the
    // API applies its deployment default and the final tokenizer checks space.
    const declared = smallest(profile?.output, live?.output);
    const output = declared ? smallest(declared, budget, context) : undefined;
    return [id, {
      context, output,
      system: live?.system === false || profile?.system === false ? false : undefined,
      thinking: typeof profile?.thinking === "boolean" ? profile.thinking : live?.thinking ?? !compact,
      vision: typeof profile?.vision === "boolean" ? profile.vision : live?.vision === true,
      description: typeof profile?.description === "string" ? profile.description.slice(0,100) : undefined,
    }];
  }));
}

export function estimateTokens(text: string) {
  // A hint only. Templates, tokenizers and search snippets differ by deployment.
  let ascii = 0, other = 0;
  for (const c of text) {
    if (c.charCodeAt(0) < 128) ascii++;
    else other++;
  }
  return Math.ceil(ascii / 3.5 + other * 1.1);
}

export function inputSize(messages: Message[], draft: string) {
  const prior = messages.reduce((sum,m) => sum + estimateTokens(plainText(m)) + 4, 0);
  const current = draft ? estimateTokens(draft) + 4 : 0;
  return {prior, current, total: prior + current};
}
