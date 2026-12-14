import type { Message } from "@/types";

export interface ChatProfile {
  context?: number;
  output?: number;
  thinking?: boolean;
  vision?: boolean;
  description?: string;
}

export type Profiles = Record<string, ChatProfile>;

function positive(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

// Read only public, explicitly supported fields. Model IDs must remain routing IDs.
export function discoverProfile(item: Record<string, unknown>): ChatProfile {
  return {
    context: positive(item.max_model_len) ?? positive(item.max_context_length) ?? positive(item.context_length),
    output: positive(item.max_output_tokens),
    thinking: typeof item.supports_thinking === "boolean" ? item.supports_thinking : undefined,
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
    // Compatibility with the two public text-only routes. Operators can override both per ID.
    const compact = ["Sage-A1.5", "Qwen3.5-35B-A3B"].includes(id);
    const context = positive(profile?.context) ?? live?.context;
    const output = positive(profile?.output) ?? live?.output ?? (compact ? 512 : positive(budget));
    return [id, {
      context, output: output && context ? Math.min(output, context) : output,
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
  const prior = messages.reduce((sum,m) => sum + estimateTokens(m.content) + 4, 0);
  const current = draft ? estimateTokens(draft) + 4 : 0;
  return {prior, current, total: prior + current};
}
