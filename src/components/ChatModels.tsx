"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { Boxes, Check, ChevronDown, Cpu, Gauge } from "lucide-react";
import { modelChoiceLabel } from "@/lib/modelDisplay";
import { estimateTokens, inputSize, type Profiles, type ChatProfile } from "@/lib/chatProfile";
import type { Message } from "@/types";

export interface PickerProps {
  current: string;
  ids: string[];
  profiles: Profiles;
  onPick: (id: string) => void;
}

function useDismiss() {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function close(e: Event) {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false;
    }
    function esc(e: KeyboardEvent) {
      if (e.key === "Escape" && ref.current?.open) {
        ref.current.open = false;
        ref.current.querySelector("summary")?.focus();
      }
    }
    document.addEventListener("pointerdown", close);
    document.addEventListener("focusin", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("focusin", close);
      document.removeEventListener("keydown", esc);
    };
  }, []);
  return ref;
}

export function ModelList({current, ids, profiles, onPick}: PickerProps) {
  if (!ids.length) return <p className="desk-hint">暂无可用的对话模型，请查看运行状态。</p>;
  return <div className="desk-list">{ids.map(id => {
    const p = profiles[id] ?? {};
    return <button type="button" key={id} aria-pressed={current === id} onClick={() => onPick(id)}>
      <Cpu size={17}/>
      <span><b>{modelChoiceLabel(id, ids)}</b>
        {p.description && <small>{p.description}</small>}
        <small>{p.thinking === false ? "文本模式" : "可选深度思考"}{p.vision && " · 图片"} · 上下文 {p.context?.toLocaleString() ?? "未报告"} · 输出 {p.output?.toLocaleString() ?? "服务未报告，按站点预算请求"}</small>
      </span>
      {current === id && <Check size={17}/>}
    </button>;
  })}</div>;
}

export function ChatBar({picker, onHub, children}: {picker: PickerProps; onHub: () => void; children?: ReactNode}) {
  const ref = useDismiss();
  return <div className="desk-bar">
    <details className="desk-pop" ref={ref}>
      <summary aria-label="选择对话模型" title="切换后下一条消息生效，保留当前对话">
        <i className={picker.current ? "connected" : ""}/>
        <span>{picker.current ? modelChoiceLabel(picker.current,picker.ids) : "选择对话模型"}</span><ChevronDown size={15}/>
      </summary>
      <div className="desk-fly">
        <p className="desk-hint">在线模型 · 切换后从下一条消息生效</p>
        <ModelList {...picker} onPick={id=>{ picker.onPick(id); if(ref.current) ref.current.open=false; }}/>
        <button className="desk-btn" onClick={()=>{ if(ref.current) ref.current.open=false; onHub(); }}><Boxes size={15}/>查看模型库</button>
      </div>
    </details>
    {children}
  </div>;
}

export function Budget({messages,draft,profile,children,instruction}:{
  instruction?:string;
  messages:Message[]; draft:string; profile:ChatProfile; children?:ReactNode;
}) {
  const ref = useDismiss();
  const {prior,current} = inputSize(messages,draft);
  const extra = instruction ? estimateTokens(instruction)+4 : 0;
  const total = prior+current+extra;
  const {context,output} = profile;
  const pct = context ? total/context*100 : 0;
  return <details ref={ref} className="desk-pop desk-budget" data-warn={pct >= 80}>
    <summary aria-label="上下文用量与输出限制" title="查看上下文与输出限制"><Gauge size={14}/>
      <span>上下文 {context ? "约 "+Math.ceil(pct)+"%" : "约 "+total.toLocaleString()+" tokens"}</span>
    </summary>
    <div className="desk-fly">
      <b>上下文用量估计</b>
      {context && <progress value={total} max={context}/>}
      <p>历史约 {prior.toLocaleString()} · 本次输入约 {current.toLocaleString()} tokens</p>
      {extra>0 && <p>会话指令约 {extra.toLocaleString()} tokens</p>}
      <p>上下文容量 {context?.toLocaleString() ?? "服务未报告"}{context && " · 余量约 "+Math.max(context-total,0).toLocaleString()}</p>
      <p>单次输出上限 {output ? output.toLocaleString()+" tokens" : "服务未报告，按站点预算请求"}</p>
      <small>按文本粗估，未计入模板、图片、站点默认提示和检索结果。输入、思考与正文共用总窗口，实际可生成长度以服务分词后的余量为准。</small>
      {pct>=80 && <p className="text-amber-300">接近容量上限，可新建对话或切换长上下文模型。</p>}
      {children}
    </div>
  </details>;
}

export function ComparePicker({picker,other,setOther,busy}:{
  picker:PickerProps; other:string; setOther:(value:string)=>void; busy:boolean;
}) {
  const ref=useDismiss();
  if(picker.ids.length<2) return null;
  return <details ref={ref} className="desk-pop desk-right">
    <summary aria-label="模型对比" data-on={!!other}>
      {other ? "对比 · "+modelChoiceLabel(other,picker.ids) : "模型对比"}<ChevronDown size={14}/>
    </summary>
    <div className="desk-fly">
      <p className="desk-hint">另一款模型 · 使用相同的对话记录并行回答</p>
      <div className="desk-list">
        {picker.ids.filter(id=>id!==picker.current).map(id=><button key={id}
          disabled={busy} aria-pressed={other===id} onClick={()=>{ setOther(id); if(ref.current)ref.current.open=false; }}>
          {modelChoiceLabel(id,picker.ids)}
        </button>)}
      </div>
      <button className="desk-btn" disabled={busy} onClick={()=>{setOther("");if(ref.current)ref.current.open=false;}}>单模型对话</button>
    </div>
  </details>;
}
