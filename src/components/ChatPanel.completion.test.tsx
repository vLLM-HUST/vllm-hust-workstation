import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ChatPanel from "./ChatPanel";
import type { Message } from "@/types";

function render(message: Partial<Message>, loading = false, thinkingEnabled = true) {
  return renderToStaticMarkup(<ChatPanel messages={[{id:"synthetic",role:"assistant",content:"",
    timestamp:0,...message}]} loading={loading} accentColor="#6366f1" webSearch={false}
    searchEnabled={true} thinkingEnabled={thinkingEnabled} onSend={()=>{}} onStop={()=>{}} onClear={()=>{}}
    onToggleWebSearch={()=>{}} onToggleThinking={()=>{}} onOpenInference={()=>{}} onOpenMetrics={()=>{}}
    onAuditMessage={()=>{}} serviceStatus="online" model="test" hardware={{npu:"A100",cpu:"",memory:""}} />);
}

describe("final answer presentation",()=>{
  it("distinguishes the selected model from a confirmed or conflicting response", () => {
    const reply = { content: "ok", modelId: "requested" };
    expect(render(reply)).toContain("已选 requested");
    expect(render({ ...reply, actualModel: "actual" })).toContain("actual（与所选模型不符）");
    expect(render({ ...reply, actualModel: "requested" })).not.toContain("与所选模型不符");
  });
  it("offers formula checks for complete answers and gives feedback only when requested", () => {
    expect(render({ content: "历史回答" })).toContain("检查公式");
    expect(render({ content: "部分正文", completionStatus: "truncated" })).not.toContain("检查公式");

    const pending = { content: "完成正文", advisory: { status: "pending" as const } };
    expect(render(pending)).not.toContain("正在检查公式");
    const requested = render({ ...pending, advisoryRequested: true });
    expect(requested).toContain('disabled=""');
    expect(requested).toContain("正在检查公式");
  });

  it("keeps automatic formula-check failures out of the conversation", () => {
    const message = { content: "原始正文", completionStatus: "completed" as const,
      advisory: { status: "unavailable" as const, message: "内部错误详情" } };
    const html = render(message);
    expect(html).toContain("原始正文");
    expect(html).not.toContain("内部错误详情");
    expect(html).not.toContain("暂时无法检查公式");
    expect(render({ ...message, advisoryRequested: true })).toContain("暂时无法检查公式");
    expect(render({ content: "旧回答" })).not.toContain("旁路核验");
  });
  it("leaves ordinary replies free of formula-check notices", () => {
    const message: Partial<Message> = {
      content: "普通回答",
      advisory: { status: "ready", report: {
        version: 1, mode: "advisory", status: "unchecked",
        answer_sha256: "", question_sha256: "", checked_formulas: 0,
        scope: "SAGE 内部范围", limitations: ["旁路限制"], findings: [], sources: [],
      } },
    };
    const automatic = render(message);
    expect(automatic).not.toContain("没有可检查");
    expect(automatic).not.toContain("SAGE");
    expect(render({ ...message, advisoryRequested: true })).toContain("没有可检查的公式");
  });
  it("labels stored latency as first output, never total answer time",()=>{
    const html=render({content:"旧回答",latencyMs:1833});
    expect(html).toContain('首次输出 1833ms');
    expect(html).toContain('不是完整回答耗时');
  });
  it("uses semantic message surfaces and a named keyboard-accessible copy action",()=>{
    const html=render({content:"测试回答"});
    expect(html).toContain('workspace-message-assistant');
    expect(html).toContain('aria-label="复制回答 Markdown"');
    expect(html).toContain('workspace-copy');
    expect(render({role:"user",content:"测试问题"})).toContain('workspace-message-user');
  });
  it("renders historical assistant Markdown without re-asking and leaves user text literal",()=>{
    const html=render({timestamp:1,content:'## 旧回答\n\n| 场景 | GiB |\n| --- | --- |\n| 基准 | 4 |\n\n$2^{30}$'});
    expect(html).toContain('<table>'); expect(html).toContain('class="katex"'); expect(html).toContain('<h2>旧回答');
    const user=render({role:'user',content:'**原始输入** $x$'});
    expect(user).not.toContain('<strong>原始输入'); expect(user).not.toContain('class="katex"');
  });
  it("animates the waiting state and displays only the answer as it arrives", () => {
    const waiting = render({ reasoning: "这里是思考" }, true);
    expect(waiting).toContain("正在思考");
    expect(waiting).toContain("motion-safe:animate-bounce");
    expect(waiting).not.toContain("这里是思考");
    expect(render({}, true, false)).toContain("正在生成");

    for (const loading of [true, false]) {
      const html = render({ reasoning: "这里是思考", content: "这是最终答案" }, loading);
      expect(html).toContain("这是最终答案");
      expect(html).not.toContain("这里是思考");
      expect(html).not.toContain("正在思考");
    }
  });
  it.each(['truncated','empty','interrupted','failed','cancelled'] as const)("shows %s without claiming success",status=>{
    const html=render({reasoning:"只有思考",completionStatus:status,completionNotice:"生成未完整完成"});
    expect(html).toContain('data-completion-status="'+status+'"');
    expect(html).toContain('生成未完整完成');
    expect(html).not.toContain('生成完成');
  });
});
