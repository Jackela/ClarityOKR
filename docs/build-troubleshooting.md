# 构建故障排查

运行时问题见 [troubleshooting.md](./troubleshooting.md)，CI 问题见 [ci.md](./ci.md)。

## 先确认环境

```bash
node --version   # >= 24（engines.node；.nvmrc 固定了具体版本）
pnpm --version   # 9.x（packageManager；建议 corepack enable）
pnpm install --frozen-lockfile
pnpm run build   # contracts → main → renderer
```

构建成功后，应能看到以下文件：

- `packages/contracts/dist/index.js`
- `app/main/dist/main.js`
- `app/main/dist/bootstrap/preload.cjs`
- `app/renderer/dist/index.html`

## 常见错误

### Cannot find module '@clarityokr/contracts'

contracts 包还没有构建。main 和 renderer 都依赖它的 `dist`，构建要按顺序来：

```bash
pnpm run build:contracts
pnpm run build:main
pnpm run build:renderer
```

`pnpm run build` 已经按这个顺序执行。`build:parallel` 会先并行构建 contracts 和 main，再构建 renderer。

### TypeScript 报错（TSxxxx）

```bash
pnpm run typecheck   # tsconfig.typecheck.json，覆盖全部包与测试
```

### 内存不足（Reached heap limit）

```bash
export NODE_OPTIONS=--max-old-space-size=4096   # Windows: set NODE_OPTIONS=...
pnpm run build
```

CI 构建时用的也是这个值。

### `NODE_MODULE_VERSION` 不匹配 / better-sqlite3 加载失败

better-sqlite3 是原生模块，Node（Jest）和 Electron 需要各自编译的版本：

```bash
pnpm run native:node       # 跑 unit / integration 之前（test:unit、test:integration 会自动执行）
pnpm run native:electron   # 启动 Electron、跑 E2E 之前（pnpm dev、test:e2e 会自动执行）
```

`scripts/ensure-native.mjs` 会检查当前编译的版本，只有需要时才重新编译。

### Windows：node-gyp 找不到 Visual Studio

pnpm 9 自带的 node-gyp 认不出 Visual Studio 2026。在 PowerShell 中运行：

```powershell
./scripts/setup-windows-native-build.ps1
```

它会安装 node-gyp 12.x 并设置 `npm_config_node_gyp`。不要设置强制 VS 2022 的 `msvs_version`。详见 [ci.md](./ci.md#windows-原生模块工具链)。

### `check-renderer-env` 失败

`build:ci` 构建完会检查界面包是否为生产配置（`environment.prod.ts`）。失败通常说明：

- `angular.json` 的 `fileReplacements` 或 `defaultConfiguration` 被改动过；
- 或者用 `--configuration development` 构建了界面。

修复这两处之一后，重新执行 `pnpm run build:ci`。

### `ng serve` 端口 4200 被占用

只有单独调试界面（`pnpm --filter @clarityokr/renderer run serve`）时才会用到 4200 端口。结束占用该端口的进程，或改用 `ng serve --port <其他端口>`。

### 构建成功但运行异常（旧产物）

```bash
pnpm run clean          # 删除 contracts / main 的 dist 与 tsbuildinfo，以及 app/renderer/dist
rm -rf app/renderer/.angular   # 如果存在 Angular 缓存目录
pnpm run build
```

增量构建会依赖 `tsconfig.build.tsbuildinfo`。只删除 `dist` 而保留 tsbuildinfo 时，`tsc` 可能认为无需重新构建，所以请用 `pnpm run clean`。

最后手段：删除所有 `node_modules`，再执行 `pnpm install --frozen-lockfile`。

### 打包（`pnpm run build:electron`）

- **报 `missing … run pnpm run build first`**：`scripts/stage-app.mjs` 需要先有构建产物。
- **安装包输出位置**：`dist/`。
- **本地签名**：本地没有证书时，设置 `CSC_IDENTITY_AUTO_DISCOVERY=false`，得到未签名包。正式发布请走 [Release 工作流](./release.md)。

## 调试

```bash
pnpm exec tsc --showConfig -p packages/contracts/tsconfig.build.json
cd app/renderer && pnpm exec ng build --verbose
pnpm why <包名>
```
