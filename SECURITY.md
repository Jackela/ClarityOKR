# Security Policy

## Reporting a Vulnerability

If you believe you’ve found a security issue, please report it responsibly:

- Open a private security advisory: https://github.com/Jackela/ClarityOKR/security/advisories/new (or email the maintainer).
- Provide a minimal description, steps to reproduce, and potential impact.
- Do not disclose publicly until we coordinate a fix and release.

## Scope and hardening

- Electron main/renderer use typed IPC and a minimal preload.
- No remote code execution; contextIsolation must remain enabled.
- Keep dependencies updated: CI fails on any high or critical `pnpm audit` finding.
- The LLM API key is read from the `LLM_API_KEY` environment variable and is not stored by the app.
