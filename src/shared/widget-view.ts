import type {
  AgentId,
  AppSettings,
  AppViewState,
  LocalizedText,
  ProjectConfig,
  ProviderSnapshot,
  ProviderStatus,
  QuotaWindow,
  RunRecord
} from "./types";

export type Availability = "available" | "limited" | "blocked" | "unknown";

export interface WidgetWindowView {
  id: string;
  label: LocalizedText;
  remainingPercent: number | null;
  resetsAt: string | null;
  status: ProviderStatus;
}

export interface WidgetProviderView {
  provider: AgentId;
  displayName: string;
  status: ProviderStatus;
  cliFound: boolean;
  windows: WidgetWindowView[];
  worstRemaining: number | null;
  nextResetAt: string | null;
  availability: Availability;
}

export interface WidgetAutomationView {
  enabled: boolean;
  windowLabel: LocalizedText | null;
  actionLabel: LocalizedText | null;
  dueAt: string | null;
  armed: boolean;
}

export interface WidgetProjectView {
  project: ProjectConfig;
  running: boolean;
  runningId: string | null;
  cliFound: boolean;
  automation: WidgetAutomationView;
}

export interface WidgetView {
  providers: WidgetProviderView[];
  project: WidgetProjectView | null;
  projectCount: number;
  refreshing: boolean;
  overall: Availability;
}

/** Remaining percentage at or below this counts as "nearly out". */
export const LIMITED_THRESHOLD = 15;

export function buildWidgetView(state: AppViewState): WidgetView {
  const settings = state.settings;
  const providers = selectedProviders(settings).map((provider) =>
    toProviderView(state.providers[provider], state.cli[provider]?.found ?? false)
  );
  const project = toProjectView(state, pickProject(state.projects, settings.widgetProjectId));
  return {
    providers,
    project,
    projectCount: state.projects.length,
    refreshing: state.refreshing,
    overall: worstAvailability(providers)
  };
}

function selectedProviders(settings: AppSettings): AgentId[] {
  const order: AgentId[] = ["codex", "claude", "antigravity"];
  const selected = order.filter((agent) => settings.widgetProviders.includes(agent));
  return selected.length > 0 ? selected : order;
}

function pickProject(projects: ProjectConfig[], preferredId: string | null): ProjectConfig | null {
  if (preferredId) {
    const match = projects.find((item) => item.id === preferredId);
    if (match) return match;
  }
  return projects[0] ?? null;
}

function toProviderView(snapshot: ProviderSnapshot, cliFound: boolean): WidgetProviderView {
  const windows: WidgetWindowView[] = snapshot.windows.map((window) => ({
    id: window.id,
    label: window.label,
    remainingPercent: window.remainingPercent,
    resetsAt: window.resetsAt,
    status: window.status
  }));
  const withData = snapshot.windows.filter(
    (window): window is QuotaWindow & { remainingPercent: number } => window.remainingPercent !== null
  );
  const tightest = [...withData].sort((a, b) => a.remainingPercent - b.remainingPercent)[0] ?? null;
  return {
    provider: snapshot.provider,
    displayName: snapshot.displayName,
    status: snapshot.status,
    cliFound,
    windows,
    worstRemaining: tightest?.remainingPercent ?? null,
    nextResetAt: tightest?.resetsAt ?? null,
    availability: toAvailability(tightest?.remainingPercent ?? null)
  };
}

export function toAvailability(remaining: number | null): Availability {
  if (remaining === null) return "unknown";
  if (remaining <= 0) return "blocked";
  if (remaining <= LIMITED_THRESHOLD) return "limited";
  return "available";
}

function worstAvailability(providers: WidgetProviderView[]): Availability {
  const rank: Record<Availability, number> = { blocked: 0, limited: 1, available: 2, unknown: 3 };
  const known = providers.filter((item) => item.availability !== "unknown");
  if (known.length === 0) return "unknown";
  return known.reduce<Availability>(
    (worst, item) => (rank[item.availability] < rank[worst] ? item.availability : worst),
    "available"
  );
}

function toProjectView(state: AppViewState, project: ProjectConfig | null): WidgetProjectView | null {
  if (!project) return null;
  const activeRun = state.runs.find(
    (run: RunRecord) => run.projectId === project.id && (run.status === "running" || run.status === "queued")
  );
  return {
    project,
    running: Boolean(activeRun),
    runningId: activeRun?.id ?? null,
    cliFound: state.cli[project.agent]?.found ?? false,
    automation: toAutomationView(state, project)
  };
}

function toAutomationView(state: AppViewState, project: ProjectConfig): WidgetAutomationView {
  const rule = project.automation;
  const window = rule.quotaWindowId
    ? Object.values(state.providers)
        .flatMap((provider) => provider.windows)
        .find((item) => item.id === rule.quotaWindowId) ?? null
    : null;
  const action = rule.actionId ? project.actions.find((item) => item.id === rule.actionId) ?? null : null;
  const resetAt = rule.armedResetAt ?? window?.resetsAt ?? null;
  const resetMs = resetAt ? Date.parse(resetAt) : Number.NaN;
  const dueAt =
    Number.isFinite(resetMs) && rule.lastFiredResetAt !== resetAt
      ? new Date(resetMs + Math.max(0, rule.delaySeconds) * 1_000).toISOString()
      : null;
  return {
    enabled: rule.enabled,
    windowLabel: window?.label ?? null,
    actionLabel: action?.label ?? null,
    dueAt: rule.enabled ? dueAt : null,
    armed: Boolean(rule.enabled && rule.armedResetAt)
  };
}
