# Developer quick start

From a fresh clone to a running app and a green local check. For end users, the [README](README.md) covers downloading and setting up the installed app.

## 1. Tools

| Tool    | Version                                                | Check            |
| ------- | ------------------------------------------------------ | ---------------- |
| Node.js | ≥ 24 (`.nvmrc` pins the exact version)                 | `node --version` |
| pnpm    | 9.x, via Corepack (`packageManager` in `package.json`) | `pnpm --version` |
| Git     | any recent                                             | `git --version`  |

```bash
nvm install && nvm use   # or install Node 24 another way
corepack enable          # provides pnpm 9 for this repo
```

- **Windows:** `pnpm install` compiles better-sqlite3 from source. With Visual Studio 2026, first run `scripts/setup-windows-native-build.ps1` in PowerShell (see [docs/build-troubleshooting.md](docs/build-troubleshooting.md)).
- **Linux:** Electron needs the usual GTK / NSS libraries. On a machine without a display, use `xvfb-run -a` for anything that starts Electron.

## 2. Install and build

```bash
git clone https://github.com/Jackela/ClarityOKR.git
cd ClarityOKR
pnpm install --frozen-lockfile
pnpm run build           # contracts → main → renderer
```

## 3. Run the app

```bash
export LLM_API_KEY=sk-...          # required for generating questions and OKRs
# optional: LLM_BASE_URL (default https://api.openai.com), LLM_MODEL (default gpt-4o-mini)
pnpm dev
```

`pnpm dev` does the following:

1. Runs `pnpm run build`.
2. Makes sure better-sqlite3 is compiled for Electron (`native:electron`).
3. Starts Electron from `app/main` with the Node inspector on port 5858.

There is no hot reload. After a change, stop the app and run `pnpm dev` again.

- **Data location:** a development run keeps its data in the Electron user data folder for `@clarityokr/main`. On Linux that is `~/.config/@clarityokr/main/clarityokr.db`, so it is separate from an installed ClarityOKR.
- **Renderer debugging:** the renderer is built in production mode, with the log level at ERROR. To work on the UI alone with debug logging, run `pnpm --filter @clarityokr/renderer run serve`, which uses the Angular development configuration.

## 4. Where things are

| Path                                           | What                                                                                                                                                                                                                      |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/main/src/main.ts`                         | Electron entry: windows, startup, wiring                                                                                                                                                                                  |
| `app/main/src/startup/`                        | database path, safe open with fallbacks, legacy database notice                                                                                                                                                           |
| `app/main/src/lifecycle/`                      | tray, menu, hide vs quit, exit coordination                                                                                                                                                                               |
| `app/main/src/ipc/`, `app/main/src/windows/`   | IPC handlers, main and sticky windows                                                                                                                                                                                     |
| `app/main/src/persistence/okr-store/`          | SQLite OKR store (schema, repository, writes, import, reviews)                                                                                                                                                            |
| `app/main/src/clarification/`, `services/`     | clarification sessions, LLM client (cache, circuit breaker)                                                                                                                                                               |
| `app/main/src/bootstrap/preload.ts`            | sandboxed preload, bundled to `preload.cjs`                                                                                                                                                                               |
| `app/renderer/src/app/`                        | Angular app: `app.component` (main window), `clarification/` (wizard), `closed-loop/` (sticky shell, KR rows, review / history tabs, import / export / backup, reminders, drafts), `okr-sticky/` (note and regenerate UI) |
| `packages/contracts/src/`                      | Zod schemas, IPC channel names, shared types                                                                                                                                                                              |
| `tests/unit`, `tests/integration`, `tests/e2e` | Jest unit, Jest integration (real SQLite), Playwright + Electron                                                                                                                                                          |

[docs/architecture.md](docs/architecture.md) has the full picture.

## 5. Tests and checks

```bash
pnpm run lint
pnpm run typecheck
pnpm run test:unit            # rebuilds better-sqlite3 for Node first if needed
pnpm run test:component
pnpm run test:integration
pnpm run test:e2e             # builds, rebuilds for Electron, runs Playwright (xvfb-run -a on headless Linux)
pnpm run test:coverage        # merged coverage + the gate CI enforces
```

better-sqlite3 is compiled for one runtime at a time. The test scripts switch it between Node and Electron when needed (`scripts/ensure-native.mjs`), so you can run them in any order.

- **Before a PR**, run the commands in [docs/ci.md](docs/ci.md#本地对应命令).
- **Optional pre-push hook:** `pnpm run setup-hooks` (see [docs/GIT_HOOKS.md](docs/GIT_HOOKS.md)).
- **Contribution rules** (CHANGELOG line, CI 7/7, coverage) are in [CONTRIBUTING.md](CONTRIBUTING.md).

## 6. If something goes wrong

- [docs/build-troubleshooting.md](docs/build-troubleshooting.md): install, build and native modules.
- [docs/troubleshooting.md](docs/troubleshooting.md): running the app and tests; data and log locations.
