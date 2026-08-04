# Architecture

Agent Limit Monitor is an Electron application with four trust zones:

1. The sandboxed renderers display state and send typed IPC requests.
2. The preload exposes a narrow `agentLimit` API through `contextBridge`.
3. The main process owns configuration, local collectors, scheduling, notifications, and process launch.
4. Agent CLIs and IDE-local services remain external processes with their own authentication and permissions.

## Windows

Two renderer surfaces share one controller and one view state:

| Surface | Document | Role |
| --- | --- | --- |
| Full window | `index.html` | Overview, project editor, activity history, settings. Hidden rather than closed while the tray or the widget is active. |
| Desktop widget | `widget.html` | Frameless, transparent, always-on-top panel. Shows availability and runs the pinned project's actions. |

`AppController` emits one `state` event; `publishState` fans it out to both windows, so they can never disagree. The widget owns no state of its own: `buildWidgetView` in `src/shared/widget-view.ts` derives everything it renders from the same `AppViewState`, which keeps that derivation unit-testable without Electron.

The widget window has no frame, so the renderer measures its own content and reports the height back over `widget:height`; the main process resizes the window to match. Position changes are debounced and persisted as `settings.widgetBounds`, then clamped back onto a connected display at startup.

## Data flow

```text
Codex app-server -----------+
Claude status-line cache ---+--> normalized quota snapshots --> renderer
Antigravity localhost API --+

saved project action --> validated launch arguments --> agent CLI --> local output tail
reported reset time --> armed reset key --> delay and grace checks --> at-most-once action
```

## Persistence

The app writes one atomic JSON configuration file under Electron's user-data directory. It keeps up to 100 run records and at most 40 KB of output per run. Provider snapshots are cached so temporary collector failures can be labeled and displayed without inventing new values.

The Claude bridge stores a filtered quota cache containing capture time, CLI version, and rate-limit fields. It chains the user's previous status-line command and stores enough metadata to restore that configuration safely.

## Scheduler invariants

- Automation is disabled by default.
- A provider reset timestamp is persisted as an armed reset before it becomes due.
- Each armed timestamp can fire at most once.
- The action runs only after its delay and before the grace period expires.
- One project cannot have two active agent processes.
- A running process can be stopped, including its Windows child-process tree.
