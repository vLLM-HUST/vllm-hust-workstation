"use client";

import Link from "next/link";
import { Activity, Bot, Boxes, ChevronRight, FlaskConical, MessageSquareText, Puzzle, Zap } from "lucide-react";
import type { MetricsSnapshot, ServiceProbeStatus } from "@/types";

interface RailProps {
  children?: React.ReactNode;
  path: string;
  model: string;
  models: string[];
  status: ServiceProbeStatus;
  canSwitch: boolean;
  onModelChange: (id: string) => void;
  metrics: MetricsSnapshot | null;
  onHub: () => void;
  onLab?: () => void;
  researchEnabled?: boolean;
  onMetrics: () => void;
}

export default function WorkspaceRail({path, model, status, metrics, children, onHub, onLab, researchEnabled, onMetrics}: RailProps) {
  const online = status === "online" && !!model;
  return (
    <aside className="ws-rail">
      <nav aria-label="工作站导航">
        <h2>工作空间</h2>
        <Link href="/" scroll={false} aria-current={path === "/" ? "page" : undefined}><MessageSquareText/>智能对话</Link>
        {researchEnabled && <Link href="/research" scroll={false} aria-current={path === "/research" ? "page" : undefined}><FlaskConical/>研究模式</Link>}
        {onLab && <button onClick={onLab} title="EvoScientist 任务与日志"><Bot/>科研任务<small>EvoScientist</small></button>}
        <h2>推理管理</h2>
        <button onClick={onHub}><Boxes/>模型库</button>
        <Link href="/mods" scroll={false} aria-current={path === "/mods" ? "page" : undefined}><Puzzle/>Mod 中心</Link>
        <Link href="/switch" scroll={false} aria-current={path === "/switch" ? "page" : undefined} title="GenNova 优化效果回放"><Zap/>优化效果回放<small>GenNova</small></Link>
      </nav>
      {children}
      <div className="ws-rail-end">
        {online && metrics?.gatewayAvailable && (
          <button type="button" onClick={onMetrics} className="ws-stats">
            <span><Activity size={15}/>平台指标<ChevronRight size={14}/></span>
            <span>{metrics.throughputKind === "estimated" ? "估算吞吐" : "生成吞吐"}<b>{metrics.tokensPerSecond?.toFixed(1)} tok/s</b></span>
            <span>{metrics.latencyKind === "gateway24h" ? "24h 延迟 P50" : metrics.latencyKind === "local" ? "进程均值" : "上游延迟"}<b>{metrics.avgLatencyMs ? metrics.avgLatencyMs.toFixed(0)+" ms" : "—"}</b></span>
          </button>
        )}

      </div>
    </aside>
  );
}
