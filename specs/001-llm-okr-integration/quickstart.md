# Quickstart: LLM Integration Feature

> **历史文档。** 这是功能开发时的规格材料，文中的文件路径、命令和任务状态反映的是当时的仓库，很多已被移动、改名或删除，不会再更新。现状请看 [docs/architecture.md](../../docs/architecture.md) 和 [README](../../README.md)。

## Prerequisites
- Node.js 20.x
- Install dependencies: `npm install`
- Create `.env` at repo root with:
  - `LLM_API_KEY=...`
  - `LLM_BASE_URL=https://api.example.com` (optional; defaults to provider)
  - `LLM_MODEL=gpt-4o-mini` (example; change as needed)

Ensure `.env` is listed in `.gitignore`.

## Run Tests
- Unit/Integration: `npm test`
- Lint: `npm run lint`
- E2E (Electron): `npm run e2e` (Playwright)

Integration tests stub HTTP with `nock` (main process). Do not mock the agent service; simulate provider responses at the network layer.

## Development Notes
- Secrets are loaded only in Electron main; renderer communicates via IPC.
- Responses are non-streaming; show complete results when available.
- OKR draft starts with 1 Objective (3–5 KRs). Users can add more Objectives afterward.
