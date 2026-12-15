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

export interface EvoScientistSearchStatus {
  enabled: boolean;
  attempted: boolean;
  mode: "disabled" | "workstation-context";
  query: string;
  results: SearchResult[];
}

export interface EvoScientistWorkspaceOption {
  id: string;
  name: string;
  path: string;
  description: string;
}

export interface EvoScientistSessionSummary {
  threadId: string;
  updatedAt: string | null;
  workspaceDir: string;
  model: string;
  messageCount: number;
  preview: string;
}

export interface EvoScientistThreadMetadata {
  workspaceDir: string;
  model: string;
  updatedAt: string | null;
}

export interface EvoScientistConfigEntry {
  key: string;
  value: string;
  sensitive: boolean;
  hasValue: boolean;
}

export interface EvoScientistConfigSnapshot {
  path: string;
  entries: EvoScientistConfigEntry[];
}

export interface EvoScientistSkillEntry {
  name: string;
  description: string;
  path: string;
  source: "user" | "system";
  tags: string[];
}

export interface EvoScientistMcpServer {
  name: string;
  transport: string;
  command?: string;
  args?: string[];
  url?: string;
  tools: string[];
  exposeTo: string[];
  envKeys: string[];
  headerKeys: string[];
}

export interface EvoScientistChannelWorkerStatus {
  running: boolean;
  pid: number | null;
  healthPort: number | null;
  healthUrl: string | null;
  startedAt: string | null;
  workspaceDir: string | null;
  model: string | null;
  configuredChannels: string[];
  runtime?: Record<string, unknown> | null;
  logFile?: string | null;
}

export interface EvoScientistChannelsSnapshot {
  available: string[];
  configured: string[];
  sendThinking: boolean;
  sharedWebhookPort: number;
  worker: EvoScientistChannelWorkerStatus;
}

export interface EvoScientistAdminSnapshot {
  config: EvoScientistConfigSnapshot;
  skills: EvoScientistSkillEntry[];
  mcpServers: EvoScientistMcpServer[];
  channels: EvoScientistChannelsSnapshot;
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

export interface EvoScientistIntegrationStatus {
  provider: "custom-openai";
  baseUrl: string;
  apiKeyMode: "custom" | "inherited" | "not-required";
  configuredModel: string;
  resolvedModel: string | null;
  workdir: string;
  pythonBin: string | null;
  unavailableReason?: "python" | "command" | "imports" | "backend" | "model";
  commandMode: "binary" | "python-module" | "unavailable";
  searchEnabled: boolean;
  searchMode: "disabled" | "workstation-context";
  backendReachable: boolean;
  ready: boolean;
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
  evoScientist: EvoScientistIntegrationStatus;
}
