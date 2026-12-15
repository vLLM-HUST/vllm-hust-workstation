import { validAttachments } from "./attachments";
import type { Message } from "@/types";

export const CHAT_SESSION_KEY = "vllm_hust_chat_session_v1";
const statuses = new Set(["completed", "truncated", "empty", "interrupted", "failed", "cancelled", "filtered"]);

export function encodeChatSession(messages: Message[], streaming = false): string {
  return JSON.stringify({ version: 1, streaming, messages });
}

export function decodeChatSession(text: string): { messages: Message[]; streaming: boolean } {
  const data = JSON.parse(text);
  if (data?.version !== 1 || !Array.isArray(data.messages) || data.messages.length > 10000) {
    throw new Error("不是受支持的工作台会话文件");
  }
  const seen = new Set<string>();
  const messages = data.messages.map((item: Message, index: number) => {
    if (!item || !(["user", "assistant"].includes(item.role) || (index === 0 && item.role === "system" && item.memo === true)) || typeof item.id !== "string" ||
      !item.id || seen.has(item.id) || typeof item.content !== "string" ||
      typeof item.timestamp !== "number" || !Number.isFinite(item.timestamp)) {
      throw new Error("会话消息格式无效，未导入或截断任何记录");
    }
    seen.add(item.id);
    const message: Message = { id: item.id, role: item.role, content: item.content, timestamp: item.timestamp };
    if (item.role === "system") message.memo = true;
    for (const key of ["reasoning", "completionNotice", "searchNotice"] as const) {
      if (item[key] !== undefined && typeof item[key] !== "string") throw new Error("会话文字字段无效");
      if (item[key] !== undefined) message[key] = item[key];
    }
    for (const key of ["tokensUsed", "latencyMs", "inputTokens", "durationMs", "tpotMs"] as const) {
      if (item[key] !== undefined && (typeof item[key] !== "number" || !Number.isFinite(item[key]) || item[key]! < 0)) {
        throw new Error("会话统计字段无效");
      }
      if (item[key] !== undefined) message[key] = item[key];
    }
    for(const key of ["modelId","actualModel","comparison"] as const) {
      if(typeof item[key] === "string" && item[key].length<=512) message[key]=item[key];
    }
    // Older workstation exports kept the selected route in requestedModel.
    const legacy=(item as Message & {requestedModel?:unknown}).requestedModel;
    if(!message.modelId && typeof legacy==="string" && legacy.length<=256) message.modelId=legacy;
    if(item.files!==undefined) {
      if(item.role!=="user" || !validAttachments(item.files)) throw new Error("附件格式无效。");
      message.files=item.files.map(({name,kind,data})=>({name,kind,data}));
    }
    if(typeof item.chosen==="boolean") message.chosen=item.chosen;
    if(typeof item.helpful==="boolean") message.helpful=item.helpful;
    if(typeof item.thinking==="boolean") message.thinking=item.thinking;
    if (item.completionStatus !== undefined) {
      if (!statuses.has(item.completionStatus)) throw new Error("会话完成状态无效");
      message.completionStatus = item.completionStatus;
    }
    return message;
  });
  if (data.streaming && messages.at(-1)?.role === "assistant") {
    const last=messages.at(-1)!;
    for(const item of messages) {
      if(last.comparison ? (last.comparison === item.comparison && !item.completionStatus) : item === last) {
        item.completionStatus="interrupted";
        item.completionNotice="上次生成因页面关闭或刷新而中断；已保留收到的内容，未自动重新请求。";
      }
    }
  }
  return { messages, streaming: false };
}
