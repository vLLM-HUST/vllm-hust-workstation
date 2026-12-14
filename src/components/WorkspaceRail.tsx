"use client";

import Link from "next/link";
import { Activity, ArrowUpRight, Bot, Boxes, ChevronDown, ChevronRight, Cpu, FlaskConical, MessageSquareText, Puzzle, Zap } from "lucide-react";
import { modelChoiceLabel, modelDisplayName } from "@/lib/modelDisplay";
import type { MetricsSnapshot, ServiceProbeStatus } from "@/types";

interface RailProps {
  path: string;
  model: string;
  models: string[];
  status: ServiceProbeStatus;
  canSwitch: boolean;
  onModelChange: (id: string) => void;
  metrics: MetricsSnapshot | null;
  onHub: () => void;
  onLab: () => void;
  onMetrics: () => void;
}

export default function WorkspaceRail({path, model, models, status, canSwitch, onModelChange, metrics, onHub, onLab, onMetrics}: RailProps) {
  const online = status === "online" && !!model;
  return (
    <aside className="ws-rail">
      <nav aria-label="工作站导航">
        <h2>工作空间</h2>
        <Link href="/" scroll={false} aria-current={path === "/" ? "page" : undefined}><MessageSquareText/>智能对话</Link>
        <Link href="/research" scroll={false} aria-current={path === "/research" ? "page" : undefined}><FlaskConical/>研究模式</Link>
        <button onClick={onLab} title="EvoScientist 任务与日志"><Bot/>科研任务<small>EvoScientist</small></button>
        <h2>推理管理</h2>
        <button onClick={onHub}><Boxes/>模型库</button>
        <Link href="/mods" scroll={false} aria-current={path === "/mods" ? "page" : undefined}><Puzzle/>Mod 中心</Link>
        <Link href="/switch" scroll={false} aria-current={path === "/switch" ? "page" : undefined} title="GenNova 推理开关"><Zap/>推理开关<small>GenNova</small></Link>
      </nav>
      <div className="ws-rail-end">
        {online && metrics?.gatewayAvailable && (
          <button type="button" onClick={onMetrics} className="ws-stats">
            <span><Activity size={15}/>实时指标<ChevronRight size={14}/></span>
            <span>生成吞吐<b>{metrics.tokensPerSecond?.toFixed(1)} tok/s</b></span>
            <span>平均延迟<b>{metrics.avgLatencyMs?.toFixed(0)} ms</b></span>
          </button>
        )}
        <div className="ws-model-card">
          <div><Cpu size={16}/>{path === "/" ? "当前模型" : "对话模型"}</div>
          {online && canSwitch ? (
            <label className="ws-select">
              <select aria-label="切换对话模型" value={model} title={modelDisplayName(model)} onChange={e=>onModelChange(e.target.value)}>
                {models.map(m=><option key={m} value={m}>{modelChoiceLabel(m,models)}</option>)}
              </select><ChevronDown size={15}/>
            </label>
          ) : <strong title={online ? modelDisplayName(model) : undefined}>
            {online ? modelDisplayName(model) : status==="checking" ? "正在核验…" : "暂未连接"}
          </strong>}
          <button type="button" onClick={onHub}>查看模型库<ArrowUpRight size={14}/></button>
        </div>
      </div>
    </aside>
  );
}
