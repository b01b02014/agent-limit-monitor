import { BrowserWindow, screen } from "electron";
import path from "node:path";
import type { AppSettings, AppViewState, WidgetBounds } from "../shared/types";

const MIN_HEIGHT = 130;
const MAX_HEIGHT = 900;
const COMPACT_WIDTH = 264;
const REGULAR_WIDTH = 300;

interface WidgetOptions {
  appPath: string;
  preloadPath: string;
  devServerUrl: string | null;
  onBoundsChanged: (bounds: WidgetBounds) => void;
  onVisibilityChanged: (visible: boolean) => void;
}

/**
 * Frameless always-on-top desktop widget. It renders the same view state as the
 * main window but stays out of the taskbar and the alt-tab list.
 */
export class WidgetWindow {
  private window: BrowserWindow | null = null;
  private lastState: AppViewState | null = null;
  private closingForQuit = false;
  private persistTimer: NodeJS.Timeout | null = null;

  constructor(private readonly options: WidgetOptions) {}

  get isVisible(): boolean {
    return Boolean(this.window && !this.window.isDestroyed() && this.window.isVisible());
  }

  show(settings: AppSettings): void {
    const window = this.ensure(settings);
    this.applySettings(settings);
    window.showInactive();
    this.options.onVisibilityChanged(true);
  }

  hide(): void {
    if (this.window && !this.window.isDestroyed()) this.window.hide();
    this.options.onVisibilityChanged(false);
  }

  toggle(settings: AppSettings): void {
    if (this.isVisible) this.hide();
    else this.show(settings);
  }

  /** Fully tears the window down so `window-all-closed` can fire again. */
  destroy(): void {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    const window = this.window;
    this.window = null;
    if (window && !window.isDestroyed()) {
      this.closingForQuit = true;
      window.destroy();
      this.closingForQuit = false;
    }
    this.options.onVisibilityChanged(false);
  }

  publish(state: AppViewState): void {
    this.lastState = state;
    if (this.window && !this.window.isDestroyed()) {
      this.window.webContents.send("state:changed", state);
    }
  }

  applySettings(settings: AppSettings): void {
    const window = this.window;
    if (!window || window.isDestroyed()) return;
    window.setAlwaysOnTop(settings.widgetAlwaysOnTop, "floating");
    window.setOpacity(clamp(settings.widgetOpacity, 0.35, 1));
    const width = settings.widgetCompact ? COMPACT_WIDTH : REGULAR_WIDTH;
    const size = window.getSize();
    const currentWidth = size[0] ?? width;
    const currentHeight = size[1] ?? settings.widgetBounds.height;
    if (currentWidth !== width) window.setSize(width, currentHeight, false);
  }

  /** Called by the renderer once it has measured its own content. */
  setContentHeight(height: number): void {
    const window = this.window;
    if (!window || window.isDestroyed()) return;
    const target = Math.round(clamp(height, MIN_HEIGHT, MAX_HEIGHT));
    const size = window.getSize();
    const width = size[0] ?? REGULAR_WIDTH;
    const currentHeight = size[1] ?? target;
    if (Math.abs(currentHeight - target) <= 1) return;
    window.setSize(width, target, false);
    this.schedulePersist();
  }

  private ensure(settings: AppSettings): BrowserWindow {
    if (this.window && !this.window.isDestroyed()) return this.window;
    const width = settings.widgetCompact ? COMPACT_WIDTH : REGULAR_WIDTH;
    const height = clamp(settings.widgetBounds.height, MIN_HEIGHT, MAX_HEIGHT);
    const position = resolvePosition(settings.widgetBounds, width, height);

    const window = new BrowserWindow({
      width,
      height,
      x: position.x,
      y: position.y,
      frame: false,
      transparent: true,
      backgroundColor: "#00000000",
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hasShadow: false,
      show: false,
      title: "Agent Limit Monitor widget",
      webPreferences: {
        preload: this.options.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });

    window.setAlwaysOnTop(settings.widgetAlwaysOnTop, "floating");
    window.setOpacity(clamp(settings.widgetOpacity, 0.35, 1));
    window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    window.on("moved", () => this.schedulePersist());
    window.on("resized", () => this.schedulePersist());
    window.on("close", (event) => {
      if (this.closingForQuit) return;
      event.preventDefault();
      this.hide();
    });
    window.on("closed", () => {
      this.window = null;
    });
    window.webContents.on("did-finish-load", () => {
      if (this.lastState) window.webContents.send("state:changed", this.lastState);
    });

    if (this.options.devServerUrl) {
      void window.loadURL(new URL("widget.html", this.options.devServerUrl).toString());
    } else {
      void window.loadFile(path.join(this.options.appPath, "dist-renderer", "widget.html"));
    }

    this.window = window;
    return window;
  }

  private schedulePersist(): void {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      const window = this.window;
      if (!window || window.isDestroyed()) return;
      const bounds = window.getBounds();
      this.options.onBoundsChanged({
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height
      });
    }, 600);
  }
}

function resolvePosition(bounds: WidgetBounds, width: number, height: number): { x: number; y: number } {
  const target = screen.getDisplayNearestPoint(
    bounds.x !== null && bounds.y !== null ? { x: bounds.x, y: bounds.y } : screen.getCursorScreenPoint()
  ).workArea;

  if (bounds.x === null || bounds.y === null) {
    return {
      x: Math.round(target.x + target.width - width - 24),
      y: Math.round(target.y + 24)
    };
  }
  return {
    x: Math.round(clamp(bounds.x, target.x, target.x + target.width - width)),
    y: Math.round(clamp(bounds.y, target.y, target.y + target.height - height))
  };
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}
