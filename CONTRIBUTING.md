# Contributing to ClarityOKR

Thank you for your interest in improving ClarityOKR!

## Prerequisites

- Node.js 24 or newer (`engines.node`). See `.nvmrc` for the exact version CI-like setups use.
- pnpm 9, managed by Corepack: `corepack enable` picks up the `packageManager` field in
  `package.json`.

## Getting started

1. Install deps: `pnpm install --frozen-lockfile`
2. Lint + types: `pnpm run lint && pnpm run typecheck`
3. Build: `pnpm run build`
4. Tests:
   - Unit: `pnpm run test:unit`
   - Integration: `pnpm run test:integration`
   - Component: `pnpm run test:component`
   - E2E (Electron/Playwright): `pnpm run test:e2e`
   - **Everything, one command:** `pnpm test` (unit → integration → component → e2e)
5. Run the app: `pnpm dev` (builds everything, then starts Electron with the inspector on
   port 5858)

   Notes:
   - `better-sqlite3` is a native module built for one runtime at a time. `test:unit` /
     `test:integration` and `test:e2e` check it first (`scripts/ensure-native.mjs`) and rebuild
     it for Node or Electron only when needed, so you can switch freely.
   - On Windows with Visual Studio 2026 (v18) and pnpm 9, `pnpm install` uses the bundled
     node-gyp 10.3.1, which cannot detect that VS version. Install node-gyp 12 or newer and
     point pnpm at it (`npm install -g node-gyp@12`, then set `npm_config_node_gyp` to that
     `node-gyp.js`), or run `scripts/setup-windows-native-build.ps1`. See
     [docs/ci.md](docs/ci.md#windows-原生模块工具链).
   - `test:e2e` builds the app first, then runs the CI Playwright config (Electron only, one
     worker, no browser download needed). On Linux without a display, wrap it in
     `xvfb-run -a`. Set `IMPL_SHOTS_DIR=<dir>` to save the design screenshots.
   - The mock LLM server listens on a port picked by the OS, so parallel runs do not collide.

## Development principles

- Strict TypeScript (`strict: true`) and ESM-only modules.
- IPC and shared types come from `@clarityokr/contracts`.
- TDD/BDD: write failing tests first; include tests with changes.
- Keep changes focused and small; update docs when behavior changes.

## Before you push

- Run the same checks as CI's first job (lint, typecheck, `build:ci`, unit, component,
  integration). The list and the E2E command are in
  [docs/ci.md](docs/ci.md#本地对应命令).
- Optional: `pnpm run setup-hooks` installs a pre-push hook with the fast subset
  ([docs/GIT_HOOKS.md](docs/GIT_HOOKS.md)).
- Optional: simulate the CI jobs in Docker with [act](https://github.com/nektos/act):
  `pwsh scripts/act-run-ci.ps1` (build-and-test), `-Job e2e` or `-Job all`. act is not identical
  to GitHub's runners; the GitHub run is what counts.

## Pull requests

- One topic per PR. Every PR adds one line to `CHANGELOG.md` under `[Unreleased]`
  (`Fixed` / `Changed` / `Added` for user-visible changes, `Internal` otherwise).
- CI must be green: the 7 required checks, including the merged coverage gate. Add tests rather
  than lowering thresholds ([docs/ci.md](docs/ci.md#覆盖率门禁)).
- UI changes: attach screenshots; for changes meant to be invisible, compare the E2E design
  screenshots (`IMPL_SHOTS_DIR`) before and after.
- Releases are cut by pushing a tag; see [docs/release.md](docs/release.md).

## AI Coding Tool Directories

This repository uses AI-assisted development tools that create local working directories:

- **`.claude/`**: Claude Code workspace settings and context
- **`.specify/`**: Speckit templates and memory
- **`openspec/`**: OpenSpec change proposals and specifications
- **`AGENTS.md`**: OpenSpec agent instructions (auto-generated)
- **`CLAUDE.md`**: Claude Code project instructions

**Important Notes:**

- These directories are gitignored and will not appear in version control
- They contain valuable context for AI assistants working in the codebase
- If you need to preserve this context, back it up separately (e.g., Dropbox, personal git repo)
- **Authoritative project context**: See [docs/architecture.md](docs/architecture.md) and [README.md](README.md) for ClarityOKR architecture, tech stack, and conventions

## Reporting issues

Please create an issue with steps to reproduce, expected vs actual behavior, logs, and environment details.
