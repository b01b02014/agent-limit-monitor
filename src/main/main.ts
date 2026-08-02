import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  powerSaveBlocker,
  shell,
  Tray,
  type OpenDialogOptions
} from "electron";
import path from "node:path";
import { DEFAULT_SETTINGS } from "../shared/defaults";
import type { AppSettings, ProjectConfig } from "../shared/types";
import { ClaudeBridgeManager } from "./claude-bridge";
import { AppController } from "./controller";
import { AppStore } from "./store";

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let controller: AppController | null = null;
let isQuitting = false;
let blockerId: number | null = null;
let currentSettings: AppSettings = { ...DEFAULT_SETTINGS };
let trayLocale: AppSettings["locale"] | null = null;

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) app.quit();

if (process.env.AGENT_LIMIT_MONITOR_E2E_USER_DATA) {
  app.setPath("userData", process.env.AGENT_LIMIT_MONITOR_E2E_USER_DATA);
}

app.on("second-instance", () => showWindow());

void app.whenReady().then(async () => {
  app.setAppUserModelId("dev.agentlimit.monitor");
  const store = new AppStore(app.getPath("userData"));
  await store.initialize();
  const bridgeSource = app.isPackaged
    ? path.join(process.resourcesPath, "bridges", "claude-statusline-bridge.cjs")
    : path.join(app.getAppPath(), "resources", "claude-statusline-bridge.cjs");
  const bridge = new ClaudeBridgeManager(store, bridgeSource);
  controller = new AppController(store, bridge, {
    appVersion: app.getVersion(),
    e2e: process.env.AGENT_LIMIT_MONITOR_E2E === "1",
    onSettingsChanged: (settings) => applySettings(settings),
    onAutomationRun: (projectName) => showAutomationNotification(projectName, store.get().settings)
  });

  createWindow();
  createTray(store.get().settings);
  registerIpc(store);
  controller.on("state", () => void publishState(store.get().settings));
  await controller.initialize();
  applySettings(store.get().settings);

  app.on("activate", () => {
    if (!mainWindow) createWindow();
    showWindow();
  });
});

app.on("before-quit", () => {
  isQuitting = true;
  controller?.dispose();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin" && !currentSettings.keepInTray) app.quit();
});

function createWindow(): void {
  const iconPath = path.join(app.getAppPath(), "build", "icon.png");
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 860,
    minHeight: 620,
    show: false,
    backgroundColor: "#f5f5f5",
    icon: nativeImage.createFromPath(iconPath),
    title: "Agent Limit Monitor",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  Menu.setApplicationMenu(null);
  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.on("close", (event) => {
    if (isQuitting) return;
    if (currentSettings.keepInTray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) void mainWindow.loadURL(devUrl);
  else void mainWindow.loadFile(path.join(app.getAppPath(), "dist-renderer", "index.html"));
}

function createTray(settings: AppSettings): void {
  if (tray && trayLocale === settings.locale) return;
  tray?.destroy();
  const iconPath = path.join(app.getAppPath(), "build", "icon.png");
  const image = nativeImage.createFromPath(iconPath).resize({ width: 18, height: 18 });
  tray = new Tray(image);
  trayLocale = settings.locale;
  tray.setToolTip("Agent Limit Monitor");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: settings.locale === "zh-TW" ? "開啟監控器" : "Open monitor",
        click: () => showWindow()
      },
      {
        label: settings.locale === "zh-TW" ? "重新整理額度" : "Refresh limits",
        click: () => void controller?.refreshQuotas()
      },
      { type: "separator" },
      {
        label: settings.locale === "zh-TW" ? "結束" : "Quit",
        click: () => {
          isQuitting = true;
          app.quit();
        }
      }
    ])
  );
  tray.on("double-click", () => showWindow());
}

function registerIpc(store: AppStore): void {
  ipcMain.handle("state:get", () => requireController().getState());
  ipcMain.handle("quota:refresh", () => requireController().refreshQuotas());
  ipcMain.handle("settings:update", (_event, patch: Partial<AppSettings>) =>
    requireController().updateSettings(patch)
  );
  ipcMain.handle("project:save", (_event, project: ProjectConfig) =>
    requireController().saveProject(project)
  );
  ipcMain.handle("project:delete", (_event, projectId: string) =>
    requireController().deleteProject(projectId)
  );
  ipcMain.handle("action:run", (_event, projectId: string, actionId: string) =>
    requireController().runAction(projectId, actionId)
  );
  ipcMain.handle("action:stop", (_event, runId: string) => requireController().stopRun(runId));
  ipcMain.handle("claude-bridge:install", () => requireController().installClaudeBridge());
  ipcMain.handle("claude-bridge:uninstall", () => requireController().uninstallClaudeBridge());
  ipcMain.handle("dialog:directory", async (_event, defaultPath?: string) => {
    const options: OpenDialogOptions = {
      title: "Select project directory",
      defaultPath: defaultPath || undefined,
      properties: ["openDirectory", "createDirectory"]
    };
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options);
    return result.canceled ? null : result.filePaths[0] ?? null;
  });
  ipcMain.handle("app:show-user-data", () => shell.openPath(store.userDataPath));
}

async function publishState(settings: AppSettings): Promise<void> {
  const state = await requireController().getState();
  mainWindow?.webContents.send("state:changed", state);
  createTray(settings);
  updatePowerBlocker(state.settings.preventSleepWhileRunning && requireController().activeRunCount > 0);
}

function applySettings(settings: AppSettings): void {
  currentSettings = settings;
  if (app.isPackaged) {
    app.setLoginItemSettings({ openAtLogin: settings.launchAtLogin });
  }
  createTray(settings);
  updatePowerBlocker(settings.preventSleepWhileRunning && (controller?.activeRunCount ?? 0) > 0);
}

function updatePowerBlocker(shouldBlock: boolean): void {
  if (shouldBlock && blockerId === null) blockerId = powerSaveBlocker.start("prevent-app-suspension");
  if (!shouldBlock && blockerId !== null) {
    if (powerSaveBlocker.isStarted(blockerId)) powerSaveBlocker.stop(blockerId);
    blockerId = null;
  }
}

function showAutomationNotification(projectName: string, settings: AppSettings): void {
  if (!settings.notifyOnReset || !Notification.isSupported()) return;
  const zh = settings.locale === "zh-TW";
  new Notification({
    title: zh ? "額度已重置" : "Limit reset detected",
    body: zh ? `已自動繼續 ${projectName}` : `Automatically resumed ${projectName}`
  }).show();
}

function showWindow(): void {
  if (!mainWindow) createWindow();
  if (mainWindow?.isMinimized()) mainWindow.restore();
  mainWindow?.show();
  mainWindow?.focus();
}

function requireController(): AppController {
  if (!controller) throw new Error("Application is still starting.");
  return controller;
}
