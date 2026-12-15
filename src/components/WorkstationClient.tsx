"use client";
import { usePathname } from "next/navigation";
import HardwareDetails from "./HardwareDetails";

import { History, SquarePen } from "lucide-react";
import { ChatHistory, Recent } from "./ChatHistory";
import { makeConversation, titleOf, type Conversation } from "@/lib/conversations";
import { useChatSession } from "./useChatSession";

import { useCallback, useEffect, useRef, useState } from "react";
import { requestAnswerAdvisory } from "@/lib/answerAdvisory";
import Header from "@/components/Header";
import { CompactChat } from "./CompactChat";
import { asInput, includesImages, type Attachment } from "@/lib/attachments";
import { selectedPath, selectAnswer, pendingChoice, branchAt, perTokenMs } from "@/lib/comparison";
import { SessionInstruction } from "./SessionInstruction";
import { ChatBar, ComparePicker } from "./ChatModels";
import type { Profiles } from "@/lib/chatProfile";
import WorkspaceRail from "./WorkspaceRail";
import ChatPanel from "@/components/ChatPanel";
import MetricsDashboard from "@/components/MetricsDashboard";
import InferenceSidebar, { type ProcessStep } from "@/components/InferenceSidebar";
import ModelHubModal from "@/components/ModelHubModal";
import AgentLabModal from "@/components/AgentLabModal";
import type { AppConfig, Message, MetricsSnapshot, SearchResult, ServiceProbeStatus } from "@/types";
import type { RuntimeProvenance } from "@/lib/runtimeProvenance";
import {
  ChatStreamAccumulator,
  ChatSseDecoder,
} from "@/lib/chatStream";

const METRICS_INTERVAL = 3000;
const HISTORY_MAX = 60;

type HistoryPoint = { time: number; tps: number; latency: number; gpu: number };
type Theme = "light" | "dark";

const unavailableProvenance: RuntimeProvenance = {
  available: false,
  source: "unavailable",
  vllmHust: "unavailable",
  vllmAscendHust: "unavailable",
};

function shortSha(value?: string): string {
  return value ? value.slice(0, 10) : "unavailable";
}

function shortDigest(value?: string): string {
  return value ? `${value.slice(0, 18)}…` : "unavailable";
}

function searchNotice(status: unknown) {
  switch (status) {
    case "success": return "";
    case "timeout": return "联网检索超时，本次回答没有实时资料。";
    case "failed": return "联网检索失败，本次回答没有实时资料。";
    case "disabled": return "联网检索未启用，本次回答没有实时资料。";
    case "empty": return "搜索服务未返回结果，本次回答没有实时资料。";
    case "no_match": return "未找到相关资料，本次回答没有实时资料。";
    default: return "未确认是否取得实时资料。";
  }
}

export function shouldSearch(enabled: boolean, comparing: boolean, attachmentCount = 0) {
  return enabled && !comparing && attachmentCount === 0;
}

export function createSteps(params: {
  webSearch: boolean;
  stage: "preparing" | "searching" | "generating" | "done" | "error" | "cancelled";
  resultCount?: number;
  query?: string;
  detail?: string;
}): ProcessStep[] {
  const steps: ProcessStep[] = [];
  if (params.webSearch) {
    const searchState =
      params.stage === "searching"
        ? "active"
        : params.stage === "error"
          ? "error"
          : "done";
    steps.push({
      id: "search",
      icon: params.stage === "error" ? "❌" : "🔍",
      label:
        params.stage === "searching"
          ? "正在检索网络"
          : params.resultCount !== undefined
            ? `找到 ${params.resultCount} 条搜索结果`
            : "已完成联网检索",
      state: searchState,
      detail: params.query,
    });
  } else {
    steps.push({
      id: "prepare",
      icon: params.stage === "preparing" ? "💭" : "✅",
      label: "正在准备回答",
      state: params.stage === "preparing" ? "active" : "done",
    });
  }

  if (params.stage === "preparing") {
    return steps;
  }

  steps.push({
    id: "generate",
    icon: params.stage === "cancelled" ? "⏹️" : params.stage === "error" ? "❌" : params.stage === "done" ? "✅" : "✍️",
    label:
      params.stage === "cancelled"
        ? "已停止生成"
        : params.stage === "error"
        ? "生成失败"
        : params.stage === "done"
          ? "生成完成"
          : "正在生成回答",
    state:
      params.stage === "cancelled"
        ? "cancelled"
        : params.stage === "error"
        ? "error"
        : params.stage === "done"
          ? "done"
          : "active",
    detail: params.detail,
  });

  return steps;
}

export default function WorkstationClient({ config, children }: { config: AppConfig; children?: React.ReactNode }) {
  const path = usePathname() || "/";
  const inChat = path === "/";
  const { brandName, brandLogo, accentColor, searchEnabled } = config;

  const [loading, setLoading] = useState(false);
  const session = useChatSession(loading);
  const instruction = session.instruction;
  const { messages, setMessages, notice: sessionNotice, setModel: rememberModel } = session;
  const [historyOpen,setHistoryOpen] = useState(false);
  const [profiles, setProfiles] = useState<Profiles>({});
  const [models, setModels] = useState<string[]>([]);
  const [model, setModel] = useState("");
  const [serviceStatus, setServiceStatus] = useState<ServiceProbeStatus>("checking");
  const [modelsChecked, setModelsChecked] = useState(false);
  const [liveModelSwitchSupported, setLiveModelSwitchSupported] = useState(false);
  const [metrics, setMetrics] = useState<MetricsSnapshot | null>(null);
  const [metricsHistory, setMetricsHistory] = useState<HistoryPoint[]>([]);
  const [webSearch, setWebSearch] = useState(false);
  const [thinkingEnabled, setThinkingEnabled] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [processSteps, setProcessSteps] = useState<ProcessStep[]>([]);
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [evidence,setEvidence] = useState<{selected:number[]; notice:string; id:string}>();
  const [searchQuery, setSearchQuery] = useState("");
  const [modelHubOpen, setModelHubOpen] = useState(false);
  const [features, setFeatures] = useState({research:false, advisory:false, lab:false});
  useEffect(() => {
    const controller = new AbortController();
    const refresh = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch("/api/features", { cache: "no-store", signal: controller.signal });
        const data = res.ok ? await res.json() : {};
        setFeatures({ research: data.research === true, advisory: data.advisory === true, lab: data.lab === true });
      } catch {
        if (!controller.signal.aborted) setFeatures({research:false, advisory:false, lab:false});
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  const [agentLabOpen, setAgentLabOpen] = useState(false);
  const [metricsOpen, setMetricsOpen] = useState(false);
  const [theme, setTheme] = useState<Theme>("dark");
  const [runtimeProvenance, setRuntimeProvenance] = useState<RuntimeProvenance>(unavailableProvenance);
  const [provenanceChecked, setProvenanceChecked] = useState(false);
  const [hardware, setHardware] = useState<{ npu: string; cpu: string; memory: string }>({
    npu: "", cpu: "", memory: "",
  });

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const current = document.documentElement.dataset.theme === "light" ? "light" : "dark";
    setTheme(current);
  }, []);

  useEffect(() => {
    if (!searchEnabled) {
      return;
    }
    try {
      setWebSearch(window.localStorage.getItem("vllm_hust_web_search_v2") === "1");
    } catch {
      // ignore localStorage errors
    }
  }, [searchEnabled]);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem("vllm_hust_thinking");
      if (stored !== null) {
        setThinkingEnabled(stored !== "0");
      }
    } catch {
      // ignore localStorage errors
    }
  }, []);

  // Fetch immutable runtime provenance captured from the serving container.
  useEffect(() => {
    let cancelled = false;
    const refresh = () => fetch("/api/versions", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: RuntimeProvenance) => { if (!cancelled) { setRuntimeProvenance(d); setProvenanceChecked(true); } })
      .catch(() => { if (!cancelled) { setRuntimeProvenance(unavailableProvenance); setProvenanceChecked(true); } });
    void refresh();
    const timer = window.setInterval(refresh, 30000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, []);

  // Fetch hardware info for the footer
  useEffect(() => {
    fetch("/api/hardware")
      .then((r) => r.json())
      .then((d) => setHardware({ npu: d.npu ?? "", cpu: d.cpu ?? "", memory: d.memory ?? "" }))
      .catch(() => {});
  }, []);

  // Load models list from gateway
  useEffect(() => {
    let cancelled = false;
    const refresh = () => fetch("/api/models", { cache: "no-store" })
      .then((r) => { if (!r.ok) throw new Error("model catalog unavailable"); return r.json(); })
      .then((data) => {
        if (cancelled) return;
        const ids: string[] = (data?.data ?? []).map((m: { id: string }) => m.id);
        if (ids.length > 0) {
          setProfiles(data.profiles ?? {});
          setModels(ids);
          setModel((prev) => {
            if (prev && ids.includes(prev)) {
              return prev;
            }
            try {
              const saved = sessionStorage.getItem("workstation.chat.model.v1") ?? sessionStorage.getItem("ws.chat.model");
              if (saved && ids.includes(saved)) return saved;
            } catch { /* Tab-only preference is optional. */ }
            return ids.includes("qwen4-35b-a3b") ? "qwen4-35b-a3b" : ids[0];
          });
        } else {
          setModels([]);
          setModel("");
        }
        setServiceStatus(Boolean(data?.engineReady && ids.length > 0) ? "online" : "offline");
        setModelsChecked(true);
        setLiveModelSwitchSupported(Boolean(data?.liveModelSwitchSupported));
      })
      .catch(() => {
        if (cancelled) return;
        setServiceStatus("offline");
        setModelsChecked(true);
        setLiveModelSwitchSupported(false);
      });
    void refresh();
    const timer = window.setInterval(refresh, 15000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, []);

  // Poll metrics
  useEffect(() => {
    const poll = async () => {
      try {
        const res = await fetch("/api/metrics");
        if (!res.ok) return;
        const snap: MetricsSnapshot = await res.json();
        setMetrics(snap);
        setServiceStatus(Boolean(snap.gatewayAvailable) ? "online" : "offline");
        setMetricsHistory((prev) =>
          [
            ...prev,
            {
              time: Date.now(),
              tps: snap.tokensPerSecond,
              latency: snap.avgLatencyMs,
              gpu: snap.gpuUtilPct,
            },
          ].slice(-HISTORY_MAX)
        );
      } catch {
        // metrics endpoint unavailable - keep last known state
      }
    };
    poll();
    const id = setInterval(poll, METRICS_INTERVAL);
    return () => clearInterval(id);
  }, []);

  const handleToggleWebSearch = useCallback(() => {
    if (!searchEnabled) {
      return;
    }
    setWebSearch((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("vllm_hust_web_search_v2", next ? "1" : "0");
      } catch {
        // ignore localStorage errors
      }
      return next;
    });
  }, [searchEnabled]);

  const handleToggleThinking = useCallback(() => {
    setThinkingEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("vllm_hust_thinking", next ? "1" : "0");
      } catch {
        // ignore localStorage errors
      }
      return next;
    });
  }, []);

  const handleToggleTheme = useCallback(() => {
    setTheme((previous) => {
      const next = previous === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      document.documentElement.style.colorScheme = next;
      try {
        window.localStorage.setItem("vllm_hust_theme", next);
      } catch {
        // Keep the in-memory theme when storage is unavailable.
      }
      return next;
    });
  }, []);

  const auditMessage = useCallback((id: string, question: string, snapshot: string) => {
    setMessages(prev => prev.map(message => message.id === id && message.content === snapshot
      ? { ...message, advisory: { status: "pending" }, advisoryRequested: true } : message));
    // Independent from generation: no model call, rewriting or completion gate.
    void requestAnswerAdvisory(question, snapshot).then(advisory => {
      setMessages(prev => prev.map(message => message.id === id && message.content === snapshot
        ? { ...message, advisory } : message));
    });
  }, [setMessages]);

  const handleAuditMessage = useCallback((id: string) => {
    const index = messages.findIndex(message => message.id === id);
    const message = messages[index];
    if (!message || message.role !== "assistant" || !message.content.trim()
      || (loading && index === messages.length - 1)
      || (message.completionStatus && message.completionStatus !== "completed")) return;
    const question = messages.slice(0, index).findLast(previous => previous.role === "user");
    if (!question) return;
    if (message.advisory?.status === "pending") {
      setMessages(prev => prev.map(item => item.id === id ? { ...item, advisoryRequested: true } : item));
      return;
    }
    auditMessage(id, question.content, message.content);
  }, [messages, loading, auditMessage, setMessages]);

  const [compact,setCompact]=useState(false);
  const [sendError,setSendError]=useState("");
  const [compareId,setCompareId]=useState("");
  const other=compareId!==model && models.includes(compareId)?compareId:"";
  const chooseModel = (id: string) => {
    if (!models.includes(id)) return;
    if(id===compareId) setCompareId("");
    setModel(id);
    session.setModel(id);
    try { sessionStorage.setItem("workstation.chat.model.v1",id); } catch { /* Storage unavailable */ }
  };
  const searchOn=webSearch;
  const handleSend = useCallback(
    async (text: string, previous = messages, target?:string, files?:Attachment[]) => {
      const targets = target ? [target] : [model,...(other?[other]:[])];
      if (abortRef.current || targets.some(id=>!id || !models.includes(id)) || pendingChoice(previous)) return;
      if (instruction && targets.some(id=>profiles[id]?.system === false)) {
        setSendError("所选模型不支持系统指令，请清除指令或切换模型。");
        return;
      }
      if(includesImages([...selectedPath(previous),{files}]) && targets.some(id=>!profiles[id]?.vision)) {
        setSendError("当前会话包含图片，请选择支持图片的模型，或新建纯文本会话。");
        return;
      }
      setSendError("");
      const comparing = targets.length > 1;
      const think = thinkingEnabled && targets.every(id=>profiles[id]?.thinking!==false);
      const webSearch = shouldSearch(searchOn, comparing, files?.length);
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      const userMsg:Message={id:crypto.randomUUID(),role:"user",content:text,files,timestamp:Date.now()};
      const replies=targets.map((id):Message=>({
        id:crypto.randomUUID(), role:"assistant", modelId:id, content:"", timestamp:Date.now(),
        thinking:think, comparison:comparing?userMsg.id:undefined,
      }));
      rememberModel(targets[0]);
      setMessages([...previous,userMsg,...replies]);
      setLoading(true);
      setSearchResults([]); setEvidence(undefined);
      setSearchQuery(text);
      setProcessSteps(createSteps({webSearch,stage:webSearch?"searching":"preparing",query:webSearch?text:undefined}));
      const outcomes:string[]=[];
      const report=(steps:ProcessStep[])=>{ if(!comparing) setProcessSteps(steps); };
      if(comparing) setProcessSteps(createSteps({webSearch:false,stage:"generating",detail:"正在并行生成两份回答"}));
      try {
        await Promise.all(replies.map(async (answer,index)=>{
          const model=targets[index], assistantId=answer.id;
          const startTs = Date.now();
          let fullContent = "";
          const chatStream = new ChatStreamAccumulator();
          let firstToken = true;
          let firstTokenTs = 0;
          let lastContentTs = 0;
          let resultCount: number | undefined;
          let notice = webSearch ? searchNotice(undefined) : "";
          const observe = (event: { status?: unknown; selected?: unknown }) => {
            notice = searchNotice(event.status);
            const selected = Array.isArray(event.selected) ? event.selected.filter(Number.isInteger) : [];
            setEvidence({ selected, notice, id:assistantId });
          };
          let effectiveQuery = text;
          const sse = new ChatSseDecoder();
          let failed = false;
          let aborted = false;

          let actualModel:string | undefined;
          let inputTokens:number | undefined;
          let failureDetail="";
          try {
            // UI notices and private reasoning are never sent back as an answer.
            const path = selectedPath([...previous,userMsg]);
            const memo = path[0]?.role === "system" ? path[0].content : undefined;
            const history = path.filter(m => m.role !== "system").map(asInput);
            if (instruction) history.unshift({role:"system",content:instruction});

            const res = await fetch("/api/chat", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ messages: history, context_memo: memo, model, stream: true, web_search: webSearch, enable_thinking: think, max_tokens: profiles[model]?.output }),
              signal: ctrl.signal,
            });

            if (!res.ok || !res.body) {
              let detail = `HTTP ${res.status}`;
              try {
                const payload = await res.json();
                if (payload?.search) {
                  observe(payload.search);
                  const results = Array.isArray(payload.search.results) ? payload.search.results : [];
                  resultCount = results.length;
                  effectiveQuery =
                    typeof payload.search.query === "string" && payload.search.query.trim()
                      ? payload.search.query
                      : text;
                  setSearchQuery(effectiveQuery);
                  setSearchResults(results);
                }
                if (typeof payload?.error === "string" && payload.error.trim()) {
                  detail = payload.error.trim();
                }
              } catch {
                // ignore non-json error body
              }
              throw new Error(detail);
            }

            const reader = res.body.getReader();
            const decoder = new TextDecoder();

            while (true) {
              const { done, value } = await reader.read();
              const events = sse.push(done ? decoder.decode() : decoder.decode(value, { stream: true }), done);
              for (const event of events) {
                if (event.kind === "done") { chatStream.markDone(); continue; }
                if (event.kind !== "payload") continue;

                try {
                  const json = event.payload as { type?: string; results?: unknown; query?: unknown; status?: unknown; selected?: unknown };
                  if (json.type === "search_results") {
                    observe(json);
                    const results = Array.isArray(json.results) ? json.results : [];
                    resultCount = results.length;
                    effectiveQuery = typeof json.query === "string" && json.query.trim() ? json.query : text;
                    setSearchQuery(effectiveQuery);
                    setSearchResults(results);
                    report(
                      createSteps({
                        webSearch,
                        stage: "generating",
                        resultCount,
                        query: effectiveQuery,
                      })
                    );
                    continue;
                  }

                  const meta = json as {model?:string;usage?:{prompt_tokens?:number}};
                  if(typeof meta.model==="string") actualModel=meta.model;
                  if(typeof meta.usage?.prompt_tokens==="number") inputTokens=meta.usage.prompt_tokens;
                  const delta = chatStream.push(json);
                  if (delta.reasoning) {
                    if (firstToken) {
                      firstTokenTs = Date.now();
                      firstToken = false;
                      report(
                        createSteps({
                          webSearch,
                          stage: "generating",
                          resultCount,
                          query: effectiveQuery,
                        })
                      );
                    }
                  }

                  if (delta.content) {
                    lastContentTs = Date.now();
                    if (firstToken) {
                      firstTokenTs = Date.now();
                      firstToken = false;
                      report(
                        createSteps({
                          webSearch,
                          stage: "generating",
                          resultCount,
                          query: effectiveQuery,
                        })
                      );
                    }
                    fullContent = chatStream.content;
                    setMessages((prev) =>
                      prev.map((m) =>
                        m.id === assistantId ? { ...m, content: fullContent } : m
                      )
                    );
                  }
                } catch {
                  // Malformed SSE chunk — skip
                }
              }
              if (done) break;
            }
          } catch (err: unknown) {
            if ((err as Error)?.name !== "AbortError") {
              failed = true;
              failureDetail = (err as Error)?.message?.slice(0,220) || "";
              const errMsg = (err as Error)?.message?.trim()
                ? `抱歉，推理服务暂时无法响应。\n${(err as Error).message.trim()}`
                : "推理服务暂时不可用，请稍后重试。";
              report(
                createSteps({
                  webSearch,
                  stage: "error",
                  resultCount,
                  query: effectiveQuery,
                  detail: errMsg,
                })
              );
            } else {
              aborted = true;
              report(
                createSteps({
                  webSearch,
                  stage: "cancelled",
                  resultCount,
                  query: effectiveQuery,
                  detail: "已停止当前生成",
                })
              );
            }
          } finally {
            fullContent = chatStream.content;
            const completion = chatStream.completion(aborted, failed);
            const finalContent = fullContent.trim();
            const durationMs = Date.now() - startTs;
            const ttft = firstTokenTs ? firstTokenTs - startTs : undefined;
            if (!failed && !aborted) {
              report(
                createSteps({
                  webSearch,
                  stage: completion.status === "completed" ? "done" : completion.status === "cancelled" ? "cancelled" : "error",
                  resultCount,
                  query: effectiveQuery,
                  detail: completion.message || `${finalContent.length} 字符 · 首个生成增量 ${ttft ?? "—"}ms`,
                })
              );
            }
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, content: fullContent,
                      completionStatus: completion.status, completionNotice: failureDetail ? completion.message+" "+failureDetail : completion.message,
                      durationMs, actualModel, inputTokens, searchNotice:notice || undefined,
                      tpotMs: think || chatStream.thinking || completion.status!=="completed" ? undefined :
                        perTokenMs(firstTokenTs,lastContentTs,chatStream.outputTokens),
                      latencyMs: ttft, tokensUsed: chatStream.outputTokens }
                  : m
              )
            );
            outcomes.push(completion.status);
          }
        }));
        if(comparing) {
          const ok=outcomes.filter(v=>v==="completed").length;
          setProcessSteps(createSteps({webSearch:false,stage:ctrl.signal.aborted?"cancelled":ok===2?"done":"error",
            detail:ok+" / 2 条回答正常完成"}));
        }
      } finally {
        setLoading(false);
        abortRef.current=null;
      }
    },
    [instruction, messages, model, models, other, profiles, rememberModel, searchOn, thinkingEnabled, setMessages]
  );

  const handleStop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  function openChat(c:Conversation) {
    if(loading || !session.ready) return;
    setCompareId(""); setSendError("");
    session.open(c);
    if(c.model && models.includes(c.model)) chooseModel(c.model);
    setHistoryOpen(false);
    setProcessSteps([]); setSearchResults([]); setEvidence(undefined); setSearchQuery("");
    if(!inChat) window.history.pushState(null,"","/");
  }
  const historyActions = {session, busy:loading || !session.ready, choose:openChat,
    create:()=>openChat(makeConversation([], "", "", model))};
  function revise(id:string, replacement?:string, target=model) {
    if(loading || !session.ready || !models.includes(target))return;
    const index=messages.findIndex(m=>m.id===id);
    if(index<0)return;
    const q=messages.slice(0,index+1).findLastIndex(m=>m.role==="user");
    if(q<0)return;
    const previous=messages.slice(0,q);
    if (includesImages([...selectedPath(previous),messages[q]]) && !profiles[target]?.vision) {
      setSendError("该模型未声明支持图片，请选择支持图片的模型。");return;
    }
    openChat(makeConversation(previous, (replacement?"编辑 · ":"重试 · ")+titleOf(session.active),"",target));
    void handleSend(replacement ?? messages[q].content,previous,target,messages[q].files);
  }
  function adopt(item:Message) {
    if(loading) return;
    setMessages(old=>selectAnswer(old,item));
    setCompareId("");
    if(item.modelId && models.includes(item.modelId))chooseModel(item.modelId);
  }
  const handleClear = () => {
    if(!loading && window.confirm("从本机删除当前对话及其全部消息？")) session.remove(session.active);
  };
  const displayedServiceStatus: ServiceProbeStatus = provenanceChecked && modelsChecked
    ? (model && models.includes(model) ? serviceStatus : "offline") : "checking";
  const displayedModel = displayedServiceStatus === "online" ? model : "";
  const picker = {current: displayedModel, ids: displayedModel ? models : [], profiles, onPick: chooseModel};

  return (
    <div className="app-shell ws-app flex h-screen flex-col overflow-hidden">
      <Header path={path}
        brandName={brandName}
        brandLogo={brandLogo}
        accentColor={accentColor}
        model={inChat ? "" : displayedModel}
        models={models}
        liveModelSwitchSupported={liveModelSwitchSupported}
        onModelChange={chooseModel}
        onOpenModelHub={() => setModelHubOpen(true)}
        researchEnabled={features.research}
        onOpenAgentLab={features.lab ? () => setAgentLabOpen(true) : undefined}
        onOpenMetrics={() => { setPanelOpen(false); setMetricsOpen(true); }}
        onOpenInference={() => { setMetricsOpen(false); setPanelOpen(true); }}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        serviceStatus={displayedServiceStatus}
      />
      <div className="relative flex flex-1 min-h-0 min-w-0 overflow-hidden">
        <WorkspaceRail path={path} model={displayedModel} models={models} status={displayedServiceStatus}
          canSwitch={liveModelSwitchSupported} onModelChange={chooseModel} metrics={metrics}
          onHub={() => setModelHubOpen(true)} researchEnabled={features.research}
          onLab={features.lab ? () => setAgentLabOpen(true) : undefined}
          onMetrics={() => { setPanelOpen(false); setMetricsOpen(true); }}
        >
          <Recent {...historyActions} show={()=>setHistoryOpen(true)}/>
        </WorkspaceRail>
        <InferenceSidebar
          open={panelOpen}
          onToggle={() => setPanelOpen((prev) => !prev)}
          processSteps={processSteps}
          searchQuery={searchQuery}
          searchResults={searchResults}
          selected={evidence?.selected} searchNotice={evidence?.notice}
          answer={evidence ? messages.find(m=>m.id===evidence.id)?.content : undefined}
        />
        {/* Keep one composer and one set of service probes across all routes. */}
        <main hidden={!inChat} className="ws-chat-pane">
          <ChatBar picker={picker} onHub={()=>setModelHubOpen(true)}>
            <SessionInstruction key={session.active.id} disabled={historyActions.busy} value={instruction} save={session.setInstruction}/>
            <ComparePicker picker={picker} other={other} setOther={setCompareId} busy={loading}/>
            <button className="desk-btn desk-mobile" aria-label="查看历史" onClick={()=>setHistoryOpen(true)}><History size={17}/></button>
            <button className="desk-btn desk-mobile" aria-label="新对话" onClick={historyActions.create} disabled={historyActions.busy}><SquarePen size={17}/></button>
          </ChatBar>
          <ChatPanel
            key={session.active.id}
            instruction={instruction} profile={profiles[model]} picker={picker} other={other} onChoose={adopt}
            onRate={id=>setMessages(old=>old.map(m=>m.id===id?{...m,helpful:!m.helpful}:m))}
            draft={session.active.draft} onDraft={session.setDraft} onRevise={revise}
            sessionNotice={sendError||sessionNotice}
            onBranch={m=>openChat(makeConversation(branchAt(messages,m),"分支 · "+titleOf(session.active),"",m.modelId||model))}
            onCompact={()=>setCompact(true)}
            onImportMessages={imported => openChat(makeConversation(imported, "导入 · "+(imported[0]?.content.slice(0,20)||"会话"), "",model))}
            onAuditMessage={features.advisory ? handleAuditMessage : undefined}
            messages={messages}
            loading={loading}
            accentColor={accentColor}
            webSearch={!other && webSearch}
            searchEnabled={!other && searchEnabled}
            thinkingEnabled={thinkingEnabled}
            onSend={(text,files)=>handleSend(text, messages, undefined, files)}
            onStop={handleStop}
            onClear={handleClear}
            onToggleWebSearch={handleToggleWebSearch}
            onToggleThinking={handleToggleThinking}
            onOpenInference={() => { setMetricsOpen(false); setPanelOpen(true); }}
            onOpenMetrics={() => { setPanelOpen(false); setMetricsOpen(true); }}
            serviceStatus={displayedServiceStatus}
            model={session.ready ? displayedModel : ""}
            hardware={hardware}
          />
        </main>
        <div hidden={inChat} className="ws-module" key={path}>
          {children}
        </div>
        <MetricsDashboard
          conversation={messages}
          snapshot={metrics}
          history={metricsHistory}
          accentColor={accentColor}
          model={displayedModel}
          models={models}
          liveModelSwitchSupported={liveModelSwitchSupported}
          serviceStatus={displayedServiceStatus}
          onModelChange={chooseModel}
          open={metricsOpen}
          onClose={() => setMetricsOpen(false)}
        />
      </div>
      <footer className="ws-footer app-surface app-border relative flex shrink-0 flex-wrap items-center justify-center gap-x-5 gap-y-1 border-t px-3 py-2 text-[11px] sm:text-xs">
        {(!inChat || messages.length > 0) && (hardware.npu || hardware.cpu || hardware.memory) && (
          <HardwareDetails>
          <div className="app-text-muted flex flex-wrap items-center gap-3 font-mono">
            {hardware.npu && <span>{hardware.npu}</span>}
            {hardware.cpu && <span>{hardware.cpu}</span>}
            {hardware.memory && <span>{hardware.memory}</span>}
          </div>
          </HardwareDetails>
        )}
        {runtimeProvenance.available && runtimeProvenance.hostEvidence ? (
          <span className="app-text-muted" role="status">
            {runtimeProvenance.hostEvidence.coveredModels.includes(model)
              ? `本机运行来源已核验 · core ${shortSha(runtimeProvenance.hostEvidence.commit)} · 详情见运行状态`
              : "当前模型的运行来源未核验；本机证据不覆盖远程后端或自动路由"}
          </span>
        ) : runtimeProvenance.available && runtimeProvenance.components && runtimeProvenance.image ? (
          <div className="app-text-muted flex min-w-0 items-center gap-2 sm:gap-3">
            <span className="hidden sm:inline">运行来源</span>
            <a href={runtimeProvenance.components.core.commitUrl} target="_blank" rel="noopener noreferrer" className="app-text-secondary whitespace-nowrap hover:underline">
              core <code>{shortSha(runtimeProvenance.components.core.commit)}</code>
            </a>
            <a href={runtimeProvenance.components.plugin.commitUrl} target="_blank" rel="noopener noreferrer" className="app-text-secondary whitespace-nowrap hover:underline">
              plugin <code>{shortSha(runtimeProvenance.components.plugin.commit)}</code>
            </a>
            <details className="runtime-details" onKeyDown={(event) => { if (event.key === "Escape") event.currentTarget.open = false; }}>
              <summary className="app-text-secondary cursor-pointer whitespace-nowrap">image {shortDigest(runtimeProvenance.image.digest)}</summary>
              <div className="app-card absolute bottom-[calc(100%+0.6rem)] right-3 z-50 max-h-[75vh] overflow-y-auto w-[min(44rem,calc(100vw-1.5rem))] rounded-xl p-4 text-left shadow-2xl">
                <p className="app-text text-sm font-semibold">运行来源 · 容器身份已核验</p>
                <p className="app-text-muted mt-2 text-xs leading-5">{runtimeProvenance.verification?.message}</p>
                <p className="app-text-muted mt-1 text-xs">源码为构建时冻结快照；通道名不代表当前 latest main。</p>
                <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-[7rem_1fr]">
                  <dt className="app-text-muted">容器</dt><dd className="app-text-secondary break-all">{runtimeProvenance.container?.name}</dd>
                  <dt className="app-text-muted">镜像</dt><dd className="app-text-secondary break-all">{runtimeProvenance.image.reference}</dd>
                  <dt className="app-text-muted">Image digest</dt><dd className="app-text-secondary break-all font-mono">{runtimeProvenance.image.digest}<br />{runtimeProvenance.image.digestKind === "image-config" ? "本地 image ID；非 registry manifest" : "registry manifest"}</dd>
                  <dt className="app-text-muted">稳定兼容基线</dt><dd className="app-text-secondary">{runtimeProvenance.compatibility?.stableRelease}</dd>
                  <dt className="app-text-muted">兼容说明</dt><dd className="app-text-secondary">{runtimeProvenance.compatibility?.base}</dd>
                  <dt className="app-text-muted">活跃源码通道</dt><dd className="app-text-secondary">{runtimeProvenance.compatibility?.sourceProfile}</dd>
                  <dt className="app-text-muted">构建时间</dt><dd className="app-text-secondary">{runtimeProvenance.image.createdAt}</dd>
                  <dt className="app-text-muted">Core SHA</dt><dd className="app-text-secondary break-all font-mono">{runtimeProvenance.components.core.commit}</dd>
                  <dt className="app-text-muted">Core source</dt><dd className="app-text-secondary break-all font-mono">{runtimeProvenance.components.core.version}</dd>
                  <dt className="app-text-muted">Core package</dt><dd className="app-text-secondary break-all font-mono">{runtimeProvenance.compatibility?.vllmPackage}</dd>
                  <dt className="app-text-muted">Plugin SHA</dt><dd className="app-text-secondary break-all font-mono">{runtimeProvenance.components.plugin.commit}</dd>
                  <dt className="app-text-muted">Plugin source</dt><dd className="app-text-secondary break-all font-mono">{runtimeProvenance.components.plugin.version}</dd>
                  <dt className="app-text-muted">Plugin package</dt><dd className="app-text-secondary break-all font-mono">{runtimeProvenance.compatibility?.vllmAscendPackage}</dd>
                  <dt className="app-text-muted">证据时间</dt><dd className="app-text-secondary">{runtimeProvenance.capturedAt}</dd>
                  <dt className="app-text-muted">身份核验时间</dt><dd className="app-text-secondary">{runtimeProvenance.verification?.checkedAt}</dd>
                </dl>
              </div>
            </details>
          </div>
        ) : null}
      </footer>
      {compact && <CompactChat messages={messages} model={displayedModel} context={profiles[model]?.context}
        budget={profiles[model]?.output} close={()=>setCompact(false)}
        apply={(summary,tail)=>{
          const memo:Message={role:"system",memo:true,content:summary.trim(),id:crypto.randomUUID(),timestamp:Date.now()};
          const combined=[memo,...tail];
          openChat(makeConversation(combined,"摘要 · "+titleOf(session.active),session.active.draft,model));
          setCompact(false);
        }}/>}
      {historyOpen && <ChatHistory {...historyActions} close={()=>setHistoryOpen(false)}/>}
      <ModelHubModal
        picker={picker}
        open={modelHubOpen}
        currentModel={displayedModel}
        onClose={() => setModelHubOpen(false)}
      />
      <AgentLabModal
        open={agentLabOpen}
        currentModel={displayedModel}
        accentColor={accentColor}
        onClose={() => setAgentLabOpen(false)}
      />
    </div>
  );
}
