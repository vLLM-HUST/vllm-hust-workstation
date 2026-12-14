"use client";
import { modelDisplayName } from "@/lib/modelDisplay";

import { useCallback, useEffect, useState } from "react";
import { Play, RotateCcw, Square, Wrench } from "lucide-react";
import type { LocalServiceStatus } from "@/types";

const POLL_INTERVAL = 5000;

type ActionName = "ensure-backend" | "restart-backend" | "stop-local" | "restart-managed-backend";

async function parseJsonSafe<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

export default function LocalServiceCard() {
  const [status, setStatus] = useState<LocalServiceStatus | null>(null);
  const [pendingAction, setPendingAction] = useState<ActionName | null>(null);
  const [message, setMessage] = useState<string>("");
  const [adminToken, setAdminToken] = useState<string>("");

  const loadStatus = useCallback(async () => {
    const response = await fetch("/api/local-service", { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const payload = await parseJsonSafe<LocalServiceStatus>(response);
    if (!payload) {
      throw new Error("status parse failed");
    }
    setStatus(payload);
  }, []);

  useEffect(() => {
    loadStatus().catch((error: unknown) => {
      setMessage((error as Error)?.message || "无法获取本地服务状态");
    });

    const timer = window.setInterval(() => {
      loadStatus().catch(() => {
        // keep last known status during transient failures
      });
    }, POLL_INTERVAL);

    return () => window.clearInterval(timer);
  }, [loadStatus]);

  const runAction = useCallback(
    async (action: ActionName) => {
      if (!adminToken) return;
      setPendingAction(action);
      setMessage("");

      try {
        const response = await fetch("/api/local-service", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Workstation-Admin-Token": adminToken,
          },
          body: JSON.stringify({ action }),
        });
        const payload = await parseJsonSafe<{ error?: string; message?: string }>(response);
        if (!response.ok) {
          throw new Error(payload?.error || `HTTP ${response.status}`);
        }
        setMessage(payload?.message || "命令已发出");
        await loadStatus();
      } catch (error: unknown) {
        setMessage((error as Error)?.message || "命令执行失败");
      } finally {
        setPendingAction(null);
      }
    },
    [adminToken, loadStatus]
  );

  const enterAdminMode = useCallback(async () => {
    const token = window.prompt("请输入 Workstation 管理员令牌");
    if (!token) return;
    const response = await fetch("/api/local-service", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Workstation-Admin-Token": token,
      },
      body: JSON.stringify({ action: "authorize-admin" }),
    });
    if (!response.ok) {
      setMessage("管理员令牌无效");
      return;
    }
    setAdminToken(token);
    setMessage("管理员模式已启用；令牌仅保存在当前页面内存中");
  }, []);

  const statusTone = !status
    ? "app-text-muted"
    : status.inferenceReady
      ? "text-emerald-300"
      : status.gatewayReachable
        ? "text-amber-300"
        : "text-red-300";
  const statusText = !status
    ? "正在探测推理服务…"
    : !status.isLocalTarget
      ? status.inferenceReady
        ? "共享推理后端可用，进程由平台统一管理"
        : "共享推理后端暂不可用，页面不会启动备用引擎"
      : status.inferenceReady
        ? "本地推理服务可用"
        : status.gatewayReachable
          ? "gateway 已响应，但 engine 未就绪"
          : "本地后端未就绪";
  const mismatchHint =
    status?.inferenceReady &&
    status.currentModel &&
    status.desiredModel &&
    status.currentModel !== status.desiredModel
      ? "当前服务模型与部署配置不同；当前健康实例保持不变。如需变更，由管理员通过平台部署流程操作。"
      : null;
  const evoStatus = status?.evoScientist;
  const evoStatusTone = !evoStatus
    ? "app-text-muted"
    : evoStatus.ready && status?.inferenceReady
      ? "text-emerald-200"
      : evoStatus.commandMode === "unavailable"
        ? "text-red-200"
        : "text-amber-200";

  return (
    <div className="app-card min-w-0 max-w-full space-y-3 rounded-xl p-4 [overflow-wrap:anywhere]">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="app-text-muted text-[11px] font-medium uppercase tracking-wider">
            推理服务
          </p>
          <p className={`text-sm mt-1 ${statusTone}`}>{statusText}</p>
        </div>
        <div className="shrink-0 p-2 rounded-lg bg-cyan-400/10 text-cyan-200">
          <Wrench size={16} />
        </div>
      </div>

      <div className="app-text-muted space-y-1 text-xs">
        <p>目标：{status?.isLocalTarget === false ? "平台内部服务" : status?.baseUrl ?? "加载中"}</p>
        <p>服务探测模型：{status ? modelDisplayName(status.currentModel ?? status.desiredModel ?? "未探测到") : "正在核验"}</p>
      </div>

      <details className="app-card-flat rounded-xl p-3 text-xs leading-5">
        <summary className={`cursor-pointer font-medium ${evoStatusTone}`}>
          EvoScientist · {!evoStatus ? "加载中" : evoStatus.ready && status?.inferenceReady ? "链路就绪" : "链路待就绪"}
        </summary>
        <div className="app-text-muted mt-2 space-y-1">
          <p>后端绑定：{status?.isLocalTarget === false ? "平台共享推理服务" : evoStatus?.baseUrl ?? "加载中"}</p>
          <p>模型：{modelDisplayName(evoStatus?.resolvedModel ?? evoStatus?.configuredModel ?? "待探测")}</p>
          <p>启动：{evoStatus?.commandMode === "binary" ? "EvoSci 可执行文件" : evoStatus?.commandMode === "python-module" ? "Python 模块回退" : "未找到可用命令"}</p>
          <p>搜索：{evoStatus?.searchEnabled ? "已启用" : "已关闭"}</p>
        </div>
      </details>

      {message ? <p className="text-xs text-cyan-200/90 leading-5">{message}</p> : null}
  {mismatchHint ? <p className="text-xs text-amber-200/90 leading-5">{mismatchHint}</p> : null}

      {!status ? null : status.isLocalTarget && !adminToken ? (
        <button
          type="button"
          onClick={enterAdminMode}
          className="app-control inline-flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors"
        >
          <Wrench size={14} />
          进入管理员模式
        </button>
      ) : status.isLocalTarget && adminToken ? <div className="grid grid-cols-1 gap-2">
        <button
          type="button"
          onClick={() => runAction("ensure-backend")}
          disabled={pendingAction !== null}
          className="inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm bg-emerald-400/15 text-emerald-100 border border-emerald-300/20 hover:bg-emerald-400/25 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          <Play size={14} />
          一键拉起 / 修复后端
        </button>
        <button
          type="button"
          onClick={() => runAction("restart-backend")}
          disabled={pendingAction !== null}
          className="inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm bg-amber-400/15 text-amber-100 border border-amber-300/20 hover:bg-amber-400/25 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          <RotateCcw size={14} />
          重启本地后端
        </button>
        <button
          type="button"
          onClick={() => runAction("stop-local")}
          disabled={pendingAction !== null}
          className="inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm bg-white/8 text-white/75 border border-white/10 hover:bg-white/12 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          <Square size={14} />
          停止本地演示栈
        </button>
      </div> : (
        <div className="grid grid-cols-1 gap-2">
          <button
            type="button"
            onClick={() => loadStatus()}
            disabled={pendingAction !== null}
            className="inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm bg-emerald-400/15 text-emerald-100 border border-emerald-300/20 hover:bg-emerald-400/25 disabled:opacity-50 transition-colors"
          >
            <Play size={14} />
            重新检测推理服务
          </button>
          {status?.managedRestartAvailable && !adminToken ? (
            <button
              type="button"
              onClick={enterAdminMode}
              className="app-control inline-flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors"
            >
              <Wrench size={14} />
              进入管理员模式
            </button>
          ) : null}
          {status?.managedRestartAvailable && adminToken ? (
            <button
              type="button"
              onClick={() => runAction("restart-managed-backend")}
              disabled={pendingAction !== null}
              className="inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm bg-amber-400/15 text-amber-100 border border-amber-300/20 hover:bg-amber-400/25 disabled:opacity-50 transition-colors"
            >
              <RotateCcw size={14} />
              管理员重启推理后端
            </button>
          ) : null}
        </div>
      )}

      {status?.isLocalTarget === true ? (
        <p className="app-text-muted min-w-0 max-w-full text-[11px] leading-5 [overflow-wrap:anywhere]">
          后端日志: {status?.backendLogFile ?? "加载中"}
        </p>
      ) : null}
    </div>
  );
}
