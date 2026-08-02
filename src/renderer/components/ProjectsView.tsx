import {
  Badge,
  Button,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  Tooltip
} from "@fluentui/react-components";
import {
  Add20Regular,
  Bot20Regular,
  Delete20Regular,
  Edit20Regular,
  MoreHorizontal20Regular,
  Play20Filled,
  Timer20Regular
} from "@fluentui/react-icons";
import type { CliStatus, Locale, ProjectConfig, RunRecord } from "../../shared/types";
import { translate } from "../i18n";

interface ProjectsViewProps {
  projects: ProjectConfig[];
  runs: RunRecord[];
  cli: Record<ProjectConfig["agent"], CliStatus>;
  locale: Locale;
  onAdd: () => void;
  onEdit: (project: ProjectConfig) => void;
  onDelete: (project: ProjectConfig) => void;
  onRun: (project: ProjectConfig, actionId: string) => void;
}

export function ProjectsView({
  projects,
  runs,
  cli,
  locale,
  onAdd,
  onEdit,
  onDelete,
  onRun
}: ProjectsViewProps) {
  const t = (key: string) => translate(locale, key);

  return (
    <div className="view-stack">
      <header className="view-header">
        <div>
          <p className="eyebrow">{t("projects")}</p>
          <h1>{t("projectsTitle")}</h1>
          <p>{t("projectsSubtitle")}</p>
        </div>
        <Button appearance="primary" icon={<Add20Regular />} onClick={onAdd}>
          {t("addProject")}
        </Button>
      </header>

      {projects.length === 0 ? (
        <div className="empty-state">
          <span className="empty-state__icon"><Bot20Regular /></span>
          <h2>{t("noProjectsShort")}</h2>
          <p>{t("projectsSubtitle")}</p>
          <Button appearance="primary" icon={<Add20Regular />} onClick={onAdd}>
            {t("addProject")}
          </Button>
        </div>
      ) : (
        <div className="project-grid">
          {projects.map((project) => {
            const active = runs.some(
              (run) => run.projectId === project.id && ["queued", "running"].includes(run.status)
            );
            const found = cli[project.agent].found;
            return (
              <article className="project-card" key={project.id}>
                <header className="project-card__header">
                  <div className={`agent-mark agent-mark--${project.agent}`} aria-hidden>
                    {agentInitial(project.agent)}
                  </div>
                  <div className="project-card__identity">
                    <h2>{project.name}</h2>
                    <span>{agentName(project.agent)}</span>
                  </div>
                  <Menu positioning="below-end">
                    <MenuTrigger disableButtonEnhancement>
                      <Tooltip content={t("providerDetails")} relationship="label">
                        <Button appearance="subtle" icon={<MoreHorizontal20Regular />} />
                      </Tooltip>
                    </MenuTrigger>
                    <MenuPopover>
                      <MenuList>
                        <MenuItem icon={<Edit20Regular />} onClick={() => onEdit(project)}>
                          {t("edit")}
                        </MenuItem>
                        <MenuItem icon={<Delete20Regular />} onClick={() => onDelete(project)}>
                          {t("delete")}
                        </MenuItem>
                      </MenuList>
                    </MenuPopover>
                  </Menu>
                </header>

                <p className="project-card__path" title={project.cwd}>{project.cwd}</p>

                <div className="project-card__badges">
                  {active ? <Badge color="informative">{t("active")}</Badge> : null}
                  <Badge
                    appearance="tint"
                    color={project.automation.enabled ? "success" : "subtle"}
                    icon={<Timer20Regular />}
                  >
                    {t("autoResume")}: {project.automation.enabled ? t("enabled") : t("disabled")}
                  </Badge>
                  {!found ? <Badge color="danger">{t("cliMissing")}</Badge> : null}
                </div>

                <div className="project-card__actions">
                  {project.actions.map((action, index) => (
                    <Button
                      key={action.id}
                      appearance={index === 0 ? "primary" : "secondary"}
                      icon={index === 0 ? <Play20Filled /> : undefined}
                      disabled={!found || active}
                      onClick={() => onRun(project, action.id)}
                    >
                      {action.label[locale]}
                    </Button>
                  ))}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function agentName(agent: ProjectConfig["agent"]): string {
  if (agent === "claude") return "Claude Code";
  if (agent === "antigravity") return "Antigravity";
  return "Codex";
}

function agentInitial(agent: ProjectConfig["agent"]): string {
  if (agent === "claude") return "C";
  if (agent === "antigravity") return "A";
  return "X";
}
