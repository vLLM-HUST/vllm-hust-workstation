export interface Message {
  memo?: true;
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: number;
  files?: import("@/lib/attachments").Attachment[];
  comparison?: string;
  chosen?: boolean;
  helpful?: boolean;
  modelId?: string;
  actualModel?: string;
  durationMs?: number;
  tpotMs?: number;
  thinking?: boolean;
  inputTokens?: number;
  tokensUsed?: number;
  latencyMs?: number;
  reasoning?: string;
  completionStatus?: import("@/lib/chatStream").ChatCompletion["status"];
  completionNotice?: string;
  searchNotice?: string;
  advisory?: import("@/lib/answerAdvisory").AnswerAdvisory;
  advisoryRequested?: boolean;
}

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface ModelHubDownloadState {
  status: "idle" | "downloading" | "done" | "error" | "cancelled";
  pct: number;
  speedMbps?: number;
  downloadedBytes?: number;
  totalBytes?: number;
  currentFile?: string;
  error?: string;
}

export interface ModelHubModel {
  id: string;
  name: string;
  repoId: string;
  params: string;
  sizeGb: number;
  vramGb: number;
  description: string;
  tags: string[];
  color: string;
  requiresAuth?: boolean;
  installed?: boolean;
  active?: boolean;
  download?: ModelHubDownloadState;
}

export interface ModelHubCatalog {
  catalog: ModelHubModel[];
  permissions: { administrator: boolean; canDownload: boolean; canActivate: false };
  storage: { configured: boolean; available: boolean; path?: string; freeBytes?: number; message: string };
}

export interface MetricsSnapshot {
  tokensPerSecond: number;
  pendingRequests: number;
  gpuUtilPct: number;
  gpuMemUsedGb: number;
  gpuMemTotalGb: number;
  uptimeSeconds: number;
  totalRequestsServed: number;
  latencyKind?: "gateway24h" | "upstream" | "local";
  throughputKind?: "platform" | "estimated";
  avgLatencyMs: number;
  modelName: string;
  backendType: string;
  gatewayAvailable?: boolean;
  traffic?: TrafficSnapshot;
}

export interface TrafficWindowSnapshot {
  requests: number;
  successes: number;
  errors: number;
  rateLimited: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
}

export interface TrafficSeriesPoint {
  time: number;
  requests: number;
  errors: number;
  p50LatencyMs: number;
}

export interface ModelTrafficSnapshot {
  id: string;
  backendId: string;
  displayName: string;
  hardware: string;
  activeRequests: number;
  activeKeys: number;
  totalRequests: number;
  totalSuccesses: number;
  lastRequestAt: number | null;
  lastSuccessAt: number | null;
  windows: TrafficSnapshot["windows"];
  series: TrafficSeriesPoint[];
}

export interface WorkloadTrafficSnapshot {
  id: "interactive" | "reindex";
  totalRequests: number;
  totalSuccesses: number;
  totalItems: number;
  averageAdmissionWaitMs: number;
  windows: TrafficSnapshot["windows"];
  series: TrafficSeriesPoint[];
}

export interface TrafficSnapshot {
  generatedAt: number;
  retentionDays: number;
  activeRequests: number;
  activeKeys: number;
  configuredConcurrency: number;
  engineMaxSequences: number;
  totalRequests: number;
  totalSuccesses: number;
  windows: {
    "1m": TrafficWindowSnapshot;
    "5m": TrafficWindowSnapshot;
    "1h": TrafficWindowSnapshot;
    "24h": TrafficWindowSnapshot;
  };
  series: TrafficSeriesPoint[];
  models: ModelTrafficSnapshot[];
  workloads: WorkloadTrafficSnapshot[];
}

export type ServiceProbeStatus = "checking" | "online" | "offline";

export interface AppConfig {
  brandName: string;
  brandLogo: string | null;
  accentColor: string;
  baseUrl: string;
  searchEnabled: boolean;
}

export interface LocalServiceStatus {
  baseUrl: string;
  isLocalTarget: boolean;
  gatewayReachable: boolean;
  inferenceReady: boolean;
  currentModel: string | null;
  desiredModel: string;
  recommendedAction: "none" | "start" | "restart" | "external";
  managedRestartAvailable: boolean;
  backendLogFile: string;
  frontendLogFile: string;
}
