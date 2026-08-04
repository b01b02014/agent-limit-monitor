export type Locale = "en" | "zh-TW";
export type ThemeMode = "system" | "light" | "dark";
export type AgentId = "codex" | "claude" | "antigravity";
export type ProviderStatus =
  | "live"
  | "cached"
  | "needs-setup"
  | "unavailable"
  | "unsupported"
  | "error";
export type RunStatus = "queued" | "running" | "succeeded" | "failed" | "stopped";

export interface LocalizedText {
  en: string;
  "zh-TW": string;
}

export interface QuotaWindow {
  id: string;
  provider: AgentId;
  label: LocalizedText;
  remainingPercent: number | null;
  usedPercent: number | null;
  resetsAt: string | null;
  windowMinutes: number | null;
  status: ProviderStatus;
  source: string;
  details?: string;
}

export interface ProviderSnapshot {
  provider: AgentId;
  displayName: string;
  status: ProviderStatus;
  checkedAt: string;
  lastLiveAt: string | null;
  source: string;
  plan: string | null;
  windows: QuotaWindow[];
  errorCode?: string;
  errorDetail?: string;
  experimental?: boolean;
}

export interface CliStatus {
  id: AgentId;
  found: boolean;
  executable: string | null;
  version: string | null;
}

export type ActionMode = "prompt" | "repeat-last";

export interface ProjectAction {
  id: string;
  label: LocalizedText;
  prompt: string;
  mode: ActionMode;
  confirmBeforeRun: boolean;
}

export interface AutomationRule {
  enabled: boolean;
  quotaWindowId: string | null;
  actionId: string | null;
  delaySeconds: number;
  graceSeconds: number;
  onlyIfRemainingAtOrBelow: number | null;
  armedResetAt: string | null;
  lastFiredResetAt: string | null;
}

export interface ProjectConfig {
  id: string;
  name: string;
  agent: AgentId;
  cwd: string;
  resumeTarget: string;
  actions: ProjectAction[];
  automation: AutomationRule;
  lastPrompt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RunRecord {
  id: string;
  projectId: string;
  projectName: string;
  agent: AgentId;
  actionId: string;
  actionLabel: LocalizedText;
  trigger: "manual" | "reset";
  status: RunStatus;
  startedAt: string;
  finishedAt: string | null;
  exitCode: number | null;
  outputTail: string;
  error: string | null;
  pid: number | null;
}

export interface WidgetBounds {
  x: number | null;
  y: number | null;
  width: number;
  height: number;
}

export interface AppSettings {
  locale: Locale;
  theme: ThemeMode;
  pollIntervalSeconds: number;
  keepInTray: boolean;
  launchAtLogin: boolean;
  preventSleepWhileRunning: boolean;
  notifyOnReset: boolean;
  widgetEnabled: boolean;
  widgetOnly: boolean;
  widgetAlwaysOnTop: boolean;
  widgetCompact: boolean;
  widgetOpacity: number;
  widgetProviders: AgentId[];
  widgetProjectId: string | null;
  widgetBounds: WidgetBounds;
}

export interface PersistedConfig {
  schemaVersion: 1;
  settings: AppSettings;
  projects: ProjectConfig[];
  runs: RunRecord[];
  cachedProviders: Partial<Record<AgentId, ProviderSnapshot>>;
  claudeBridge: {
    installed: boolean;
    installedCommand: string | null;
    originalStatusLine: unknown | null;
    installedAt: string | null;
  };
}

export interface ClaudeBridgeState {
  installed: boolean;
  settingsPath: string;
  cachePath: string;
  canInstall: boolean;
  issue: string | null;
}

/** A single provider window flattened for the desktop widget, with countdown state. */
export interface WidgetQuota {
  id: string;
  provider: AgentId;
  providerName: string;
  label: LocalizedText;
  remainingPercent: number | null;
  resetsAt: string | null;
  status: ProviderStatus;
}

export interface AppViewState {
  settings: AppSettings;
  providers: Record<AgentId, ProviderSnapshot>;
  cli: Record<AgentId, CliStatus>;
  projects: ProjectConfig[];
  runs: RunRecord[];
  claudeBridge: ClaudeBridgeState;
  refreshing: boolean;
  appVersion: string;
  platform: NodeJS.Platform;
}

export interface AgentLimitApi {
  getState(): Promise<AppViewState>;
  refreshQuotas(): Promise<void>;
  updateSettings(patch: Partial<AppSettings>): Promise<AppViewState>;
  saveProject(project: ProjectConfig): Promise<AppViewState>;
  deleteProject(projectId: string): Promise<AppViewState>;
  runAction(projectId: string, actionId: string): Promise<RunRecord>;
  stopRun(runId: string): Promise<void>;
  installClaudeBridge(): Promise<AppViewState>;
  uninstallClaudeBridge(): Promise<AppViewState>;
  selectDirectory(defaultPath?: string): Promise<string | null>;
  showUserData(): Promise<void>;
  setWidgetVisible(visible: boolean): Promise<void>;
  openMainWindow(): Promise<void>;
  quitApp(): Promise<void>;
  subscribe(listener: (state: AppViewState) => void): () => void;
}

export interface RpcErrorShape {
  code: number;
  message: string;
  data?: unknown;
}
