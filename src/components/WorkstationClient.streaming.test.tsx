import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { Message } from "@/types";
import WorkstationClient from "./WorkstationClient";

const captured = vi.hoisted(() => ({ props: null as null | {
  messages: Message[]; loading: boolean; onSend: (text: string) => Promise<void>;
  onImportMessages: (messages: Message[]) => void; onAuditMessage: (id: string) => void;
} }));
vi.mock("./ChatPanel", () => ({default: (props: NonNullable<typeof captured.props>) => {
  captured.props = props; return null;
}}));

it.each([["stop","completed",true], ["length","truncated",false], ["cancelled","cancelled",false]] as const)("publishes reasoning before EOF and keeps %s separate from advisory", async (finishReason,completionStatus,shouldAudit) => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  Object.defineProperty(window,"matchMedia",{configurable:true,value:vi.fn(() => ({matches:false,addEventListener(){},removeEventListener(){}}))});
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({start(value){ controller = value; }});
  const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)));
  vi.stubGlobal("fetch", vi.fn((url: string) => {
    if (url === "/api/chat") return Promise.resolve(new Response(stream));
    if (url === "/api/models") return json({data:[{id:"fixture"},{id:"alternate"}],engineReady:true,liveModelSwitchSupported:true});
    if (url === "/api/versions") return json({available:false});
    if (url === "/api/hardware") return json({});
    return new Promise(() => {});
  }));
  const host = document.createElement("div"); document.body.append(host);
  const root = createRoot(host);
  const encoder = new TextEncoder();
  try {
    await act(async () => root.render(<WorkstationClient config={{brandName:"fixture",brandLogo:null,
      accentColor:"#6366f1",baseUrl:"http://fixture.invalid",searchEnabled:false}} />));
    const menu = host.querySelector<HTMLElement>('[aria-label="选择对话模型"]');
    expect(menu).not.toBeNull();
    expect(host.querySelector('[aria-label="模型对比"]')).toBeNull();
    await act(async () => menu!.click());
    const alternate = Array.from(menu!.parentElement!.querySelectorAll("button"))
      .find(button => button.textContent?.includes("alternate"));
    expect(alternate).toBeDefined();
    await act(async () => alternate!.click());
    let sending!: Promise<void>;
    await act(async () => { sending = captured.props!.onSend("fixture question"); });
    await act(async () => controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"reasoning":"实时思考片段"}}]}\n\n')));
    expect(captured.props!.loading).toBe(true);
    expect(captured.props!.messages.at(-1)).toMatchObject({content:""});
    expect(captured.props!.messages.at(-1)).not.toHaveProperty("reasoning");
    expect(captured.props!.messages.at(-1)!.completionStatus).toBeUndefined();
    await act(async () => {
      controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"最终答案"}}]}\n\ndata: {"choices":[{"delta":{},"finish_reason":"'+finishReason+'"}]}\n\ndata: [DONE]\n\n'));
      controller.close(); await sending;
    });
    expect(host.querySelector('[aria-label="推理过程"]')).toBeNull();
    expect(host.querySelector('[aria-label="运行状态"]')?.hasAttribute('hidden')).toBe(true);
    expect(captured.props!.loading).toBe(false);
    expect(captured.props!.messages.at(-1)).toMatchObject({content:"最终答案",completionStatus});
    expect(captured.props!.messages.at(-1)).not.toHaveProperty("reasoning");
    // An indefinitely pending advisory cannot delay original completion.
    expect(captured.props!.messages.at(-1)?.advisory).toEqual(shouldAudit ? {status:"pending"} : undefined);
    const calls = vi.mocked(fetch).mock.calls;
    const advisoryCall = calls.find(call => call[0] === "/api/advisory");
    if (shouldAudit) {
      expect(advisoryCall).toBeDefined();
      expect(JSON.parse(advisoryCall![1]!.body as string)).toEqual({question:"fixture question",answer:"最终答案"});
    } else expect(advisoryCall).toBeUndefined();
    const chats = calls.filter(call => call[0] === "/api/chat");
    expect(chats).toHaveLength(1);
    const chatCall = chats[0];
    expect(JSON.parse(chatCall[1]!.body as string).model).toBe("alternate");
    expect(captured.props!.messages.at(-1)?.modelId).toBe("alternate");
    expect(JSON.stringify(chatCall)).not.toContain("实时思考片段");
    if (shouldAudit) {
      const chatCount = calls.filter(call => call[0] === "/api/chat").length;
      await act(async () => captured.props!.onImportMessages([
        {id:"old-question",role:"user",content:"原来的追问",timestamp:1},
        {id:"old-answer",role:"assistant",content:"历史原始 $x$",reasoning:"绝不发送的旧思考",timestamp:2},
      ]));
      await act(async () => captured.props!.onAuditMessage("old-answer"));
      const currentCalls = vi.mocked(fetch).mock.calls;
      expect(currentCalls.filter(call => call[0] === "/api/chat")).toHaveLength(chatCount);
      expect(JSON.parse(currentCalls.filter(call => call[0] === "/api/advisory").at(-1)![1]!.body as string))
        .toEqual({question:"原来的追问",answer:"历史原始 $x$"});
      expect(captured.props!.messages.at(-1)).toMatchObject({content:"历史原始 $x$",advisory:{status:"pending"}});
      expect(captured.props!.loading).toBe(false);
    }
  } finally {
    await act(async () => root.unmount()); host.remove();
    vi.unstubAllGlobals(); vi.restoreAllMocks();
  }
});
