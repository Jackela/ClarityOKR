# Security Policy

## Reporting a Vulnerability

If you believe you have found a security issue, please report it privately:

- Open a private security advisory: https://github.com/Jackela/ClarityOKR/security/advisories/new (or email the maintainer).
- Include a brief description, steps to reproduce, and the potential impact.
- Do not disclose the issue publicly until a fix has been coordinated and released.

## Scope and hardening

- The Electron main and renderer processes use typed IPC and a minimal preload script.
- Remote code execution is not permitted; contextIsolation must remain enabled.
- Every window runs its renderer in the Chromium sandbox, without Node.js integration.
- The renderer page has a strict Content Security Policy: scripts load only from the app itself, and inline styles need a per-load nonce.
- Dependencies are kept up to date: CI fails on any high or critical `pnpm audit` finding.
- The LLM API key is read from the `LLM_API_KEY` environment variable and is not stored by the app.

## Secret scanning

Secret scanning and push protection are enabled. Validity checks and non-provider patterns stay disabled. GitHub provides those two settings for organization repositories with GitHub Secret Protection, and this repository is owned by a user account.
