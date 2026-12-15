"use client";
import { BrandMark } from "./WorkspaceArt";
import { modelChoiceLabel } from "@/lib/modelDisplay";

import { useEffect, useRef } from "react";
import { ChevronDown, PackageOpen, Bot, Activity, Moon, Sun, Puzzle, Zap, Menu, Telescope, Workflow, MessageSquareText } from "lucide-react";
import Link from "next/link";
import type { ServiceProbeStatus } from "@/types";

interface HeaderProps {
  path?: string;
  brandName: string;
  brandLogo: string | null;
  accentColor: string;
  model: string;
  models: string[];
  liveModelSwitchSupported: boolean;
  onModelChange: (m: string) => void;
  onOpenModelHub: () => void;
  onOpenAgentLab?: () => void;
  researchEnabled?: boolean;
  onOpenMetrics: () => void;
  onOpenInference: () => void;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  serviceStatus: ServiceProbeStatus;
}

export default function Header({
  path = "/",
  brandName,
  brandLogo,
  accentColor,
  model,
  models,
  liveModelSwitchSupported,
  onModelChange,
  onOpenModelHub,
  onOpenAgentLab,
  researchEnabled,
  onOpenMetrics,
  onOpenInference,
  theme,
  onToggleTheme,
  serviceStatus,
}: HeaderProps) {
  const online = serviceStatus === "online";
  const checking = serviceStatus === "checking";
  const serviceLabel = online ? "推理服务在线" : checking ? "正在连接推理服务" : "推理服务离线";
  const tools = useRef<HTMLDetailsElement>(null);
  const closeTools = () => {
    if (!tools.current) return;
    tools.current.open = false;
    tools.current.querySelector("summary")?.focus();
  };
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (tools.current && !tools.current.contains(event.target as Node)) tools.current.open = false;
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  return (
    <header className="app-header workspace-header">
      <Link className="ws-brand" aria-label="返回工作站" href="/" scroll={false}>
        {brandLogo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={brandLogo} alt="" className="h-8 w-auto" />
        ) : <BrandMark color={accentColor} />}
        {brandName === "vLLM-HUST 工作站" ?
          <><strong>vLLM-HUST</strong><span>工作站</span></> : <strong>{brandName}</strong>}
      </Link>
      <div className="workspace-header-actions">
        <span className="ws-health" data-state={serviceStatus}
          role="status" aria-label={serviceLabel} title={serviceLabel}>
          <i/><span>推理服务</span>{online ? "在线" : checking ? "连接中" : "离线"}
        </span>
        <button type="button" onClick={onOpenInference} className="ws-tool" aria-label="查看推理过程" title="推理过程" aria-controls="inference-panel">
          <Workflow size={17}/><span>推理过程</span>
        </button>
        <button type="button" onClick={onOpenMetrics} className="ws-tool" aria-label="打开运行状态" aria-controls="metrics-panel" title="运行状态">
          <Activity size={17}/><span>运行状态</span>
        </button>
        <details ref={tools} className="workspace-tools relative ws-mobile" onKeyDown={event => {
          if (event.key === "Escape") { event.preventDefault(); closeTools(); }
        }}>
          <summary className="app-control flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-lg" aria-label="更多工具" title="更多工具"><Menu size={18} /></summary>
          <nav aria-label="工作站工具" className="workspace-tools-popover app-surface app-border absolute right-0 top-full z-30 mt-2 w-52 rounded-xl border p-1.5 shadow-xl">
            <Link href="/" scroll={false} aria-current={path === "/" ? "page" : undefined} onClick={closeTools}><MessageSquareText size={15} />智能对话</Link>
            <button type="button" onClick={() => { closeTools(); onOpenModelHub(); }}><PackageOpen size={15} />模型库</button>
            {onOpenAgentLab && <button type="button" onClick={() => { closeTools(); onOpenAgentLab(); }}><Bot size={15} />EvoScientist 任务与日志</button>}
            <Link href="/mods" scroll={false} aria-current={path === "/mods" ? "page" : undefined} onClick={closeTools}><Puzzle size={15} />Mod 中心</Link>
            {researchEnabled && <Link href="/research" scroll={false} aria-current={path === "/research" ? "page" : undefined} onClick={closeTools}><Telescope size={15} />研究模式</Link>}
            <Link href="/switch" scroll={false} aria-current={path === "/switch" ? "page" : undefined} onClick={closeTools}><Zap size={15} />GenNova 优化效果回放</Link>
          </nav>
        </details>
        <button
          type="button"
          onClick={onToggleTheme}
          className="ws-tool ws-theme"
          aria-label={theme === "dark" ? "切换到浅色主题" : "切换到深色主题"}
          title={theme === "dark" ? "切换到浅色主题" : "切换到深色主题"}
        >
          {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
        </button>
        {model && <div className="workspace-model ws-mobile relative min-w-0">
          <select
            aria-label="对话模型"
            value={model}
            onChange={(e) => onModelChange(e.target.value)}
            disabled={!liveModelSwitchSupported}
            title={liveModelSwitchSupported ? "在线切换当前请求使用的模型" : "当前后端是单模型服务，切换模型需重启后端"}
            className="app-control w-full max-w-[260px] appearance-none rounded-lg border py-2 pl-3 pr-8 text-xs transition-colors focus:outline-none sm:text-sm"
          >
            {models.map((m) => (
              <option key={m} value={m} className="app-surface-raised">
                {modelChoiceLabel(m, models)}
              </option>
            ))}
          </select>
          <ChevronDown size={14} className="app-text-muted pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
        </div>}
      </div>
    </header>
  );
}
