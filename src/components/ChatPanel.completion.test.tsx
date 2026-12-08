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
  it("offers independent manual auditing for historical complete answers, never truncated ones",()=>{
    expect(render({content:"历史回答"})).toContain("核验此回答");
    const pending=render({content:"完成正文",advisory:{status:"pending"}});
    expect(pending).toContain('disabled=""'); expect(pending).toContain("重新核验");
    expect(render({content:"部分正文",completionStatus:"truncated"})).not.toContain("核验此回答");
  });
  it("separates advisory errors from original answer completion and copies",()=>{
    const html=render({content:"原始正文",completionStatus:"completed",advisory:{status:"unavailable",message:"旁路失败，不代表答案正确"}});
    expect(html).toContain("原始正文");expect(html).toContain("旁路失败");
    expect(html).not.toContain('data-completion-status="failed"');
    expect(render({content:"旧回答"})).toContain("尚无旁路核验记录");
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
