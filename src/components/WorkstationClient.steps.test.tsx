import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { createSteps, shouldSearch } from "./WorkstationClient";
import InferenceSidebar from "./InferenceSidebar";

it("renders user stop independently from generation failure or success", () => {
  const steps = createSteps({ webSearch: false, stage: "cancelled", detail: "已停止当前生成" });
  expect(steps.find(step => step.id === "generate")).toMatchObject({
    state: "cancelled", label: "已停止生成", icon: "⏹️",
  });
  const html = renderToStaticMarkup(<InferenceSidebar open onToggle={() => {}}
    processSteps={steps} searchQuery="" searchResults={[]} />);
  expect(html).toContain("已停止生成");
  expect(html).not.toContain("生成失败");
  expect(html).not.toContain("生成完成");
});

it("requires both selection and a reference for citation labels",()=>{
  const rows=[1,2,3].map(n=>({title:"source "+n,url:"https://example.org/"+n,snippet:"text"}));
  const html=renderToStaticMarkup(<InferenceSidebar open onToggle={()=>{}} processSteps={[]}
    searchQuery="test" searchResults={rows} selected={[1]} answer="answer [1] [2]" />);
  expect(html.match(/正文标注引用/g)).toHaveLength(1);
  expect(html.match(/候选，未提供给模型/g)).toHaveLength(2);
});

it("keeps attachments and comparisons out of retrieval",()=>{
  expect(shouldSearch(true,false)).toBe(true);
  expect(shouldSearch(false,false)).toBe(false);
  expect(shouldSearch(true,true)).toBe(false);
  expect(shouldSearch(true,false,1)).toBe(false);
});
