# ClarityOKR

[![Version](https://img.shields.io/badge/version-0.3.9-blue)](./package.json)
[![CI](https://github.com/Jackela/ClarityOKR/actions/workflows/ci.yml/badge.svg)](https://github.com/Jackela/ClarityOKR/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Jackela/ClarityOKR)](https://github.com/Jackela/ClarityOKR/releases/latest)

<!-- user-facing:intro:start -->

ClarityOKR is a desktop assistant that turns a vague goal into a concrete OKR. Type what you want to achieve, answer a few multiple-choice questions, and the app drafts an Objective with measurable Key Results. The OKR then lives in a compact, always-on-top sticky note, where you record progress, write your quarterly review, and look back at earlier OKRs.

All data is stored locally on your computer. The only network traffic is requests to the AI service you configure.

<!-- user-facing:intro:end -->

- [Download](#download)
- [Set up the AI service](#set-up-the-ai-service)
- [What it does](#what-it-does)
- [Where your data is](#where-your-data-is)
- [Known limitations](#known-limitations)
- [Development](#development)
- [Documentation](#documentation)

## Download

<!-- user-facing:download:start -->

Download the installer for your system from the [latest release](https://github.com/Jackela/ClarityOKR/releases/latest):

| System               | File                                                                                   |
| -------------------- | -------------------------------------------------------------------------------------- |
| Windows 10/11 (x64)  | `ClarityOKR-<version>-win-x64.exe`                                                     |
| macOS, Apple silicon | `ClarityOKR-<version>-mac-arm64.dmg`                                                   |
| macOS, Intel         | `ClarityOKR-<version>-mac-x64.dmg`                                                     |
| Linux (x64)          | `ClarityOKR-<version>-linux-x86_64.AppImage` or `ClarityOKR-<version>-linux-amd64.deb` |

The installers are not code-signed yet:

- **macOS:** the first time you open the app, right-click it in Applications and choose **Open**.
- **Windows:** if SmartScreen warns you, click **More info → Run anyway**.

Each release includes `SHA256SUMS.txt` so you can verify that the download is intact. See [docs/release.md](docs/release.md#校验下载sha-256) for the commands.

<!-- user-facing:download:end -->

## Set up the AI service

<!-- user-facing:llm-setup:start -->

ClarityOKR uses an OpenAI-compatible service to ask questions and draft OKRs. The app reads the connection settings from **environment variables** only; there is no settings screen yet. Set these variables before you start the app:

| Variable         | Required | Default                                                                |
| ---------------- | -------- | ---------------------------------------------------------------------- |
| `LLM_API_KEY`    | yes      | —                                                                      |
| `LLM_BASE_URL`   | no       | `https://api.openai.com` (the app calls `<LLM_BASE_URL>/v1/responses`) |
| `LLM_MODEL`      | no       | `gpt-4o-mini`                                                          |
| `LLM_TIMEOUT_MS` | no       | `5000`                                                                 |

The key is used as given and is not stored by the app.

Examples:

```bash
# macOS / Linux, from a terminal
LLM_API_KEY=sk-... /Applications/ClarityOKR.app/Contents/MacOS/ClarityOKR   # macOS
LLM_API_KEY=sk-... ./ClarityOKR-0.3.9-linux-x86_64.AppImage                 # Linux
```

```powershell
# Windows: set it once for your user, then start ClarityOKR from the Start menu
setx LLM_API_KEY "sk-..."
```

<!-- user-facing:llm-setup:end -->

## What it does

<!-- user-facing:features:start -->

### Clarify your goal

Type a goal in your own words, such as "提高团队交付效率". ClarityOKR asks a few questions, each with a set of mutually exclusive answers, until it has enough context to draft an Objective and its Key Results. If a Windows logout or shutdown closes the app part-way through, your answers are saved as a draft and offered back (「恢复」) the next time.

### The sticky note

Once the OKR is created, it opens in a compact sticky note with three tabs:

- **便签 (Note):** the objective, quarter, overall progress and key results.
  - Click a KR's value to enter its progress (0–100) and status (未开始 / 进行中 / 已完成 / 有风险).
  - 「撤回」 or 「修改这次」 corrects the last entry.
  - Every change is kept in the KR's progress history, which you can view as a trend.
- **复盘 (Review):** write what went well, what fell short, and your next steps (up to 2000 characters each).
  - The first save freezes a snapshot of the KRs.
  - Ctrl/⌘+S saves.
- **历史 (History):** every OKR, newest first, with search. Open one, pin it as the sticky note, or start 「新建 OKR」.

### Edit, regenerate, import and export

- **编辑文字:** edit the objective, KR text and metrics, with undo/redo (Ctrl/⌘+Z, Ctrl/⌘+Shift+Z). 「＋ 添加」 adds a KR (up to 10).
- **重新生成 ▾:** regenerate all KRs, or only the ones you select.
  - Matching KRs keep their progress.
  - New ones are tagged 「新增」.
  - Removed ones move to 「已移除」, with their history kept.
- **导出 ▾:** save as Markdown or JSON, or copy as Markdown.
- **导入… / 全部备份…:** import a single OKR, back up everything, or restore from a backup. Conflicts with existing OKRs are shown before anything is changed.

### Window behaviour

- The app keeps running in the system tray. Launching it again, or pressing Ctrl/⌘+Shift+K (「显示便签」), brings the note back.
- Closing a window or pressing 「隐藏」 only hides it. Quitting (from the menu, the tray, or ⌘Q) asks for confirmation if you have unsaved edits.
- The 「⋯」 menu toggles always-on-top.
- The main window has a light / dark / automatic theme switch.
- In-app reminders appear in the main window when a KR has not been updated for a long time, or when a quarterly review is due. 「去复盘」 opens the review tab directly.

<!-- user-facing:features:end -->

## Where your data is

<!-- user-facing:data:start -->

All data is stored in a local SQLite database, `clarityokr.db`, in your user data folder:

| System  | Folder                                      |
| ------- | ------------------------------------------- |
| Windows | `%APPDATA%\ClarityOKR\`                     |
| macOS   | `~/Library/Application Support/ClarityOKR/` |
| Linux   | `~/.config/ClarityOKR/`                     |

- If the database cannot be opened, the app falls back to a temporary or in-memory store and tells you so.
- A database from before v0.2.0, or a damaged one, is moved to `backups/` in the same folder and is not deleted.
- Use 「⋯」 → 「全部备份…」 to make a backup that you can import again later.

<!-- user-facing:data:end -->

## Known limitations

<!-- user-facing:limitations:start -->

- **AI settings:** these come from environment variables only (see above). A settings screen is not available yet.
- **Not yet tested by hand:** the tray icon and menu, the macOS Dock and ⌘Q, and Windows logout/shutdown are covered by automated tests but have not been tried on a real machine.
- **Windows logout or shutdown:** unsaved text is saved as a draft and offered back next time; there is no prompt.
- **No tray icon (Windows / Linux):** if the tray icon cannot be created, closing or hiding the last visible window quits the app. The button's tooltip says so.
- **Unsigned installers:** see [Download](#download).

<!-- user-facing:limitations:end -->

## Development

Requirements: Node.js ≥ 24 (see `.nvmrc`) and pnpm 9 (`corepack enable`).

```bash
git clone https://github.com/Jackela/ClarityOKR.git
cd ClarityOKR
pnpm install --frozen-lockfile
LLM_API_KEY=sk-... pnpm dev   # builds everything, then starts Electron (inspector on :5858)
```

`pnpm dev` does not hot-reload; run it again after changing code. Common commands:

| Command                                | What it does                                                        |
| -------------------------------------- | ------------------------------------------------------------------- |
| `pnpm run build`                       | contracts → main → renderer                                         |
| `pnpm run lint` / `pnpm run typecheck` | ESLint / `tsc` over all packages                                    |
| `pnpm run test:unit`                   | Jest, `tests/unit`                                                  |
| `pnpm run test:component`              | Jest, Angular components in `app/renderer`                          |
| `pnpm run test:integration`            | Jest, `tests/integration` (real SQLite)                             |
| `pnpm run test:e2e`                    | build, then Playwright + Electron (`xvfb-run -a` on headless Linux) |
| `pnpm test`                            | all of the above                                                    |
| `pnpm run test:coverage`               | merged coverage and the gate CI enforces                            |
| `pnpm run build:electron`              | package installers into `dist/` (after `pnpm run build`)            |

Project layout:

```
app/main/            Electron main process (ESM): startup, lifecycle, IPC, SQLite store, LLM client
app/renderer/        Angular renderer: main window, clarification wizard, sticky note (review, history, import/export)
packages/contracts/  Zod schemas and types shared by main and renderer (IPC channels)
tests/unit|integration|e2e   Jest unit / Jest integration / Playwright + Electron
scripts/             build, coverage, packaging and CI helper scripts
specs/               original feature specs (historical)
```

Stack:

- Electron 45 and Angular 22 (standalone components, signals).
- TypeScript 6 in strict mode, ESM only.
- better-sqlite3 for storage; Zod for validating IPC.

Contributions: see [CONTRIBUTING.md](CONTRIBUTING.md). Every PR needs a CHANGELOG line and green CI.

## Documentation

| Document                                                       | Contents                                              |
| -------------------------------------------------------------- | ----------------------------------------------------- |
| [quickstart.md](quickstart.md)                                 | Developer setup in more detail                        |
| [docs/architecture.md](docs/architecture.md)                   | Processes, modules, IPC, persistence                  |
| [docs/ci.md](docs/ci.md)                                       | CI checks, coverage gates, running checks locally     |
| [docs/release.md](docs/release.md)                             | How releases are built and verified                   |
| [docs/troubleshooting.md](docs/troubleshooting.md)             | Common problems; data and log locations               |
| [docs/build-troubleshooting.md](docs/build-troubleshooting.md) | Build and native-module problems                      |
| [docs/dependency-overrides.md](docs/dependency-overrides.md)   | Dependency overrides and upgrades waiting on upstream |
| [CHANGELOG.md](CHANGELOG.md)                                   | What changed in each version                          |
| [SECURITY.md](SECURITY.md)                                     | Reporting a vulnerability                             |
| Document                                                           | Contents                                                |
| ------------------------------------------------------------------ | ------------------------------------------------------- |
| [quickstart.md](quickstart.md)                                     | Developer setup in more detail                          |
| [docs/architecture.md](docs/architecture.md)                       | Processes, modules, IPC, persistence                    |
| [docs/ci.md](docs/ci.md)                                           | CI checks, coverage gates, running checks locally       |
| [docs/release.md](docs/release.md)                                 | How releases are built and verified                     |
| [docs/troubleshooting.md](docs/troubleshooting.md)                 | Common problems; data and log locations                 |
| [docs/build-troubleshooting.md](docs/build-troubleshooting.md)     | Build and native-module problems                        |
| [docs/manual-device-checklist.md](docs/manual-device-checklist.md) | What to check by hand on real machines before a release |
| [CHANGELOG.md](CHANGELOG.md)                                       | What changed in each version                            |
| [SECURITY.md](SECURITY.md)                                         | Reporting a vulnerability                               |

## License

[MIT](LICENSE)
