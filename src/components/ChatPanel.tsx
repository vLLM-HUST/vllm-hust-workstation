"use client";
import { answerRows, pendingChoice, selectedPath } from "@/lib/comparison";
import ReplyStats from "./ReplyStats";
import { includesImages, plainText, supported, type Attachment } from "@/lib/attachments";
import { readAttachment } from "@/lib/readAttachment";
import { Paperclip, X, GitBranch, ThumbsUp, Pencil, Repeat2, RotateCw, FileDown } from "lucide-react";
import { Budget, type PickerProps } from "./ChatModels";
import type { ChatProfile } from "@/lib/chatProfile";
import HardwareDetails from "./HardwareDetails";
import { Signal } from "./WorkspaceArt";
import { modelDisplayName } from "@/lib/modelDisplay";

import { useRef, useCallback, useState } from "react";
import {
  ArrowUp, ArrowUpRight, BarChart3, Code2, FlaskConical, RefreshCw, Sparkles,
  Bot,
  User,
  Square,
  RotateCcw,
  Copy,
  CheckCheck,
  Globe,
  Lightbulb,
  Gauge,
  MoreHorizontal,
  ArrowDown,
  Download,
  Upload,
} from "lucide-react";
import type { Message, ServiceProbeStatus } from "@/types";
import clsx from "clsx";
import AnswerMarkdown from "./AnswerMarkdown";
import AnswerAdvisory from "./AnswerAdvisory";
import { decodeChatSession, encodeChatSession } from "@/lib/chatSession";
import { useChatFollow } from "./useChatFollow";

interface ChatPanelProps {
  other?: string;
  onChoose?: (m:Message)=>void;
  onRate?: (id:string)=>void;
  draft?: string;
  onDraft?: (s:string)=>void;
  picker?: PickerProps;
  onRevise?: (id:string,text?:string,model?:string)=>void;
  instruction?: string;
  profile?: ChatProfile;
  sessionNotice?: string;
  onImportMessages?: (messages: Message[]) => void;
  onAuditMessage?: (id: string) => void;
  messages: Message[];
  loading: boolean;
  accentColor: string;
  webSearch: boolean;
  searchEnabled: boolean;
  thinkingEnabled: boolean;
  onSend: (text: string,files?:Attachment[]) => void;
  onCompact?: ()=>void;
  onBranch?: (m:Message)=>void;
  onStop: () => void;
  onClear: () => void;
  onToggleWebSearch: () => void;
  onToggleThinking: () => void;
  onOpenInference: () => void;
  onOpenMetrics: () => void;
  serviceStatus: ServiceProbeStatus;
  model: string;
  hardware: { npu: string; cpu: string; memory: string };
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <button
      onClick={copy}
      aria-label={copied ? "已复制回答" : "复制回答 Markdown"}
      className="workspace-copy transition-opacity ml-2"
    >
      {copied ? <CheckCheck size={13} /> : <Copy size={13} />}
    </button>
  );
}

function MessageBubble({ msg, accentColor, streaming, thinkingEnabled, onAuditMessage, controls, busy }: {
  controls:Pick<ChatPanelProps,"picker"|"onRevise"|"onRate"|"onBranch">;
  busy:boolean;
  msg: Message; accentColor: string; streaming: boolean; thinkingEnabled: boolean;
  onAuditMessage?: (id: string) => void;
}) {
  const [editing,setEditing]=useState(false);
  const [revision,setRevision]=useState(msg.content);
  const {picker,onRevise}=controls;
  const isUser = msg.role === "user";
  const waitingForAnswer = streaming && !msg.content.trim() && !msg.completionStatus;
  return (
    <div
      className={clsx(
        "flex gap-3 animate-slide-up",
        isUser ? "flex-row-reverse" : "flex-row"
      )}
    >
      <div
        className={clsx(
          "w-8 h-8 rounded-lg flex-shrink-0 flex items-center justify-center mt-0.5",
          isUser ? "bg-white/10" : "rounded-lg"
        )}
        style={!isUser ? { background: `${accentColor}30` } : undefined}
      >
        {isUser ? (
          <User size={16} className="text-white/70" />
        ) : (
          <Bot size={16} style={{ color: accentColor }} />
        )}
      </div>

      <div
        className={clsx(
          "workspace-message group min-w-0 max-w-[90%] sm:max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed",
          isUser
            ? "workspace-message-user rounded-tr-sm"
            : "workspace-message-assistant rounded-tl-sm"
        )}
      >
        {!isUser && (msg.actualModel || msg.modelId) && <strong className="desk-by"
          title={msg.actualModel ? "接口返回模型 " + msg.actualModel + (msg.modelId ? " · 发送时选择 " + msg.modelId : "") : "发送时选择的模型，接口尚未确认"}>
          {msg.actualModel ? modelDisplayName(msg.actualModel) : "已选 " + modelDisplayName(msg.modelId ?? "")}
          {msg.actualModel && msg.modelId && msg.actualModel !== msg.modelId && "（与所选模型不符）"}
        </strong>}
        {waitingForAnswer && (
          <div role="status" className="app-text-secondary flex min-h-6 items-center gap-2 text-sm">
            <span>{(msg.thinking ?? thinkingEnabled) ? "正在思考" : "正在生成"}</span>
            <span aria-hidden="true" className="inline-flex gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-current opacity-60 motion-safe:animate-bounce" />
              <span className="h-1.5 w-1.5 rounded-full bg-current opacity-60 motion-safe:animate-bounce [animation-delay:150ms]" />
              <span className="h-1.5 w-1.5 rounded-full bg-current opacity-60 motion-safe:animate-bounce [animation-delay:300ms]" />
            </span>
          </div>
        )}
        {isUser && msg.files?.map((file,i)=><details key={i} className="desk-file">
          <summary>{file.name}</summary>
          {file.kind==="text"?<pre>{file.data}</pre>:
            // eslint-disable-next-line @next/next/no-img-element
            <img src={file.data} alt={file.name} className="max-h-48"/>}
        </details>)}
        {isUser && editing ? <form className="desk-edit" onSubmit={e=>{
            e.preventDefault();if(revision.trim()&&!busy) {onRevise?.(msg.id,revision.trim());setEditing(false);}
          }}>
            <textarea aria-label="编辑问题" value={revision} onChange={e=>setRevision(e.target.value)}/>
            <div className="desk-row">
              <button className="desk-btn" type="button" onClick={()=>setEditing(false)}>取消</button>
              <button className="desk-btn" disabled={busy||!revision.trim()||!picker?.current}>在新对话中发送</button>
            </div>
          </form> : isUser ? <div className="whitespace-pre-wrap break-words">{msg.content}</div>
          : msg.content && <AnswerMarkdown messageId={msg.id} content={msg.content} streaming={streaming} />}
        {!isUser && msg.searchNotice && <p role="status" className="text-sm text-amber-600 dark:text-amber-300">{msg.searchNotice}</p>}
        {!isUser && msg.completionNotice && (
          <p role="status" className="mt-2 text-amber-300" data-completion-status={msg.completionStatus}>
            {msg.completionNotice}
          </p>
        )}
        {!isUser && !streaming && msg.content.trim() && <AnswerAdvisory advisory={msg.advisory} requested={msg.advisoryRequested} />}
        {!isUser && !streaming && msg.content.trim() && onAuditMessage
          && (!msg.completionStatus || msg.completionStatus === "completed") && <button
            data-math={/\$[^$]+\$|\\[([]|[=∑∫√]/.test(msg.content) || msg.advisoryRequested === true}
            className="desk-check mt-2 text-xs opacity-70 hover:opacity-100 disabled:opacity-40"
            disabled={msg.advisoryRequested && msg.advisory?.status === "pending"}
            onClick={() => onAuditMessage(msg.id)}
          >{msg.advisoryRequested && msg.advisory?.status !== "pending" ? "重新检查公式" : "检查公式"}</button>}

        <div
          className={clsx(
            "flex items-center gap-2 mt-1.5 text-[11px] text-white/25",
            isUser ? "justify-end" : "justify-start"
          )}
        >
          <span>
            {new Date(msg.timestamp).toLocaleTimeString("zh-CN", {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
          {msg.tokensUsed !== undefined && <span>{msg.tokensUsed} tokens（含思考，上游统计）</span>}
          {msg.latencyMs && <span title="从发送请求到首个思考或正文增量，不是完整回答耗时">首次输出 {msg.latencyMs}ms</span>}

        </div>
        <div className="desk-actions">
          {isUser && !editing && onRevise && <button disabled={busy} onClick={()=>setEditing(true)} aria-label="编辑问题" title="编辑问题"><Pencil size={14}/></button>}
          {!isUser && !streaming && <>
            {!!msg.content && <CopyButton text={msg.content}/>}
            {onRevise && <button title="使用原模型重新生成，保留原对话" aria-label="重新生成"
              disabled={busy || !picker?.current || (!!msg.modelId && !picker.ids.includes(msg.modelId))}
              onClick={()=>onRevise(msg.id,undefined,msg.modelId ?? picker?.current)}><RotateCw size={14}/></button>}
            {onRevise && picker && picker.ids.length>1 && <label className="desk-swap" title="用其他模型回答，保留原对话">
              <Repeat2 size={15}/>换模型
              <select value="" disabled={busy} aria-label="换模型回答" onChange={e=>onRevise(msg.id,undefined,e.target.value)}>
                <option value="" disabled>换模型回答</option>
                {picker.ids.filter(id=>id!==msg.modelId).map(id=><option value={id} key={id}>{modelDisplayName(id)}</option>)}
              </select>
            </label>}
            {msg.content && controls.onBranch && <button disabled={busy} aria-label="从这里创建分支" title="从这里创建分支" onClick={()=>controls.onBranch?.(msg)}><GitBranch size={15}/></button>}
            {msg.content && controls.onRate && <button aria-pressed={!!msg.helpful} aria-label="有帮助" title="有帮助 · 本机标记"
              onClick={()=>controls.onRate?.(msg.id)}><ThumbsUp size={14}/></button>}
            {!!msg.content && <button title="导出 Markdown" aria-label="导出 Markdown" onClick={()=>{
              const link=document.createElement("a");
              link.href=URL.createObjectURL(new Blob([msg.content],{type:"text/markdown"}));
              link.download="answer-"+msg.timestamp+".md"; link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
            }}><FileDown size={15}/></button>}
          </>}
        </div>
        {!isUser && !streaming && msg.durationMs!=null && <ReplyStats msg={msg}/>}
      </div>
    </div>
  );
}

const examples = [
  [
    ["性能分析", "如何判断首字延迟的瓶颈在排队还是预填充？"],
    ["代码助手", "用 Python 编写一个并发请求脚本，统计吞吐和 P95 延迟。"],
    ["实验设计", "如何设计多轮对话实验，验证 KV 缓存的复用收益？"],
  ], [
    ["性能分析", "为什么批量增大后吞吐上升，单个请求却变慢了？"],
    ["代码助手", "写一个流式对话客户端，分别记录首字和端到端耗时。"],
    ["实验设计", "设计一次投机解码消融实验，需要采集哪些指标？"],
  ], [
    ["性能分析", "如何估算长上下文推理需要多少显存？"],
    ["代码助手", "把 JSONL 请求日志按并发数分组，计算平均吞吐和延迟。"],
    ["实验设计", "用相同的题集对比两套推理引擎，如何控制变量？"],
  ],
];
const exampleIcons = [BarChart3, Code2, FlaskConical];

export default function ChatPanel({
  picker, onRevise, draft, onDraft, other, onChoose, onRate, onBranch, onCompact,
  profile = {}, instruction,
  sessionNotice,
  onImportMessages,
  onAuditMessage,
  messages,
  loading,
  accentColor,
  webSearch,
  searchEnabled,
  thinkingEnabled,
  onSend,
  onStop,
  onClear,
  onToggleWebSearch,
  onToggleThinking,
  onOpenMetrics,
  serviceStatus,
  model,
  hardware,
}: ChatPanelProps) {
  const online = serviceStatus === "online";
  const checking = serviceStatus === "checking";
  const empty = messages.length === 0;
  const waiting = !loading && pendingChoice(messages);
  const lastModel=messages.at(-1)?.modelId;
  const mixed = !!other && picker?.profiles[other]?.thinking===false;
  const rows = answerRows(messages);
  const [exampleIndex, setExampleIndex] = useState(0);
  const [localInput, setLocalInput] = useState("");
  const input = draft ?? localInput;
  const setInput = onDraft ?? setLocalInput;
  const fillExample = (prompt: string) => {
    const field = textareaRef.current;
    if (!field) return;
    const next = input.trim() ? input + "\n" + prompt : prompt;
    setInput(next);
    requestAnimationFrame(() => {
      field.focus();
      field.style.height = "auto";
      field.style.height = Math.min(field.scrollHeight,180) + "px";
      field.setSelectionRange(next.length,next.length);
    });
  };
  const [files,setFiles]=useState<Attachment[]>([]);
  const [reading,setReading]=useState(false);
  const [fileError,setFileError]=useState("");
  const fileInput=useRef<HTMLInputElement>(null);
  const vision=profile.vision && (!other || !!picker?.profiles[other]?.vision);
  const blockedInstruction = Boolean(instruction && (profile.system === false || (other && picker?.profiles[other]?.system === false)));
  const incompatible = includesImages([...selectedPath(messages),{files}]) && !vision;
  const [importError, setImportError] = useState("");
  const importRef = useRef<HTMLInputElement>(null);
  const follow = useChatFollow(messages, messages.length === 0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const handleSend = useCallback(() => {
    const text = input.trim() ? input : (files.length ? "请分析所附文件。" : "");
    if (!text || blockedInstruction || incompatible || reading || waiting || loading || !model.trim() || !online) return;
    setInput("");
    if (textareaRef.current) textareaRef.current.style.height = "auto";
    onSend(text,files.length?files:undefined);
    setFiles([]); setFileError("");
  }, [input, blockedInstruction, incompatible, reading, files, waiting, loading, onSend, model, online, setInput]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleInput = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    e.target.style.height = "auto";
    e.target.style.height = `${Math.min(e.target.scrollHeight, 180)}px`;
  };

  return (
    <div className={clsx("ws-chat",empty && "is-empty")}>
      {empty && <div className="ws-hero workspace-welcome">
        <Signal/>
        <div className="ws-hero-copy">
          <div><Sparkles size={18}/>智能对话</div>
          <h1>今天想<span>探索什么？</span></h1>
        </div>
      </div>}
      <div ref={follow.viewport} role="region" aria-label="对话记录" hidden={empty}
        className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-6 sm:py-6" onScroll={follow.onScroll}>
        <div ref={follow.content} className="mx-auto max-w-4xl space-y-5">
          {rows.map((row,index)=>{
            if (row[0].memo) return <details key={row[0].id} className="app-surface-muted rounded-xl p-3 text-sm">
              <summary className="cursor-pointer">前文摘要</summary>
              <p className="mt-2 whitespace-pre-wrap">{row[0].content}</p>
            </details>;
            const latest=index===rows.length-1;
            const paired=row.length>1;
            return <div key={row[0].id} className={paired?"desk-pair":""}>
              {row.map(msg=><div key={msg.id} className={paired?"desk-column":""} data-chosen={msg.chosen}>
                <MessageBubble msg={msg} controls={{picker,onRevise,onRate,onBranch}} busy={loading} accentColor={accentColor}
                  onAuditMessage={onAuditMessage} thinkingEnabled={thinkingEnabled}
                  streaming={loading && msg.role==="assistant" && latest && !msg.completionStatus}/>
                {paired && (latest || msg.chosen) && <button className="desk-btn" aria-pressed={!!msg.chosen}
                  disabled={!latest||loading||!msg.content.trim()||!["completed","truncated"].includes(msg.completionStatus||"")}
                  onClick={()=>onChoose?.(msg)}>{msg.chosen?"已采用":"采用此回答继续"}</button>}
              </div>)}
            </div>;
          })}
        </div>
      </div>

      {/* Input */}
      <div className="ws-input-zone">
        {follow.away && <div className="mx-auto mb-2 flex max-w-4xl justify-center">
          <button type="button" onClick={follow.latest} className="app-control inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs shadow-sm"><ArrowDown size={13} />{follow.unread ? "有新内容 · 回到最新" : "回到最新"}</button>
          <span role="status" className="sr-only">{follow.unread ? "有新回答内容，可点击回到最新" : ""}</span>
        </div>}
        {waiting ? <p role="status" className="desk-hint">选择一份回答后继续对话，另一份仍会保留。</p>
          : !other && !loading && lastModel && model && lastModel!==model ?
            <p className="desk-hint" role="status">下一条由 {modelDisplayName(model)} 回答，沿用当前对话。</p>
          : other && <p className="desk-hint">同题对比 · 仅发送相同的对话内容，暂停联网搜索。两路按各自服务限制生成。</p>}
        {blockedInstruction && <p role="alert" className="desk-hint">所选模型不支持系统指令，请清除指令或切换模型。草稿和附件已保留。</p>}
        {(fileError || incompatible) && <p role="alert" className="desk-hint">{incompatible?"当前会话有图片，请切换到支持图片的模型或新建对话。":fileError}</p>}
        <div className="workspace-composer">
          {!!files.length && <div className="desk-files">{files.map((file,i)=><button key={i}
            title={"移除 "+file.name} onClick={()=>setFiles(files.filter((_,n)=>i!==n))}>
            <Paperclip size={13}/>{file.name} · {file.kind==="text"?file.data.length+" 字符":"图片"}<X size={13}/></button>)}</div>}
          <textarea
            ref={textareaRef}
            value={input}
            onChange={handleInput}
            onKeyDown={handleKeyDown}
            placeholder="输入问题、粘贴代码或实验数据…"
            rows={1}
            aria-label="输入消息"
            className="min-w-0 basis-full flex-1 bg-transparent text-white/90 text-sm placeholder-white/25 resize-none focus:outline-none leading-relaxed sm:basis-auto"
            style={{ minHeight: "24px", maxHeight: "180px" }}
          />
          <div className="ws-actions">
            <button className="desk-btn desk-attach" disabled={reading||loading} aria-label="添加附件" title="添加文本、代码、PDF 或图片" onClick={()=>fileInput.current?.click()}>
              <Paperclip size={17}/>{reading?"读取中":""}
            </button>
            <input ref={fileInput} type="file" hidden multiple accept={supported} aria-label="选择附件" onChange={async e=>{
              const pending=Array.from(e.target.files??[]);
              e.target.value="";
              if(!pending.length)return;
              setReading(true);setFileError("");
              try {
                if(files.length+pending.length>5)throw new Error("单条消息最多 5 个附件。");
                const next=[...files];
                for(const file of pending)next.push(await readAttachment(file));
                if(next.reduce((n,f)=>n+f.data.length,0)>4000000)throw new Error("请分批上传，当前附件超出单条容量。");
                setFiles(next);
              } catch(e){setFileError(e instanceof Error?e.message:"读取文件失败");}
              finally {setReading(false);}
            }}/>
            {mixed || profile.thinking === false ? <span className="desk-limit" title="此服务未启用深度思考">文本模式{!other && profile.output && <> · <span className="desk-units">最多 </span>{profile.output} tokens</>}</span> :
            <button type="button" className="ws-mode" onClick={onToggleThinking}
              title={thinkingEnabled ? "深度思考：已开启" : "深度思考：已关闭"} aria-pressed={thinkingEnabled}>
              <Lightbulb size={16} />深度思考
            </button>}
            {searchEnabled && !!files.length && webSearch && <span className="desk-limit">附件提问暂停联网</span>}
            {searchEnabled && !files.length && <button type="button" className="ws-mode" onClick={onToggleWebSearch}
              title={webSearch ? "联网搜索：已开启" : "联网搜索：已关闭"} aria-pressed={webSearch}>
              <Globe size={16} />联网搜索
            </button>}
            <details className="workspace-tools relative" onKeyDown={event => {
              if (event.key === "Escape") { event.currentTarget.open = false; event.currentTarget.querySelector("summary")?.focus(); }
            }}>
              <summary className="app-text-muted flex h-8 w-8 cursor-pointer list-none items-center justify-center rounded-lg" aria-label="会话操作" title="会话操作"><MoreHorizontal size={16} /></summary>
              <div className="workspace-tools-popover app-surface app-border absolute bottom-full right-0 z-20 mb-2 w-52 rounded-xl border p-1.5 shadow-xl">
            {messages.length > 0 && (
              <button type="button" title="导出对话（本机 JSON）" aria-label="导出对话（本机 JSON）" className="app-text-muted"
                onClick={() => {
                  const url = URL.createObjectURL(new Blob([encodeChatSession(messages, loading)], { type: "application/json" }));
                  const link = document.createElement("a"); link.href = url;
                  link.download = `workstation-session-${new Date().toISOString().replace(/[:.]/g,"-")}.json`;
                  link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
                }}><Download size={16} />导出会话 JSON</button>
            )}
            {onImportMessages && <>
              <button type="button" title="导入旧会话（只在本机渲染，不请求模型）" aria-label="导入旧会话" disabled={loading}
                className="app-text-muted" onClick={() => importRef.current?.click()}><Upload size={16} />导入旧会话</button>
              <input ref={importRef} type="file" accept=".json,application/json" hidden onChange={async event => {
                const file = event.target.files?.[0]; event.target.value = "";
                if (!file) return;
                try {
                  if (file.size > 32 * 1024 * 1024) throw new Error("会话超过32 MiB，未导入或截断；请保留原文件");
                  const restored = decodeChatSession(await file.text());
                  const batchId = crypto.randomUUID();
                  onImportMessages(restored.messages.map((message, i) => ({...message, id:`import-${batchId}-${i}`})));
                  setImportError("");
                } catch (error) { setImportError((error as Error).message); }
              }} />
            </>}
            {messages.length > 0 && (
              <button
                disabled={loading} onClick={onClear}
                className="text-white/25 hover:text-white/60 transition-colors"
                title="清空对话"
              >
                <RotateCcw size={16} />清空对话
              </button>
            )}
              </div>
            </details>
            <Budget instruction={instruction} draft={plainText({content:input,files})} messages={selectedPath(messages)} profile={profile}>
              {onCompact && messages.length>0 && <button className="desk-btn" disabled={loading||waiting}
                onClick={e=>{e.currentTarget.closest("details")?.removeAttribute("open");onCompact();}}>压缩上下文</button>}
            </Budget>
            <button
              onClick={loading ? onStop : handleSend}
              aria-label={loading ? "停止生成" : "发送消息"}
              disabled={!loading && (waiting || reading || blockedInstruction || incompatible || (!files.length && !input.trim()) || serviceStatus !== "online" || !model.trim())}
              className="ws-send"
              title={loading ? "停止生成" : online ? "发送消息" : "连接推理服务后即可发送"}
            >
              {loading ? <Square size={16} /> : <ArrowUp size={21} strokeWidth={2.5}/>}
            </button>
          </div>
        </div>
        {(sessionNotice || importError) && <p role="status" className="app-text-muted mt-2 text-xs">{importError || sessionNotice}</p>}
        {(empty || !online) && <div className="ws-availability">
          <span>{online ? `推理工作区已就绪 · ${modelDisplayName(model)}` : checking ? "正在连接推理服务" : "推理服务暂时离线，可先编辑问题。"}</span>
          <button type="button" onClick={onOpenMetrics}><Gauge size={14}/>查看运行状态</button>
          {empty && (hardware.npu || hardware.cpu || hardware.memory) && <HardwareDetails>
            <div className="ws-hardware">{[hardware.npu,hardware.cpu,hardware.memory].filter(Boolean).join(" · ")}</div>
          </HardwareDetails>}
        </div>}
      </div>
      {empty && <section className="ws-examples" aria-label="示例问题">
        <div className="ws-examples-heading">
          <h2>试试这些问题</h2>
          <button type="button" onClick={()=>setExampleIndex(i=>(i+1)%examples.length)}><RefreshCw size={14}/>换一组</button>
        </div>
        <div className="ws-example-grid">
          {examples[exampleIndex].map(([topic,prompt],i)=>{
            const Icon=exampleIcons[i];
            return <button key={topic} type="button" onClick={()=>fillExample(prompt)} title="填入输入框">
              <span><i><Icon size={18}/></i>{topic}<ArrowUpRight size={16}/></span>
              <span>{prompt}</span>
            </button>;
          })}
        </div>
      </section>}
    </div>
  );
}
