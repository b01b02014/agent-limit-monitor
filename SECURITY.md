# Security policy

## Reporting a vulnerability

Please do not open a public issue for a credential leak, command-injection path, unsafe automatic action, or local privilege escalation. Use GitHub's private security advisory feature for this repository.

Include the affected version, operating system, reproduction steps, and impact. Remove tokens, cookies, personal paths, prompts, and agent output from the report.

## Security boundaries

Agent Limit Monitor launches locally installed agent CLIs with the permissions already available to those programs. It does not sandbox Codex, Claude Code, or Antigravity. Users should treat saved actions and automatic reset actions as capable of modifying the configured project directory.

The app is designed not to persist authentication secrets. Antigravity's local CSRF token is read from the running process command line only long enough to make a localhost request and is never written to disk.
