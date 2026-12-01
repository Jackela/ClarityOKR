# 故障排查

本文合并了原来的 `troubleshooting.md` 与 `troubleshooting-guide.md`。旧版本描述的 `data/*.json`、`*.backup.*`、`.recovery-report.json` 等文件存储方式早已被 SQLite 取代，相关内容已删除。

- 构建问题：见 [build-troubleshooting.md](./build-troubleshooting.md)。
- CI 问题：见 [ci.md](./ci.md#常见-ci-问题)。
- 发布问题：见 [release.md](./release.md)。

## 数据与日志在哪里

应用将数据存放在 Electron 的 userData 目录。安装版的目录名是 `ClarityOKR`；用 `pnpm dev` 启动的开发版，目录名是 `@clarityokr/main`。

| 内容                   | Linux                        | macOS                                       | Windows                      |
| ---------------------- | ---------------------------- | ------------------------------------------- | ---------------------------- |
| 数据库 `clarityokr.db` | `~/.config/ClarityOKR/`      | `~/Library/Application Support/ClarityOKR/` | `%APPDATA%\ClarityOKR\`      |
| 被移开的旧库 / 损坏库  | 同上 `backups/`              | 同上 `backups/`                             | 同上 `backups\`              |
| 未保存的向导草稿       | 同上 `drafts/`               | 同上 `drafts/`                              | 同上 `drafts\`               |
| 主进程日志 `main.log`  | `~/.config/ClarityOKR/logs/` | `~/Library/Logs/ClarityOKR/`                | `%APPDATA%\ClarityOKR\logs\` |

`main.log` 的每一行格式为 `<ISO 时间> <级别> <事件> <JSON 字段>`。报告问题时，请附上相关的几行日志。

## 应用相关

### 启动后提示数据库无法打开，使用了临时存储

应用打开数据库失败时不会退出，而是按以下顺序回退：

1. 常规路径下的 `clarityokr.db`。若该文件确实无法使用，会先将其移到 `backups/`：
   - 无版本号的旧版（0.2.0 之前）数据库；
   - `SQLITE_CORRUPT` / `SQLITE_NOTADB`；
   - 完整性检查失败。
2. 同目录下的 `clarityokr-fresh.db`，原文件不动。
3. 内存数据库：应用仍可使用，但退出后数据不会保留。

遇到「数据库忙、被锁、I/O 错误、权限不足」时，应用会重试，不会移动文件；来自更高版本应用的数据库也不会被移动。若已回退到临时存储：

- 关闭所有 ClarityOKR 进程（包括托盘中的）后重新启动；
- 检查数据目录的磁盘空间与权限；
- 请勿手动删除 `backups/` 中的文件，其中是被移出的原始数据。

### 看不到窗口，但进程还在

关闭窗口只会隐藏窗口，应用仍在托盘中运行。可用以下方式重新显示：

- 单击托盘图标；
- 按 Ctrl/⌘+Shift+K（显示便签）；
- 再次启动应用，会将已有窗口带到前面（应用只运行一个实例）。

在 Windows / Linux 上，若无法创建托盘图标，关闭最后一个可见窗口会直接退出应用。

### 生成 OKR 时报错 / 一直转圈

LLM 的设置从环境变量读取：

| 变量             | 默认值                   | 说明                                                                                                             |
| ---------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `LLM_API_KEY`    | （必填）                 | 服务的 API key                                                                                                   |
| `LLM_BASE_URL`   | `https://api.openai.com` | 服务地址，不含 `/v1`；末尾的 `/` 会被去掉。应用调用的是 OpenAI Responses API：`POST <LLM_BASE_URL>/v1/responses` |
| `LLM_MODEL`      | `gpt-4o-mini`            | 模型名                                                                                                           |
| `LLM_TIMEOUT_MS` | `5000`                   | 单次请求超时                                                                                                     |

连续失败后，熔断器会暂时打开，稍后再试即可。可用以下命令检查连通性：

```bash
curl -H "Authorization: Bearer $LLM_API_KEY" "$LLM_BASE_URL/v1/models"
```

### macOS 提示「无法打开」/ Windows SmartScreen 拦截

安装包目前尚未签名，处理方法见 [release.md](./release.md#未签名安装包的提示)。

## 开发相关

### `pnpm dev` 启动失败

`pnpm dev` 依次构建全部包、确保 better-sqlite3 为 Electron 编译，然后用 `electron --inspect=5858 .` 启动。

- **报 `NODE_MODULE_VERSION` 不匹配**：执行 `pnpm run native:electron`。跑 Jest 之前要执行 `pnpm run native:node`；`test:unit` / `test:integration` 已自动执行这一步。
- **5858 端口被占用**：结束占用它的进程（通常是上一次未退出的 Electron）。
- **Linux 无显示器**：用 `xvfb-run -a pnpm dev`。

### 测试挂起或超时

- **E2E 在 Linux 上**：需要 Xvfb，运行 `xvfb-run -a -s "-screen 0 1280x800x24" pnpm run test:e2e:ci`。
- **E2E 出现残留进程**：先确认没有残留的 Electron 进程，再重跑。
- **单独运行某个测试文件**：

```bash
# 单元测试（tests/unit）
pnpm --filter @clarityokr/tests-unit exec jest --config jest.config.cjs <路径片段>

# 集成测试（tests/integration，需要 ESM VM modules）
cd tests/integration && NODE_OPTIONS=--experimental-vm-modules pnpm exec jest --config jest.config.cjs <路径片段>

# 组件测试（app/renderer）
pnpm --filter @clarityokr/renderer exec jest <路径片段>

# E2E（需先 pnpm run build && pnpm run native:electron）
cd tests/e2e && pnpm exec playwright test --config=playwright.ci.config.ts specs/<文件>.spec.ts
```

### IPC 报「Invalid payload」/ `INVALID_REQUEST`

主进程会用 `@clarityokr/contracts` 中的 Zod schema 校验渲染进程发来的请求。

1. 确认 contracts 已重新构建：`pnpm run build:contracts`。
2. 确认 main 与 renderer 都用的是同一份构建产物。
3. 对照 `packages/contracts/src` 中对应通道的 schema。

### 渲染进程看不到调试日志

`ng build`（`pnpm run build`、`pnpm dev`、CI、安装包）使用生产配置，日志级别为 ERROR。需要 DEBUG 日志时，用 `pnpm --filter @clarityokr/renderer run serve` 单独调试界面，它使用开发配置。

## 寻求帮助

请在 [Issues](https://github.com/Jackela/ClarityOKR/issues) 中搜索或新建问题，并附上：

- 应用版本，或提交 SHA；
- 操作系统；
- 复现步骤；
- `main.log` 中的相关行。

安全问题请按 [SECURITY.md](../SECURITY.md) 私下报告。
