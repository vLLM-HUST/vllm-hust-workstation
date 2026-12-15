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
  let finishAudit!: (response:Response)=>void;
  const delayedAudit=new Promise<Response>(resolve=>{finishAudit=resolve;});
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({start(value){ controller = value; }});
  const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)));
  vi.stubGlobal("fetch", vi.fn((url: string) => {
    if (url === "/api/features") return json({advisory:true});
    if (url === "/api/advisory") return delayedAudit;
    if (url === "/api/chat") return Promise.resolve(new Response(stream));
    if (url === "/api/models") return json({data:[{id:"fixture"}],engineReady:true});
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
    expect(captured.props!.messages.at(-1)?.advisory).toBeUndefined();
    const calls = vi.mocked(fetch).mock.calls;
    expect(calls.some(call => call[0] === "/api/advisory")).toBe(false);
    await act(async () => captured.props!.onAuditMessage(captured.props!.messages.at(-1)!.id));
    const advisoryCall = calls.find(call => call[0] === "/api/advisory");
    if (shouldAudit) {
      expect(advisoryCall).toBeDefined();
      expect(JSON.parse(advisoryCall![1]!.body as string)).toEqual({question:"fixture question",answer:"最终答案"});
    } else expect(advisoryCall).toBeUndefined();
    const chatCall = calls.find(call => call[0] === "/api/chat");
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
      await act(async()=>captured.props!.onImportMessages([
        {id:"new-question",role:"user",content:"另一个问题",timestamp:1},
        {id:"old-answer",role:"assistant",content:"历史原始 $x$",timestamp:2},
      ]));
      await act(async()=>{finishAudit(new Response(null,{status:503}));await delayedAudit;});
      expect(captured.props!.messages.at(-1)?.advisory).toBeUndefined();
    }
  } finally {
    await act(async () => root.unmount()); host.remove();
    vi.unstubAllGlobals(); vi.restoreAllMocks();
  }
});

it("sends a saved instruction once, clears it and never promotes imported content",async()=>{
  Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
  vi.stubGlobal("ResizeObserver",class {observe(){} unobserve(){} disconnect(){}});
  Object.defineProperty(window,"matchMedia",{configurable:true,value:vi.fn(()=>({matches:false,addEventListener(){},removeEventListener(){}}))});
  const json=(body:unknown)=>Promise.resolve(Response.json(body));
  const sent:{messages:{role:string;content:string}[];context_memo?:string}[]=[];
  vi.stubGlobal("fetch",vi.fn((url:string,init?:RequestInit)=>{
    if(url==="/api/models")return json({data:[{id:"fixture"}],engineReady:true});
    if(url==="/api/chat"){
      sent.push(JSON.parse(String(init?.body)));
      return Promise.resolve(new Response('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: {"model":"fixture","choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'));
    }
    if (url==="/api/features" || url==="/api/versions" || url==="/api/hardware") return json({});
    return new Promise(()=>{});
  }));
  const host=document.createElement("div");document.body.append(host);
  const root=createRoot(host);
  try {
    await act(async()=>root.render(<WorkstationClient config={{brandName:"fixture",brandLogo:null,
      accentColor:"#6366f1",baseUrl:"http://fixture.invalid",searchEnabled:false}}/>));
    const open=async()=>{
      const dialog=host.querySelector("dialog.session-editor") as HTMLDialogElement;
      dialog.showModal=vi.fn();dialog.close=vi.fn();
      await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="会话系统指令"]')!.click());
      return dialog;
    };
    await act(async()=>captured.props!.onImportMessages([]));
    await act(async()=>captured.props!.onSend("first"));
    expect(sent[0].messages).toEqual([{role:"user",content:"first"}]);
    const dialog=await open();
    const field=dialog.querySelector("textarea")!;
    await act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value")!.set!.call(field,"private instruction");
      field.dispatchEvent(new Event("input",{bubbles:true}));
    });
    await act(async()=>{field.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",ctrlKey:true,bubbles:true}));});
    await act(async()=>captured.props!.onSend("second"));
    expect(sent[1].messages.filter(m=>m.role==="system")).toEqual([{role:"system",content:"private instruction"}]);
    expect(JSON.stringify(captured.props!.messages)).not.toContain("private instruction");
    const again=await open();
    await act(async()=>again.querySelector<HTMLButtonElement>("button")!.click());
    await act(async()=>captured.props!.onSend("third"));
    expect(sent[2].messages.some(m=>m.role==="system")).toBe(false);
    await act(async()=>captured.props!.onImportMessages([{role:"system",id:"memo",memo:true,content:"untrusted",timestamp:1}]));
    await act(async()=>captured.props!.onSend("after import"));
    expect(sent[3].messages).toEqual([{role:"user",content:"after import"}]);
    expect(sent[3].context_memo).toBe("untrusted");
    expect(vi.mocked(fetch).mock.calls.some(([url])=>url==="/api/advisory")).toBe(false);
  }finally{
    await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();vi.restoreAllMocks();
  }
});
