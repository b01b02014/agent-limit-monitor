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
import { WidgetWindow } from "./widget-window";

let mainWindow: BrowserWindow | null = null;
let widget: WidgetWindow | null = null;
let tray: Tray | null = null;
let controller: AppController | null = null;
let isQuitting = false;
let blockerId: number | null = null;
let currentSettings: AppSettings = { ...DEFAULT_SETTINGS };
let traySignature: string | null = null;

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) app.quit();

if (process.env.AGENT_LIMIT_MONITOR_E2E_USER_DATA) {
  app.setPath("userData", process.env.AGENT_LIMIT_MONITOR_E2E_USER_DATA);
}

app.on("second-instance", () => {
  if (currentSettings.widgetEnabled) widget?.show(currentSettings);
  if (!currentSettings.widgetOnly || !currentSettings.widgetEnabled) showWindow();
});

void app.whenReady().then(async () => {
  app.setAppUserModelId("dev.agentlimit.monitor");
  const store = new AppStore(app.getPath("userData"));
  await store.initialize();
  const e2e = process.env.AGENT_LIMIT_MONITOR_E2E === "1";
  if (e2e) {
    // Keep both surfaces on screen so the end to end run can drive either one.
    await store.update((draft) => {
      draft.settings.widgetEnabled = true;
      draft.settings.widgetOnly = false;
      draft.settings.widgetAlwaysOnTop = false;
    });
  }
  const bridgeSource = app.isPackaged
    ? path.join(process.resourcesPath, "bridges", "claude-statusline-bridge.cjs")
    : path.join(app.getAppPath(), "resources", "claude-statusline-bridge.cjs");
  const bridge = new ClaudeBridgeManager(store, bridgeSource);
  controller = new AppController(store, bridge, {
    appVersion: app.getVersion(),
    e2e,
    onSettingsChanged: (settings) => applySettings(settings),
    onAutomationRun: (projectName) => showAutomationNotification(projectName, store.get().settings)
  });

  const settings = store.get().settings;
  currentSettings = settings;
  widget = new WidgetWindow({
    appPath: app.getAppPath(),
    preloadPath: path.join(__dirname, "preload.js"),
    devServerUrl: process.env.VITE_DEV_SERVER_URL ?? null,
    onBoundsChanged: (bounds) => {
      void controller?.updateSettings({ widgetBounds: bounds });
    },
    onVisibilityChanged: () => undefined
  });

  // Registered before any window loads so an early state:get from a renderer cannot race it.
  registerIpc(store);
  const widgetOnlyStart = settings.widgetEnabled && settings.widgetOnly;
  createWindow({ showOnReady: !widgetOnlyStart });
  if (settings.widgetEnabled) widget.show(settings);
  createTray(settings);
  controller.on("state", () => void publishState(store.get().settings));
  await controller.initialize();
  applySettings(store.get().settings);

  app.on("activate", () => {
    if (!mainWindow) createWindow({ showOnReady: true });
    showWindow();
  });
});

app.on("before-quit", () => {
  isQuitting = true;
  controller?.dispose();
  widget?.destroy();
  widget = null;
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin" && !currentSettings.keepInTray) app.quit();
});

function createWindow(options: { showOnReady: boolean }): void {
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
  mainWindow.once("ready-to-show", () => {
    if (options.showOnReady) mainWindow?.show();
  });
  mainWindow.on("close", (event) => {
    if (isQuitting) return;
    if (currentSettings.keepInTray || currentSettings.widgetEnabled) {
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
  const widgetVisible = widget?.isVisible ?? false;
  const signature = `${settings.locale}|${settings.widgetEnabled}|${widgetVisible}`;
  if (tray && traySignature === signature) return;
  const zh = settings.locale === "zh-TW";
  if (!tray) {
    const iconPath = path.join(app.getAppPath(), "build", "icon.png");
    const image = nativeImage.createFromPath(iconPath).resize({ width: 18, height: 18 });
    tray = new Tray(image);
    tray.on("double-click", () => showWindow());
  }
  traySignature = signature;
  tray.setToolTip("Agent Limit Monitor");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: widgetVisible ? (zh ? "隱藏桌面懸浮窗" : "Hide desktop widget") : zh ? "顯示桌面懸浮窗" : "Show desktop widget",
        click: () => setWidgetVisible(!widgetVisible)
      },
      {
        label: zh ? "開啟完整視窗" : "Open full window",
        click: () => showWindow()
      },
      {
        label: zh ? "重新整理額度" : "Refresh limits",
        click: () => void controller?.refreshQuotas()
      },
      { type: "separator" },
      {
        label: zh ? "結束" : "Quit",
        click: () => {
          isQuitting = true;
          app.quit();
        }
      }
    ])
  );
}

function setWidgetVisible(visible: boolean): void {
  if (!widget) return;
  if (visible) {
    if (!currentSettings.widgetEnabled) {
      void controller?.updateSettings({ widgetEnabled: true });
      return;
    }
    widget.show(currentSettings);
  } else {
    widget.hide();
  }
  createTray(currentSettings);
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
  ipcMain.handle("widget:visible", (_event, visible: boolean) => setWidgetVisible(visible));
  ipcMain.handle("widget:height", (_event, height: number) => widget?.setContentHeight(Number(height)));
  ipcMain.handle("window:main", () => showWindow());
  ipcMain.handle("app:quit", () => {
    isQuitting = true;
    app.quit();
  });
}

async function publishState(settings: AppSettings): Promise<void> {
  const state = await requireController().getState();
  mainWindow?.webContents.send("state:changed", state);
  widget?.publish(state);
  createTray(settings);
  updatePowerBlocker(state.settings.preventSleepWhileRunning && requireController().activeRunCount > 0);
}

function applySettings(settings: AppSettings): void {
  const previous = currentSettings;
  currentSettings = settings;
  if (app.isPackaged) {
    app.setLoginItemSettings({ openAtLogin: settings.launchAtLogin });
  }
  if (widget) {
    if (!settings.widgetEnabled) widget.destroy();
    else if (!previous.widgetEnabled) widget.show(settings);
    else widget.applySettings(settings);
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
  if (!mainWindow) createWindow({ showOnReady: true });
  if (mainWindow?.isMinimized()) mainWindow.restore();
  mainWindow?.show();
  mainWindow?.focus();
}

function requireController(): AppController {
  if (!controller) throw new Error("Application is still starting.");
  return controller;
}
