# Architecture

How ClarityOKR is put together today. Paths are relative to the repository root.

- Build and CI: [ci.md](./ci.md).
- Releases: [release.md](./release.md).
- The clarification wizard's state machine: [clarification-state-machine.md](./clarification-state-machine.md).

## Overview

ClarityOKR is an Electron app with two kinds of renderer windows and one main process. A shared contracts package defines every IPC message.

```mermaid
graph TB
  subgraph Main["Main process (app/main, Node ESM)"]
    M[main.ts<br/>startup · windows · wiring]
    ST[startup/<br/>db path · safe open · legacy notice]
    LC[lifecycle/<br/>tray · menu · quit gate · exit · restart]
    IPC[ipc/ + windows/clarification-ipc-router<br/>IPC handlers]
    CL[clarification/<br/>sessions · prompts · drafts]
    AG[services/okr-agent<br/>LLM client · cache · circuit breaker]
    OS[persistence/okr-store<br/>OKRs · KRs · progress · reviews]
    EX[export/ · import/ · regenerate/ · reminders/ · drafts/]
    DB[(SQLite<br/>clarityokr.db)]
    LOG[[logs/main.log]]
  end
  subgraph Renderer["Renderer (app/renderer, Angular 22)"]
    MW[Main window<br/>app.component + clarification wizard]
    SW[Sticky window<br/>?view=sticky: note · review · history]
  end
  C[[packages/contracts<br/>Zod schemas · IPC channel names]]
  LLM[(OpenAI Responses API<br/>LLM_BASE_URL/v1/responses)]

  M --> ST --> DB
  M --> LC
  M --> IPC
  IPC --> CL --> AG --> LLM
  IPC --> OS --> DB
  IPC --> EX --> OS
  M --> LOG
  MW <-->|preload: window.clarifyOkr| IPC
  SW <-->|preload: window.clarifyOkr| IPC
  C -.validates.- IPC
  C -.types.- MW
  C -.types.- SW
```

## Main process (`app/main/src`)

| Area              | Files                                                                                                             | Responsibility                                                                                                                                                                                                                                    |
| ----------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Entry             | `main.ts`                                                                                                         | Single-instance lock, main window, tray, menu, wiring of all services, renderer protocol                                                                                                                                                          |
| Startup           | `startup/db-path.ts`, `open-database.ts`, `storage-state.ts`, `legacy-notice.ts`, `closed-loop.ts`                | Database path (`<userData>/clarityokr.db`; E2E may pin it). Open without ever throwing: move legacy or corrupt files to `backups/`, then fall back to `clarityokr-fresh.db` and finally to `:memory:`. Tell the renderer about storage problems   |
| Lifecycle         | `lifecycle/tray-and-menu.ts`, `quit-gate.ts`, `exit-coordinator.ts`, `restart-service.ts`                         | Hide vs quit. Ask before quitting with unsaved edits. Outside quits (Dock, logout). Restart                                                                                                                                                       |
| IPC               | `ipc/closed-loop-handlers.ts`, `ipc/app-window-handlers.ts`, `windows/clarification-ipc-router.ts`                | Register handlers. Every request is validated against the contracts schemas. Closed-loop channels answer with an `IpcResult` (`INVALID_REQUEST` / `NOT_FOUND` / `INTERNAL` on failure). Clarification channels reject the invoke on invalid input |
| Windows           | `windows/clarification-controller.ts`, `windows/sticky-window-manager.ts`, `windows/renderer-protocol.ts`         | Wire the clarification flow. Sticky window (always on top by default). Serve `index.html` with a per-load CSP style nonce                                                                                                                         |
| Clarification     | `clarification/*`                                                                                                 | Sessions (`collecting → ready → completed`), prompt / response / draft handlers, session persistence                                                                                                                                              |
| LLM               | `services/okr-agent.service.ts`, `llm-cache.service.ts`, `llm-circuit-breaker.service.ts`, `config/app-config.ts` | Calls `POST <LLM_BASE_URL>/v1/responses`. LRU cache, circuit breaker (opossum). Settings from `LLM_*` environment variables                                                                                                                       |
| OKR store         | `persistence/okr-store/*`                                                                                         | SQLite schema and repository for OKRs, KRs, progress entries, reviews, imports, legacy-database detection                                                                                                                                         |
| Other persistence | `persistence/connection-manager.ts`, `sqlite-session-repository.ts`, `sqlite-action-log-writer.ts`                | Connection (WAL, foreign keys), clarification sessions, action log                                                                                                                                                                                |
| Features          | `export/`, `import/`, `regenerate/`, `reminders/`, `drafts/`                                                      | Markdown / JSON export and backup. Single-OKR and backup import. KR regeneration. In-app reminders. Wizard / edit drafts saved on logout or shutdown                                                                                              |
| Logging           | `core/logger.ts`, `core/local-log-file.ts`                                                                        | Console logger. `<logs>/main.log`, one line per entry                                                                                                                                                                                             |
| Preload           | `bootstrap/preload.ts` → `dist/bootstrap/preload.cjs`                                                             | Sandboxed preload (esbuild bundle) that exposes `window.clarifyOkr`                                                                                                                                                                               |

Windows run with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` and `webSecurity: true`. The renderer can reach the main process only through the preload API.

## Renderer (`app/renderer/src/app`)

- **One Angular app, two windows.**
  - The main window (`app.component`) holds the clarification wizard, reminders, storage notices and draft restore.
  - The sticky window loads the same `index.html` with `?view=sticky`. It shows the note, review and history tabs (`closed-loop/sticky-shell`).
- **Clarification wizard:** `clarification/`.
  - `ClarificationStateMachine` service, a reducer with validated transitions, effects, selectors, and an IPC gateway to the main process.
  - See [clarification-state-machine.md](./clarification-state-machine.md).
- **Closed loop:** `closed-loop/`. KR rows and progress, progress history, review tab, history tab, text editing, regenerate, export, import, backup, reminders, exit confirmation and unsaved / draft reporting.
- **Note components:** `okr-sticky/`. The sticky note component and the regenerate UI.
- **Shared components:** `shared/components/`, listed in its [README](../app/renderer/src/app/shared/components/README.md). Design tokens are in `styles/tokens.css`.
- **State:** Angular signals in services and components. There is no NgRx or ComponentStore.
- **Environments:**
  - `ng build`, and everything that ships, uses `environment.prod.ts`: production, log level ERROR.
  - `ng serve` uses `environment.ts`.
  - `scripts/check-renderer-env.mjs` checks the shipped bundle.

## Shared contracts (`packages/contracts/src`)

- **`ipc-channels.ts`:** `IPC_CHANNELS`, every channel name (`clarityokr:<area>:<action>`).
- **`closed-loop-ipc*`, `okr-model.ts`, `reminders.ts`, `session-draft.ts`, `workflow-state.ts`:** Zod schemas and types for requests, responses and the stored model.
- **`errors/`, `validators/`, `retry.ts`, `import-issue-copy.ts`:** error shapes, validation helpers, and the user-facing wording for import problems.

Main and renderer both import `@clarityokr/contracts`; the main process validates incoming payloads with these schemas. The package has its own coverage gate (98/95/100/100).

## Data

| What              | Where                                                                                         |
| ----------------- | --------------------------------------------------------------------------------------------- |
| Database          | `<userData>/clarityokr.db`, SQLite via better-sqlite3 (native module, unpacked from the asar) |
| Retired databases | `<userData>/backups/`                                                                         |
| Drafts            | `<userData>/drafts/`                                                                          |
| Log               | `<logs>/main.log`                                                                             |

`<userData>` is `ClarityOKR` for the installed app and `@clarityokr/main` for `pnpm dev`. Per-OS paths are in [troubleshooting.md](./troubleshooting.md#数据与日志在哪里).

A database from before v0.2.0 (no schema version) is not migrated. It is moved to `backups/`, and the user is told once.

## Testing layers

| Layer         | Location                    | Runs                                                                              |
| ------------- | --------------------------- | --------------------------------------------------------------------------------- |
| Unit          | `tests/unit`                | Jest (Node), main and renderer logic with mocks                                   |
| Component     | `app/renderer/**/*.test.ts` | Jest + jest-preset-angular                                                        |
| Integration   | `tests/integration`         | Jest with real SQLite and real services, IPC handlers end to end                  |
| E2E           | `tests/e2e/specs`           | Playwright driving Electron, with a local mock LLM server and a database per test |
| Install smoke | `tests/e2e/install-smoke`   | The installed packages on Windows, macOS and Linux (CI only)                      |

All layers except install smoke feed the merged coverage gate; see [ci.md](./ci.md#覆盖率门禁).

## Key decisions

These decisions still hold. Several earlier documents described designs that were later replaced: JSON files with atomic writes, ComponentStore, a parallel state graph. Those documents have been removed.

1. **Electron + Angular, strict TypeScript, ESM only.** One codebase for Windows, macOS and Linux. The Angular app uses standalone components and signals.
2. **SQLite for everything stored.** better-sqlite3, one file per user. On startup the database is opened defensively (fallbacks rather than a crash), and a file is moved aside only when there is positive evidence that it is unusable.
3. **Contracts first.** Every IPC channel and payload is defined in `@clarityokr/contracts` and validated with Zod in the main process. The renderer has no direct Node access.
4. **Finite state machines for the flows.** There is one for clarification sessions in the main process and one for the wizard in the renderer. Transitions are listed explicitly, and invalid ones are rejected.
5. **The LLM behind a cache and a circuit breaker.** Answers are cached, and repeated failures open the breaker instead of hanging the UI. Tests use a local mock server, so there are no external calls in CI.
6. **pnpm workspace monorepo.** `app/main`, `app/renderer`, `packages/contracts` and the three test packages, with one lockfile.
