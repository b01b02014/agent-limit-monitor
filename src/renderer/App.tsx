import { useEffect, useMemo, useState } from "react";
import {
  Button,
  FluentProvider,
  Toast,
  Toaster,
  ToastTitle,
  Tooltip,
  webDarkTheme,
  webLightTheme,
  useId,
  useToastController
} from "@fluentui/react-components";
import {
  AppsList20Filled,
  AppsList20Regular,
  Bot20Filled,
  Bot20Regular,
  DarkTheme20Regular,
  History20Filled,
  History20Regular,
  Settings20Filled,
  Settings20Regular
} from "@fluentui/react-icons";
import type {
  AppSettings,
  AppViewState,
  Locale,
  ProjectConfig,
  ThemeMode
} from "../shared/types";
import { ActivityView } from "./components/ActivityView";
import { OverviewView } from "./components/OverviewView";
import { ProjectDialog } from "./components/ProjectDialog";
import { ProjectsView } from "./components/ProjectsView";
import { SettingsView } from "./components/SettingsView";
import { translate } from "./i18n";

type ViewId = "overview" | "projects" | "activity" | "settings";

export default function App() {
  const [state, setState] = useState<AppViewState | null>(null);
  const [view, setView] = useState<ViewId>("overview");
  const [projectDialogOpen, setProjectDialogOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<ProjectConfig | null>(null);
  const [systemDark, setSystemDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
  const toasterId = useId("app-toaster");
  const { dispatchToast } = useToastController(toasterId);

  useEffect(() => {
    void window.agentLimit.getState().then(setState).catch((error) => notifyError(error));
    return window.agentLimit.subscribe(setState);
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemDark(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const locale = state?.settings.locale ?? "en";
  const t = (key: string) => translate(locale, key);
  const dark = state ? state.settings.theme === "dark" || (state.settings.theme === "system" && systemDark) : systemDark;

  const toast = (message: string, intent: "success" | "error" | "info" = "success") => {
    dispatchToast(<Toast><ToastTitle>{message}</ToastTitle></Toast>, { intent });
  };
  const notifyError = (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    dispatchToast(<Toast><ToastTitle>{`${translate(locale, "operationFailed")}: ${message}`}</ToastTitle></Toast>, { intent: "error" });
  };

  const updateSettings = async (patch: Partial<AppSettings>) => {
    try {
      setState(await window.agentLimit.updateSettings(patch));
    } catch (error) {
      notifyError(error);
    }
  };

  const openNewProject = () => {
    setEditingProject(null);
    setProjectDialogOpen(true);
  };

  const runProjectAction = async (project: ProjectConfig, actionId: string) => {
    const action = project.actions.find((item) => item.id === actionId);
    if (!action) return;
    if (action.confirmBeforeRun && !window.confirm(t("confirmRun"))) return;
    try {
      await window.agentLimit.runAction(project.id, actionId);
      toast(t("actionStarted"), "info");
    } catch (error) {
      notifyError(error);
    }
  };

  const content = useMemo(() => {
    if (!state) return <div className="loading-screen"><span className="brand-symbol">AL</span><p>{t("loading")}</p></div>;
    if (view === "projects") {
      return (
        <ProjectsView
          projects={state.projects}
          runs={state.runs}
          cli={state.cli}
          locale={locale}
          onAdd={openNewProject}
          onEdit={(project) => { setEditingProject(project); setProjectDialogOpen(true); }}
          onDelete={async (project) => {
            if (!window.confirm(t("confirmDelete"))) return;
            try { setState(await window.agentLimit.deleteProject(project.id)); } catch (error) { notifyError(error); }
          }}
          onRun={(project, actionId) => void runProjectAction(project, actionId)}
        />
      );
    }
    if (view === "activity") {
      return <ActivityView runs={state.runs} locale={locale} onStop={(id) => void window.agentLimit.stopRun(id).catch(notifyError)} />;
    }
    if (view === "settings") {
      return (
        <SettingsView
          settings={state.settings}
          cli={state.cli}
          bridge={state.claudeBridge}
          appVersion={state.appVersion}
          locale={locale}
          onChange={(patch) => void updateSettings(patch)}
          onInstallBridge={async () => {
            try { setState(await window.agentLimit.installClaudeBridge()); toast(t("bridgeInstalled")); } catch (error) { notifyError(error); }
          }}
          onUninstallBridge={async () => {
            try { setState(await window.agentLimit.uninstallClaudeBridge()); toast(t("bridgeRemoved")); } catch (error) { notifyError(error); }
          }}
          onOpenData={() => void window.agentLimit.showUserData()}
          onShowWidget={() => void window.agentLimit.setWidgetVisible(true)}
        />
      );
    }
    return (
      <OverviewView
        providers={state.providers}
        projects={state.projects}
        runs={state.runs}
        cli={state.cli}
        locale={locale}
        refreshing={state.refreshing}
        onRefresh={async () => {
          try { await window.agentLimit.refreshQuotas(); toast(t("refreshComplete")); } catch (error) { notifyError(error); }
        }}
        onConnectClaude={async () => {
          try { setState(await window.agentLimit.installClaudeBridge()); toast(t("bridgeInstalled")); } catch (error) { notifyError(error); }
        }}
        onAddProject={openNewProject}
        onRun={(project, actionId) => void runProjectAction(project, actionId)}
      />
    );
  }, [state, view, locale, systemDark]);

  return (
    <FluentProvider theme={dark ? webDarkTheme : webLightTheme} className={dark ? "app-theme app-theme--dark" : "app-theme"}>
      <div className="app-shell">
        <aside className="sidebar">
          <div className="brand-block">
            <span className="brand-symbol">AL</span>
            <div><strong>Agent Limit</strong><span>Monitor</span></div>
          </div>
          <nav className="primary-nav" aria-label="Primary">
            <NavButton id="overview" active={view === "overview"} label={t("overview")} icon={<AppsList20Regular />} activeIcon={<AppsList20Filled />} onClick={setView} />
            <NavButton id="projects" active={view === "projects"} label={t("projects")} icon={<Bot20Regular />} activeIcon={<Bot20Filled />} onClick={setView} />
            <NavButton id="activity" active={view === "activity"} label={t("activity")} icon={<History20Regular />} activeIcon={<History20Filled />} onClick={setView} />
            <NavButton id="settings" active={view === "settings"} label={t("settings")} icon={<Settings20Regular />} activeIcon={<Settings20Filled />} onClick={setView} />
          </nav>
          <div className="sidebar__footer">
            <Tooltip content={dark ? t("lightTheme") : t("darkTheme")} relationship="label">
              <Button
                appearance="subtle"
                icon={<DarkTheme20Regular />}
                onClick={() => state && void updateSettings({ theme: dark ? "light" : "dark" })}
              />
            </Tooltip>
            <button className="language-toggle" onClick={() => state && void updateSettings({ locale: locale === "en" ? "zh-TW" : "en" })}>
              {locale === "en" ? "中文" : "EN"}
            </button>
          </div>
        </aside>
        <main className="main-content">{content}</main>
      </div>
      {state ? (
        <ProjectDialog
          open={projectDialogOpen}
          project={editingProject}
          providers={state.providers}
          locale={locale}
          onClose={() => setProjectDialogOpen(false)}
          onBrowse={(path) => window.agentLimit.selectDirectory(path)}
          onSave={async (project) => {
            try { setState(await window.agentLimit.saveProject(project)); toast(t("saved")); } catch (error) { notifyError(error); throw error; }
          }}
        />
      ) : null}
      <Toaster toasterId={toasterId} position="top-end" />
    </FluentProvider>
  );
}

function NavButton({ id, active, label, icon, activeIcon, onClick }: { id: ViewId; active: boolean; label: string; icon: React.ReactNode; activeIcon: React.ReactNode; onClick: (id: ViewId) => void }) {
  return (
    <button className={active ? "nav-button nav-button--active" : "nav-button"} aria-current={active ? "page" : undefined} onClick={() => onClick(id)}>
      <span>{active ? activeIcon : icon}</span><strong>{label}</strong>
    </button>
  );
}
