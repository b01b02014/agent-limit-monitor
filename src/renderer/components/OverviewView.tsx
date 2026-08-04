import { Button, Spinner } from "@fluentui/react-components";
import { Add20Regular, ArrowClockwise20Regular, Play20Filled } from "@fluentui/react-icons";
import type {
  AgentId,
  CliStatus,
  Locale,
  ProjectConfig,
  ProviderSnapshot,
  RunRecord
} from "../../shared/types";
import { translate } from "../i18n";
import { ProviderCard } from "./ProviderCard";

interface OverviewViewProps {
  providers: Record<AgentId, ProviderSnapshot>;
  projects: ProjectConfig[];
  runs: RunRecord[];
  cli: Record<AgentId, CliStatus>;
  locale: Locale;
  refreshing: boolean;
  onRefresh: () => void;
  onConnectClaude: () => void;
  onAddProject: () => void;
  onRun: (project: ProjectConfig, actionId: string) => void;
}

export function OverviewView({
  providers,
  projects,
  runs,
  cli,
  locale,
  refreshing,
  onRefresh,
  onConnectClaude,
  onAddProject,
  onRun
}: OverviewViewProps) {
  const t = (key: string) => translate(locale, key);
  return (
    <div className="view-stack">
      <header className="view-header">
        <div>
          <p className="eyebrow">{t("overview")}</p>
          <h1>{t("overviewTitle")}</h1>
          <p>{t("overviewSubtitle")}</p>
        </div>
        <Button
          appearance="secondary"
          icon={refreshing ? <Spinner size="tiny" /> : <ArrowClockwise20Regular />}
          disabled={refreshing}
          onClick={onRefresh}
        >
          {t(refreshing ? "refreshing" : "refresh")}
        </Button>
      </header>

      <div className="provider-grid">
        {(["codex", "claude", "antigravity"] as const).map((provider) => (
          <ProviderCard
            key={provider}
            snapshot={providers[provider]}
            locale={locale}
            onConnectClaude={onConnectClaude}
          />
        ))}
      </div>

      <section className="quick-panel" aria-labelledby="quick-resume-heading">
        <header className="quick-panel__header">
          <div>
            <h2 id="quick-resume-heading">{t("quickResume")}</h2>
            <p>{t("quickResumeSubtitle")}</p>
          </div>
          <Button appearance="subtle" icon={<Add20Regular />} onClick={onAddProject}>
            {t("addProject")}
          </Button>
        </header>
        {projects.length === 0 ? (
          <div className="quick-panel__empty">{t("noProjectsShort")}</div>
        ) : (
          <div className="quick-list">
            {projects.slice(0, 6).map((project) => {
              const active = runs.some(
                (run) => run.projectId === project.id && ["queued", "running"].includes(run.status)
              );
              return (
                <div className="quick-row" key={project.id}>
                  <div className={`agent-mark agent-mark--${project.agent}`} aria-hidden>
                    {project.agent === "codex" ? "X" : project.agent === "claude" ? "C" : "A"}
                  </div>
                  <div className="quick-row__identity">
                    <strong>{project.name}</strong>
                    <span>{project.cwd}</span>
                  </div>
                  <div className="quick-row__actions">
                    {project.actions.slice(0, 4).map((action, index) => (
                      <Button
                        key={action.id}
                        size="small"
                        appearance={index === 0 ? "primary" : "secondary"}
                        icon={index === 0 ? <Play20Filled /> : undefined}
                        disabled={active || !cli[project.agent].found}
                        onClick={() => onRun(project, action.id)}
                      >
                        {action.label[locale]}
                      </Button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
