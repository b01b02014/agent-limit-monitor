import { Badge, Button } from "@fluentui/react-components";
import { Dismiss20Regular, History20Regular } from "@fluentui/react-icons";
import type { Locale, RunRecord, RunStatus } from "../../shared/types";
import { localeTag, translate } from "../i18n";

interface ActivityViewProps {
  runs: RunRecord[];
  locale: Locale;
  onStop: (runId: string) => void;
}

export function ActivityView({ runs, locale, onStop }: ActivityViewProps) {
  const t = (key: string) => translate(locale, key);
  return (
    <div className="view-stack">
      <header className="view-header">
        <div>
          <p className="eyebrow">{t("activity")}</p>
          <h1>{t("activityTitle")}</h1>
          <p>{t("activitySubtitle")}</p>
        </div>
      </header>

      {runs.length === 0 ? (
        <div className="empty-state">
          <span className="empty-state__icon"><History20Regular /></span>
          <h2>{t("noActivity")}</h2>
        </div>
      ) : (
        <div className="activity-list">
          {runs.map((run) => (
            <article className="activity-item" key={run.id}>
              <header className="activity-item__header">
                <div className={`status-dot status-dot--${run.status}`} aria-hidden />
                <div>
                  <h2>{run.projectName}</h2>
                  <p>
                    {agentName(run.agent)} · {run.actionLabel[locale]} · {t(run.trigger === "reset" ? "resetTrigger" : "manual")}
                  </p>
                </div>
                <div className="activity-item__status">
                  <Badge appearance="tint" color={statusColor(run.status)}>{t(run.status)}</Badge>
                  {run.status === "running" || run.status === "queued" ? (
                    <Button icon={<Dismiss20Regular />} onClick={() => onStop(run.id)}>{t("stop")}</Button>
                  ) : null}
                </div>
              </header>
              <div className="activity-item__meta">
                <time dateTime={run.startedAt}>{formatDate(run.startedAt, locale)}</time>
                {run.exitCode !== null ? <span>{t("exitCode")}: {run.exitCode}</span> : null}
              </div>
              {run.error ? <p className="activity-item__error">{run.error}</p> : null}
              {run.outputTail ? (
                <details className="output-details">
                  <summary>{t("output")}</summary>
                  <pre>{run.outputTail}</pre>
                </details>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

function statusColor(status: RunStatus): "success" | "danger" | "informative" | "warning" | "subtle" {
  if (status === "succeeded") return "success";
  if (status === "failed") return "danger";
  if (status === "running") return "informative";
  if (status === "queued") return "warning";
  return "subtle";
}

function formatDate(value: string, locale: Locale): string {
  return new Intl.DateTimeFormat(localeTag(locale), {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(value));
}

function agentName(agent: RunRecord["agent"]): string {
  if (agent === "claude") return "Claude Code";
  if (agent === "antigravity") return "Antigravity";
  return "Codex";
}
