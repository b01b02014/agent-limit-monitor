# Agent Limit Monitor

[繁體中文](#繁體中文) | [English](#english)

A privacy-first desktop monitor for Codex, Claude Code, and Antigravity quotas. It shows remaining limits and reset times, adds project-specific Continue, Resend, Loop, and custom action buttons, and can safely resume a project after a quota reset.

> Status: early preview. Codex and Claude use documented local interfaces. The Antigravity collector is experimental because its IDE-local interface is not a public compatibility contract.

[Download the latest Windows release](https://github.com/b01b02014/agent-limit-monitor/releases/latest)

| English, light | 繁體中文、深色 |
| --- | --- |
| ![English light overview](docs/screenshots/overview-light.png) | ![Traditional Chinese dark overview](docs/screenshots/overview-zh-dark.png) |

## English

### What it does

- Shows Codex 5-hour and weekly usage windows.
- Shows Claude Code 5-hour and weekly usage windows through an optional status-line bridge.
- Shows separate Antigravity Gemini and Claude + GPT pools while the Antigravity IDE is open.
- Runs Continue, Resend, Loop, or custom prompts in the selected project directory.
- Optionally schedules one action after a reported reset time, with delay, grace window, and duplicate protection.
- Supports English, Traditional Chinese, light mode, dark mode, tray mode, and launch at sign-in.

### Privacy and safety

The app never copies or stores OAuth tokens, cookies, API keys, or the Antigravity CSRF token. Configuration, project paths, saved prompts, quota cache, and the last 40 KB of each action's output stay in the Electron user-data directory on your device.

Automatic actions are off by default. Prompts are passed through stdin or as a single process argument, never interpolated into a shell command. A reset timestamp can trigger only once. Existing Claude status-line configuration is backed up, chained, and restored on uninstall.

### Quota sources

| Agent | Source | Notes |
| --- | --- | --- |
| Codex | Official `codex app-server` JSON-RPC method `account/rateLimits/read` | Requires Codex CLI sign-in |
| Claude Code | Official status-line input fields `rate_limits.five_hour` and `rate_limits.seven_day` | One-click local bridge; complete one Claude response after installing |
| Antigravity | Local IDE language-server `GetUserStatus` response | Experimental; IDE must be open; polls no faster than every 90 seconds |

This app reports what each local client exposes. Plans, model pools, field names, and reset policies can change upstream. A missing value is shown as Not reported instead of being estimated.

### Install for development

Requirements: Node.js 20 or later, npm, and at least one supported agent CLI.

```powershell
git clone https://github.com/b01b02014/agent-limit-monitor.git
cd agent-limit-monitor
npm install
npm run dev
```

Build and test:

```powershell
npm run lint:visible-copy
npm run typecheck
npm test
npm run test:e2e
npm run dist:win
```

Windows installers and a portable executable are written to `release/`.

### Configure a project

1. Open Projects and select Add project.
2. Choose the agent and the project directory.
3. Optionally enter a session or conversation ID. Leave it empty to resume the most recent one for that CLI.
4. Edit the built-in buttons or add a custom bilingual action.
5. To enable automatic resume, select a quota window and action, then review the delay and grace period.

The app invokes the native resume behavior of each CLI:

- Codex: `codex exec resume`
- Claude Code: `claude --continue` or `claude --resume`
- Antigravity: `agy -c` or `agy --conversation`

### Limitations

- A provider may stop exposing a field or change its local protocol. The app keeps the last valid snapshot and labels it Cached.
- Antigravity groups all detected Gemini models into one pool and all Claude/GPT models into another. It displays the most restrictive remaining value in each pool.
- Background reset actions require the app to remain running, usually in the system tray.
- Resumed agents can modify project files and use tools with the permissions already granted to that CLI. Review custom prompts before enabling automation.

## 繁體中文

Agent Limit Monitor 是一個重視隱私的桌面額度監控器，可顯示 Codex、Claude Code 與 Antigravity 的剩餘額度和重置時間，也能為不同專案建立「繼續」、「重送」、「循環」及自訂按鈕，並在額度重置後安全地讓專案接著跑。

### 功能

- 顯示 Codex 的 5 小時與每週額度。
- 透過可選的 status-line 橋接顯示 Claude Code 的 5 小時與每週額度。
- Antigravity IDE 開啟時，分開顯示 Gemini 額度池與 Claude + GPT 額度池。
- 在指定專案資料夾執行 Continue、Resend、Loop 或自訂 prompt。
- 可選擇在重置時間後自動執行一次，支援延遲、補執行期限與防重複機制。
- 支援英文、繁體中文、淺色、深色、系統匣背景執行及登入時啟動。

### 隱私與安全

本程式不會複製或儲存 OAuth token、cookie、API key 或 Antigravity CSRF token。設定、專案路徑、已儲存的 prompt、額度快取與每次動作最後 40 KB 的輸出，只保留在你裝置上的 Electron user-data 資料夾。

自動執行預設關閉。Prompt 會透過 stdin 或單一 process argument 傳入，不會插入 shell 命令。同一個 reset timestamp 只會觸發一次。安裝 Claude bridge 時會備份並串接原本的 status line，移除時會還原。

### 額度來源

| Agent | 來源 | 說明 |
| --- | --- | --- |
| Codex | 官方 `codex app-server` JSON-RPC 方法 `account/rateLimits/read` | 需要先登入 Codex CLI |
| Claude Code | 官方 status-line 輸入的 `rate_limits.five_hour` 與 `rate_limits.seven_day` | 一鍵安裝本機橋接後，完成一次 Claude 回覆即可取得資料 |
| Antigravity | IDE 本機 language-server 的 `GetUserStatus` 回覆 | 實驗性；IDE 必須開啟；最快每 90 秒輪詢一次 |

本程式只呈現各本機 client 實際回報的資料，不會自行估算缺少的值。上游方案、模型池、欄位及重置規則仍可能改變。

### 開發與打包

需要 Node.js 20 以上、npm，以及至少一個支援的 agent CLI。

```powershell
git clone https://github.com/b01b02014/agent-limit-monitor.git
cd agent-limit-monitor
npm install
npm run dev
```

```powershell
npm run lint:visible-copy
npm run typecheck
npm test
npm run test:e2e
npm run dist:win
```

Windows 安裝檔與 portable 執行檔會產生在 `release/`。

### 設定專案

1. 開啟「專案」，選擇「新增專案」。
2. 選擇 agent 與專案資料夾。
3. 可選填 session 或 conversation ID；留白時會使用該 CLI 最近的 session。
4. 編輯內建按鈕，或新增自訂的中英文動作。
5. 如要自動繼續，請選擇額度視窗與動作，再確認延遲和補執行期限。

### 限制

- 上游可能停止回報欄位或改變本機協定；此時程式會保留最後有效值並標示為「快取」。
- Antigravity 會將偵測到的 Gemini 模型歸為一池，Claude/GPT 模型歸為另一池，並顯示各池最嚴格的剩餘值。
- 重置後自動執行需要程式保持運作，通常是在系統匣中背景執行。
- Agent 仍可依各 CLI 已有的權限修改專案檔案或使用工具。啟用自動化前，請先檢查自訂 prompt。

## Contributing

Bug reports and focused pull requests are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md), and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

[MIT](LICENSE)
