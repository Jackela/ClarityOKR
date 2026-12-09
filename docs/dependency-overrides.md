# 依赖 override 与暂缓的升级

本文记录 `package.json` 里 `pnpm.overrides` / `pnpm.patchedDependencies` 每一条存在的原因、卡在哪个上游、什么时候可以删，以及因上游不支持而暂缓的主版本升级。它取代 [#204](https://github.com/Jackela/ClarityOKR/issues/204) 与 [#236](https://github.com/Jackela/ClarityOKR/issues/236) 的跟踪。以下状态核对于 2026-12-09（npm registry 最新版本）。

所有 override 都只作用于开发 / 构建工具链（Jest 覆盖率、electron-builder 打包、`@electron/rebuild`），安装包里的生产依赖不经过它们。安全审计门槛见 `scripts/security-audit.mjs`：任何 high / critical 都会让 CI 失败。

## 现有 override 与补丁

| override / 补丁                         | 去掉后 `pnpm audit` 命中                                                                                                                                                                   | 卡在哪个上游（2026-12-09 最新）                                                                                                                        | 删除条件                                                                                                             |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `tar@<8.1.5` → `^8.1.5`                 | 21 high（tar 7.5.24，例如 [GHSA-mhqm-9wj8-w7r4](https://github.com/advisories/GHSA-mhqm-9wj8-w7r4)），只在 tar ≥ 8 修复                                                                    | `app-builder-lib` 26.18.0（electron-builder latest）与 `node-gyp` 13.1.0（latest；`@electron/rebuild` 4.2.1 用 12.4.0）都声明 `tar ^7.5.7`             | electron-builder 正式版与 node-gyp 都声明 tar ≥ 8（electron-builder 27.0.0-alpha 已改为 `tar ^8.0.0`，尚未发正式版） |
| `patches/node-gyp@12.4.0.patch`         | —（跟随 tar override）                                                                                                                                                                     | tar 8 的 `extract()` 不再返回可写流；node-gyp 下载 Electron 头文件时改为 `tar.extract({ input })`，解出的 125 个头文件与 tar 7 完全一致                | 与 tar override 一起删除，或 node-gyp 自己支持 tar 8                                                                 |
| `glob@>=9.0.0 <14.0.2` → `^14.0.2`      | +4 moderate：glob 10.5.0 [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4)、glob 13.0.7 [GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c) 等 | Jest 30.5.2（latest）的 `@jest/reporters` 等要 `glob ^13.0.6`；`babel-plugin-istanbul` 8.0.0 → `test-exclude` `^7`（最新 8.0.0 也只要 `glob ^13.0.6`） | Jest 与 `test-exclude` 链自己解析到 glob ≥ 14.0.6                                                                    |
| `minimatch@>=7.0.0 <11.0.1` → `^11.0.1` | +4 moderate：minimatch 9.0.9 / 10.2.6 [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249)、[GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4)   | `app-builder-lib` 26.18.0 要 `minimatch ^10.2.5`，并把 `@electron/universal` 钉在 2.0.3（`^9.0.3`）；`test-exclude` 8.0.0 要 `^10.2.2`                 | electron-builder 正式版（27.0.0-alpha 已是 `^11.0.1`）与 `test-exclude` 都解析到 minimatch ≥ 11.0.1                  |

### 已删除

| override                     | 删除于 | 依据                                                                                                             |
| ---------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------- |
| `cross-spawn@>=7.0.0 <7.1.0` | #226   | 所有使用方声明 `^7.0.x`，不带 override 也解析到 7.1.2                                                            |
| `ws@>=8.0.0 <8.23.1`         | #255   | 唯一使用方 `jsdom` 26（`jest-environment-jsdom` 30.5.2）声明 `ws ^8.18.0`，不带 override 也解析到已修复的 8.23.1 |

### 未用 override 处理的已知问题（moderate / low，不拦 CI）

- **glob 7.2.3**（moderate，[GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g)）：来自 `@electron/asar` 3.4.1，被 `app-builder-lib` 26.18.0 精确钉住（`@electron/universal` 2.0.3、`electron-winstaller` 5.4.0 也用 3.4.1）。Dependabot 的安全更新无法跨主版本提升这个间接依赖（run 48021750383 失败）。
  - 评估过直接升级：修复版 `@electron/asar` 4.3.4 已用 `glob ^14.0.2`，但它是只提供 ESM 的新主版本（Node ≥ 22.12）；`app-builder-lib` 用动态 `import()` 加载它，而 `@electron/universal` 2.0.3 用 `require()` 加 `default` 导出。electron-builder 26.x 没有使用 asar 4 的正式版，只有 27.0.0-alpha（`@electron/asar ^4.3.2`、`@electron/universal ^3.0.6`）。
  - 结论：不对打包器的精确依赖做跨主版本 override，也不升到 alpha。glob 只在打包时列文件，不进安装包。**electron-builder 27 发正式版后**整体升级，同时复查 tar / minimatch 两条 override。
- **minimatch 11.0.9**（low，[GHSA-3924-r96c-gp9w](https://github.com/advisories/GHSA-3924-r96c-gp9w)）：Jest → `test-exclude` → glob 14 → minimatch `^11.0.x`，上游发布 11.0.10+ 的解析后自然消失。

## 暂缓的主版本升级（上游支持后再升）

| 升级                                 | 卡点（peer 范围，2026-12-09）                                                                                                                                                                                                                                                                                               | Dependabot                                                                            | 何时升                                                                                            |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| TypeScript 6.0 → 7.x（latest 7.0.2） | `@angular/compiler-cli` 22.3.2 与 `@angular/build` 22.3.0 要 `typescript >=6.0 <6.1`（22.4.0-next.0 也一样）；`typescript-eslint` / `@typescript-eslint/parser` 8.75.0 要 `>=4.8.4 <6.1.0`；`ts-jest` 29.4.15 要 `>=4.3 <7`。TS 7（原生实现）没有 JS 编译器 API，Angular 的 `readConfiguration` 直接报错，见 #235 的红色 CI | `.github/dependabot.yml` 忽略 `typescript` 的 semver-major；6.x 的 minor / patch 照常 | Angular（compiler-cli / build）、typescript-eslint、ts-jest 的 peer 都包含 7.x 后，单独开 PR 升级 |
| `@types/node` 24 → 26                | 不是上游阻塞：类型主版本必须与运行时 Node 主版本一致（CI / 发布用 Node 24，Electron 45 内置 Node 24），见 #172                                                                                                                                                                                                              | 忽略 semver-major                                                                     | 运行时升到对应 Node 主版本时                                                                      |
| Electron 主版本                      | 不是上游阻塞：主版本单独规划（44 → 45 是 #154）                                                                                                                                                                                                                                                                             | 忽略 semver-major                                                                     | 按计划                                                                                            |

## 复查方法

升级 Jest、`babel-plugin-istanbul` / `test-exclude`、electron-builder、`@electron/rebuild` / node-gyp 或 jsdom 时，逐条去掉 override 探测：

1. 用 `packageManager` 指定的 pnpm（9.15.9）在干净的 worktree 里删掉一条 override，执行 `pnpm install --no-frozen-lockfile`。
2. `pnpm audit` 与 `pnpm run audit:security`；再删掉 `pnpm-lock.yaml` 全量重新解析一次，确认结果相同。
3. 没有新增公告就删掉这条 override，并在本文「已删除」表补一行；涉及打包工具时，对比 `.deb` 的 `app.asar` 与 main 一致。

TypeScript 7：`npm view @angular/compiler-cli peerDependencies.typescript`、`npm view typescript-eslint peerDependencies.typescript`、`npm view ts-jest peerDependencies.typescript` 都包含 7.x 时再升级。
