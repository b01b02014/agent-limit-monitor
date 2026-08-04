# Changelog

## 0.2.0

The monitor now lives on your desktop instead of in a full application window.

### Highlights

- New always-on-top desktop widget. It shows a live availability dot, the remaining percentage of every quota window, and a ticking countdown to the next reset. Drag it anywhere; the position is remembered per display.
- The app starts with the widget only. The full window is still there, one click away from the tray.
- Manual or automatic start from the widget. Action buttons run the pinned project immediately, and when reset-time automation is armed the widget shows `ARMED` plus the countdown to the automatic start.
- New Goal action alongside Continue, Resend, and Loop. Loop now uses the `/loop` slash command only for Claude Code and an explicit instruction for the other agents. Projects saved by 0.1.0 pick up the Goal action on first launch.
- Widget preferences in Settings: show or hide, start with the widget only, always on top, compact layout, opacity, and which agents appear.
- Tray menu gained a widget toggle and a dedicated entry for the full window.

### Verified in this release

- Claude Code 5-hour and weekly windows are read from the documented status-line fields `rate_limits.five_hour` and `rate_limits.seven_day`, end to end through the bridge script and into the snapshot.
- Codex 5-hour and weekly windows are read from the official `codex app-server` method `account/rateLimits/read`, including the case where the account reports only a weekly window.
- Continue, Resend, Goal, Loop, and custom actions each build the correct CLI invocation per agent, and prompts are never placed on a shell command line.

### Fixes

- Automation defaults are restored from the real defaults on load. The previous lookup always resolved to undefined, so a project saved without a field kept it undefined.
- Widget opacity, agent selection, and window bounds are clamped when the configuration is read.
- Release builds no longer publish twice. Artifact names are now hyphenated at build time, so the local file and the published asset match.

### 繁體中文

這個版本把監控器從「一個大視窗的 app」改成「常駐桌面的小懸浮窗」。

- 全新桌面懸浮窗：常駐最上層，顯示可用狀態燈號、各額度視窗剩餘百分比與距離重置的倒數。可自由拖曳，位置會依螢幕記住。
- 啟動時只開懸浮窗，完整視窗仍然保留，可從系統匣或懸浮窗按鈕開啟。
- 懸浮窗可手動或自動開始：動作按鈕會立即執行；啟用自動繼續時會顯示「待命中」與自動開始倒數。
- 新增「目標」動作，與「繼續」、「重送」、「循環」並列。「循環」只在 Claude Code 使用 `/loop`，其他 agent 改用明確指示。0.1.0 建立的專案會在首次啟動時自動補上「目標」按鈕。
- 設定中新增懸浮窗選項：顯示與否、只開懸浮窗、是否置頂、精簡排版、透明度，以及要顯示哪些 agent。
- 系統匣選單新增懸浮窗開關與完整視窗入口。

請用 `SHA256SUMS.txt` 驗證下載的執行檔。

## 0.1.0

First public preview of the bilingual Windows desktop monitor for Codex, Claude Code, and Antigravity.

- Codex 5-hour and weekly quota windows through the official app-server interface.
- Claude Code 5-hour and weekly windows through an optional, reversible status-line bridge.
- Separate Antigravity Gemini and Claude + GPT pools through an experimental local IDE integration.
- Per-project Continue, Resend, Loop, and custom bilingual action buttons.
- Optional reset-time automation with delay, grace period, threshold, and at-most-once protection.
- English and Traditional Chinese UI, light/dark themes, tray mode, local activity history, and privacy-first storage.
