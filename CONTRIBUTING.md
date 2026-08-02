# Contributing

Thank you for improving Agent Limit Monitor.

## Before opening a pull request

1. Keep collectors local and read-only. Never persist credentials, OAuth tokens, cookies, or ephemeral CSRF tokens.
2. Treat upstream quota fields as optional and show missing data honestly.
3. Keep automatic actions opt-in, deduplicated, and auditable in the local activity log.
4. Add or update English and Traditional Chinese copy together.
5. Run:

```text
npm run lint:visible-copy
npm run typecheck
npm test
npm run test:e2e
```

## Collector changes

Document the upstream interface, include a parser fixture, avoid sending prompts just to discover quota state, and use a conservative polling interval. Changes to the experimental Antigravity integration should include the tested Antigravity version.

## Commit scope

Prefer small, focused commits. Do not include real project paths, local config files, tokens, or captured agent output in fixtures or screenshots.
