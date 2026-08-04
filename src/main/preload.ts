import { contextBridge, ipcRenderer } from "electron";
import type { AgentLimitApi, AppSettings, AppViewState, ProjectConfig, RunRecord } from "../shared/types";

const api: AgentLimitApi = {
  getState: () => ipcRenderer.invoke("state:get") as Promise<AppViewState>,
  refreshQuotas: () => ipcRenderer.invoke("quota:refresh") as Promise<void>,
  updateSettings: (patch: Partial<AppSettings>) =>
    ipcRenderer.invoke("settings:update", patch) as Promise<AppViewState>,
  saveProject: (project: ProjectConfig) =>
    ipcRenderer.invoke("project:save", project) as Promise<AppViewState>,
  deleteProject: (projectId: string) =>
    ipcRenderer.invoke("project:delete", projectId) as Promise<AppViewState>,
  runAction: (projectId: string, actionId: string) =>
    ipcRenderer.invoke("action:run", projectId, actionId) as Promise<RunRecord>,
  stopRun: (runId: string) => ipcRenderer.invoke("action:stop", runId) as Promise<void>,
  installClaudeBridge: () => ipcRenderer.invoke("claude-bridge:install") as Promise<AppViewState>,
  uninstallClaudeBridge: () => ipcRenderer.invoke("claude-bridge:uninstall") as Promise<AppViewState>,
  selectDirectory: (defaultPath?: string) =>
    ipcRenderer.invoke("dialog:directory", defaultPath) as Promise<string | null>,
  showUserData: () => ipcRenderer.invoke("app:show-user-data") as Promise<void>,
  setWidgetVisible: (visible: boolean) => ipcRenderer.invoke("widget:visible", visible) as Promise<void>,
  openMainWindow: () => ipcRenderer.invoke("window:main") as Promise<void>,
  quitApp: () => ipcRenderer.invoke("app:quit") as Promise<void>,
  subscribe: (listener: (state: AppViewState) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: AppViewState) => listener(state);
    ipcRenderer.on("state:changed", handler);
    return () => ipcRenderer.removeListener("state:changed", handler);
  }
};

contextBridge.exposeInMainWorld("agentLimit", api);

// Only the widget window uses this; it reports its measured content height so the
// frameless window can shrink-wrap around whatever is currently rendered.
contextBridge.exposeInMainWorld("agentLimitWidget", {
  setHeight: (height: number) => ipcRenderer.invoke("widget:height", height) as Promise<void>
});
