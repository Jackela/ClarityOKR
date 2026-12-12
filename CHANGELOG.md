# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- 可以在应用里设置 AI 服务密钥（[#234](https://github.com/Jackela/ClarityOKR/issues/234)）：主窗口标题卡新增「AI 服务密钥」入口，向导遇到「缺 key」时报错卡片里也有「设置 AI 服务密钥」按钮。密钥经系统加密（Electron safeStorage）后保存在这台电脑上，不回传到界面、不写入日志；环境变量 `LLM_API_KEY` 仍然优先，应用里保存的那份作为后备。这台电脑不能加密时不会改用明文保存（只能用环境变量）；已保存的密钥读不出来时按「缺 key」处理，可以在对话框里「清除」。旧的 `~/.clarityokr/llm-config.enc` 不读也不改

### Internal

- 仅 E2E：主窗口提醒用例把当前 OKR 的关键结果 `created_at` 固定为 `2026-10-16`，并重新加载主窗口（与便签侧 `seed()` 相同）。「7 天未更新」读的是已加载的详情，tick 只更新时钟和 OKR 列表。原先用启动时的墙上时间，加 7 天后在季度结束前约三周会落进本季度最后 14 天，N53 改显示「即将结束」，「去复盘」打开当前 OKR。2026-12-11 的 CI 因此在 `reminders.spec.ts` 失败。产品代码未改。
- 文档：README 指向代理技能仓库 Jackela/clarityokr-skill，并说明安装其中的 `clarityokr/` 目录；行为准则的执行联系方式改为维护者公开邮箱；SECURITY 写明个人公开仓库不能打开密钥扫描的有效性检查和非提供商模式。
- 文档：新增 `docs/manual-device-checklist.md`，列出发版前仍需在真机上确认的项目（macOS 托盘菜单、Windows 托盘右键菜单、托盘图标外观、Linux 托盘、真正无托盘的桌面、真实注销 / 关机、SmartScreen、Gatekeeper、代码签名与公证）及各自不能在 GitHub 托管机器上自动化的原因，并列出已自动化的项；取代 [#200](https://github.com/Jackela/ClarityOKR/issues/200) 的跟踪。签名证书只列出，不购买、不注册。
- 清理契约里的遗留字段（[#250](https://github.com/Jackela/ClarityOKR/issues/250)）：删除从未写入的 `manualEdits`（`ManualEditRecord`，编辑历史已在 #29 停用，由进度和复盘记录取代）与没有任何处理器、preload 或界面调用的 `clarityokr:session:persist`（`SESSION_PERSIST`，会话由主进程的 SQLite 仓库保存）。连带删除主进程的空实现 `recordEdit`、未使用的 `DatabaseRow`，界面上自 #29 起不可能出现的「含手动修改」标签及其中英文文案，以及 E2E 里清理旧 JSON 持久化文件的辅助函数（E2E 早已用每个测试独立的 `E2E_DB_PATH`）。旧数据里带 `manualEdits` 的对象仍可解析，该字段会被忽略。E2E 254 张截图与 main 逐像素相同。
- 依赖：Angular 框架组 22.3.0 → 22.3.2（`@angular/animations`、`common`、`compiler`、`core`、`forms`、`platform-browser` 与 `compiler-cli` 一起升级；`@angular/cli` / `@angular/build` 最新仍是 22.3.0）。界面截图 254 张与 main 逐像素相同；安装包 `app.asar` 只有界面打包产物 `app/renderer/dist/main.js` 变化。
- 依赖安全（仅测试工具）：删除 `pnpm.overrides` 中的 `ws@>=8.0.0 <8.23.1` → `^8.23.1`。唯一的使用方 `jsdom` 26（经 `jest-environment-jsdom` / `jest-preset-angular`）声明 `ws ^8.18.0`，不带这条 override 时 lockfile 与无 lockfile 全量重新解析都得到已修复的 ws 8.23.1，`audit:security` 结果不变（0 high / 0 critical）。若将来有使用方把 ws 钉在 8.23.1 以下，`audit:security` 会以 high 拦下，届时恢复（[#204](https://github.com/Jackela/ClarityOKR/issues/204)）。
- 文档：新增 `docs/dependency-overrides.md`，逐条记录 `pnpm.overrides` / node-gyp 补丁的原因、上游阻塞点与删除条件，以及暂缓的 TypeScript 7 升级（Angular 22.3 与 typescript-eslint 8.75 的 TypeScript peer 仍为 `<6.1`，上游支持后再升）；取代 [#204](https://github.com/Jackela/ClarityOKR/issues/204) 与 [#236](https://github.com/Jackela/ClarityOKR/issues/236) 的跟踪。README 文档索引与 `.github/dependabot.yml` 的忽略注释指向该文档。
- 安装冒烟（#200）：在 GitHub 托管机器上用真实的系统输入驱动已安装的应用。macOS（System Events）：托盘图标确实出现在菜单栏、真实点击 Dock 图标叫回隐藏的便签、真实按下 ⌘Q 退出、Dock 图标菜单的「退出」退出（退出码 0、数据库完好）；Windows（UI Automation + 真实鼠标）：在通知区域（或隐藏图标浮层）找到托盘图标，真实左键点击叫回便签。仍需真机的项见 `docs/manual-device-checklist.md`。

## [0.3.9] - 2026-12-08

### Fixed

- 发布版的界面现在真正按「生产」配置构建：此前 `angular.json` 没有为生产构建替换环境文件，安装包里的界面一直用的是开发配置（`production: false`、日志级别 DEBUG）。现在 `ng build`（含 CI、Release 与安装包）默认使用 `environment.prod.ts`（`production: true`、日志级别 ERROR），`ng serve` 本地开发仍用 `environment.ts`。日志级别也改为在界面启动时就生效（原先在启动完成后才设置，启动阶段的调试日志总会输出）。用户可见的变化：开发者工具控制台不再输出调试 / 信息级日志；澄清向导若遇到不合法的状态跳转，会记录错误并停留在当前步骤，而不是抛出异常。界面外观不变。构建后会检查界面包确实带着生产配置（`scripts/check-renderer-env.mjs`，CI 的 `build:ci` 与 `test:release-config` 都会执行）。

### Internal

- 开发依赖 patch 更新（Dependabot [#253](https://github.com/Jackela/ClarityOKR/pull/253)，取代 [#251](https://github.com/Jackela/ClarityOKR/pull/251) 和 [#247](https://github.com/Jackela/ClarityOKR/pull/247)）：`@playwright/test` 1.65.1 → 1.65.2、`globals` 17.14.0 → 17.15.0、`prettier` 3.10.1 → 3.10.2、`baseline-browser-mapping` → 2.11.43。`@angular/compiler-cli` 仍为 22.3.0：Dependabot 只把它单独升到 22.3.2，但 22.3.2 要求 `@angular/compiler` 22.3.2（精确版本），与其余 Angular 22.3.0 包不配套；Angular 整体升 22.3.2 会改动界面构建，需要单独 PR 并做截图对比。lockfile 在最新 main 上用 pnpm 9.15.9 重新生成，只有上述包的版本变化。安装包内容不变。
- 依赖安全（仅构建 / 测试工具，安装包内容不变）：`pnpm.overrides` 新增 `tar@<8.1.5` → `^8.1.5`、`ws@>=8.0.0 <8.23.1` → `^8.23.1`，修复 12-02 之后公布的 tar 7.x 一批高危公告（如 [GHSA-mhqm-9wj8-w7r4](https://github.com/advisories/GHSA-mhqm-9wj8-w7r4)，经 `electron-builder` / `app-builder-lib` / `@electron/rebuild` → `node-gyp` 引入）和 ws [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr)（经 `jsdom` 引入）；此前 `audit:security` 因 41 个 high 失败。tar 8 是新 API：`node-gyp` 12.4.0 下载 Electron 头文件时把 `tar.extract()` 当可写流用，会报 `extract needs input or file`，因此用 `pnpm patch`（`patches/node-gyp@12.4.0.patch`）改为 `tar.extract({ input })`，解出的 125 个头文件与 tar 7 完全一致。上游放开 tar 8 后删除 override 和补丁（[#204](https://github.com/Jackela/ClarityOKR/issues/204)）。
- Installer: `scripts/stage-app.mjs` now pins every production package to the exact version in `pnpm-lock.yaml`: direct deps as exact versions in the staged `package.json`, transitive ones via npm `overrides`. Before, `npm install --omit=dev` ignored the lockfile and took the newest in-range versions on the day of the build. If a package resolves to two versions, staging fails instead of silently floating. The .deb `app.asar` contents are identical apart from the staged `package.json` (T-25).
- 依赖 minor / patch 全量更新（T-25）：Electron 45.4.1 → 45.5.0（Chromium 156.0.8078.100 → 156.0.8078.109，内置 Node 仍为 24.22.3）、`lru-cache` `^11.2.7` → `^11.5.4`（锁定 11.5.3 → 11.5.4）、`nock` 15.0.6 → 15.0.7（仅集成测试，带上 `@mswjs/interceptors` 0.45.12 → 0.45.14）；`.nvmrc` 24.19.0 → 24.23.0（Node 24 最新 patch；CI / 发布的 `NODE_VERSION: '24'` 本就取最新 24.x，`engines` `>=24.0.0` 为下限不变）；`packageManager` pnpm 9.0.0 → 9.15.9（CI 安装的 `pnpm@9` 即 9.15.9；本地需 pnpm ≥ 9.15.9，否则 pnpm 报 `ERR_PNPM_BAD_PM_VERSION`）。`.github/dependabot.yml`：新增忽略 `typescript` 主版本（TypeScript 7 不提供 JS 编译器 API，Angular 22.3 / typescript-eslint 8.74 不支持，[#235](https://github.com/Jackela/ClarityOKR/pull/235) 失败，跟踪 [#236](https://github.com/Jackela/ClarityOKR/issues/236)）。Angular 已是最新 22.3.0；`@types/node` 24.x 已是最新 24.19.4（26 按既有策略不升，须与运行时 Node 24 一致）。E2E 254 张截图与 main 逐像素相同；`.deb` 的 `app.asar` 文件清单相同，内容只有 `package.json` 中 `lru-cache` 的版本范围不同（安装包里的 lru-cache 本来就是 11.5.4）。
- 仅 E2E（[#200](https://github.com/Jackela/ClarityOKR/issues/200)）：新增 `tests/e2e/specs/closed-loop/shell-recall-no-tray.spec.ts`，在真实 Electron 主进程上覆盖原本只在真机清单里的两项：`activate`（macOS 点 Dock 图标时 Electron 发出的事件）把隐藏的便签叫回；N15（无托盘 + 最后一个可见窗口）——经 `__clarityokrE2E.dropTray()` 去掉托盘、隐藏主窗口后，便签「隐藏」按钮的 aria-label / 提示改为「退出 ClarityOKR（没有托盘图标，隐藏后无法唤回）」，没有未保存内容时直接退出，有未保存复盘时先弹退出确认（「继续编辑」不退出、「放弃并退出」退出）。不截图，产品代码未改。
- 依赖安全（[#204](https://github.com/Jackela/ClarityOKR/issues/204)）：删除 #218 加的 `pnpm.overrides` `cross-spawn@>=7.0.0 <7.1.0` → `^7.1.2`。所有使用方声明的都是 `^7.0.x`（eslint `^7.0.2`、Jest 的 execa `^7.0.3`、`@electron/rebuild` / electron-builder 的 `@malept/cross-spawn-promise` `^7.0.1`），不带 override 时 lockfile 仍为 cross-spawn 7.1.2，无 lockfile 全量重新解析也得到 7.1.2，`pnpm audit` 仍为 0（[GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) 不受影响）。glob、minimatch 两条 override 上游仍未跟上，保留。lockfile 只少了 overrides 中的这一行；打出的 `.deb` 中 `app.asar` 与 main 一致
- 将开发依赖组升级（Dependabot [#220](https://github.com/Jackela/ClarityOKR/pull/220)，取代被 Dependabot 关闭的 [#217](https://github.com/Jackela/ClarityOKR/pull/217)）：`@typescript-eslint/eslint-plugin` / `parser` 8.73.0 → 8.74.0、`@types/node` 24.19.2 → 24.19.4、`eslint-config-prettier` 10.1.8 → 10.1.9、`baseline-browser-mapping` 2.11.39 → 2.11.41（声明 `^2.11.40`）。`tests/performance` 已由 #221 移除，不再随本次升级。均只在开发 / 构建链上；打出的 `.deb` 中 `app.asar`（含 renderer 构建产物）与 main 逐文件一致，界面不变
- 依赖安全：`pnpm.overrides` 新增 `cross-spawn@>=7.0.0 <7.1.0` → `^7.1.2`，修复 [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)（critical，Windows 上 spawn 批处理文件时的命令注入；2026-12-01 发布后 CI 的 `audit:security` 在 main 与所有 PR 上都会拦下）。cross-spawn 7.0.6 → 7.1.2 只在开发 / 构建链上（eslint、Jest 的 execa、`@electron/rebuild`、electron-builder），`@clarityokr/main` / `renderer` / `contracts` 的生产依赖里没有它，安装包不含它；打出的 `.deb` 中 `app.asar` 与 main 一致。`pnpm audit` 1 critical → 0
- 仅安装冒烟（[#200](https://github.com/Jackela/ClarityOKR/issues/200)）：`Install smoke` 在真实安装的应用上（Windows NSIS、macOS arm64 / x64、Linux deb / AppImage）新增窗口外壳检查。第二次启动时：日志中没有「Could not create the tray icon」，且只剩便签可见时 `hideQuits` 为 false（托盘在，N15 不触发）；隐藏便签后发出 `activate`（macOS 点 Dock 图标）会叫回便签，macOS 上 `app.dock` 存在；再启动一次已安装的可执行文件（系统单实例锁），新进程以退出码 0 交给已运行的应用，便签被叫回，原进程继续运行。仅 Windows 增加第三次启动：复盘有未保存修改时依次发出 `query-session-end` / `session-end`（模拟注销 / 关机，N16 / N22），随后的退出不弹确认、退出码 0，未保存内容写入 `drafts/sticky.json`（#110），数据库 `integrity_check` 仍为 ok。用例总超时 300 s → 420 s（×SLOW）。产品代码未改。
- Angular 22.2 → 22.3（T-17，取代 Dependabot [#206](https://github.com/Jackela/ClarityOKR/pull/206) / [#207](https://github.com/Jackela/ClarityOKR/pull/207)）：`@angular/{animations,common,compiler,core,forms,platform-browser,platform-browser-dynamic,router}` 22.2.6 → 22.3.0，`@angular/{build,cli}` 22.2.7 → 22.3.0，`@angular/compiler-cli` 22.2.6 → 22.3.0，`baseline-browser-mapping` ^2.11.38 → ^2.11.39。两个 Dependabot PR 各自只升了一半：`@angular/compiler-cli` 依赖同版本 `@angular/compiler` 的内部导出，单独升任一边 `build:ci` 都失败。`.github/dependabot.yml` 新增 `angular` 组（`@angular/*`，生产 + 开发依赖一起，仅 minor / patch），避免再拆开。渲染进程源码与样式未改；`.deb` 的 `app.asar` 文件清单与 main 相同（1252 个），内容上只有 `app/renderer/dist/main.js`（打包进去的 Angular 运行时）不同；`styles.css`、`index.html`、`polyfills.js` 逐字节相同。
- 仅 E2E（[#195](https://github.com/Jackela/ClarityOKR/issues/195)）：`fixMainContentSize` 改为按 Playwright 的 `electronApp.browserWindow(main)` 取「承载主窗口页面的那个窗口」来固定 1200×771 客户区，不再取「第一个非置顶窗口」（便签关掉「窗口始终在最前」、多开一个窗口或 DevTools 时会选错）；传入便签页面（`?view=sticky`）直接报错。新增 `tests/e2e/specs/ui/main-window-size.spec.ts`：便签置顶关闭再加一个普通窗口（共 3 个非置顶窗口）时只改主窗口尺寸，其余窗口尺寸不变；传便签页面会被拒绝。产品代码未改。
- 仅测试 / 工具（T-26 PR-I）：删除不会被执行、也无人引用的测试资产——`tests/e2e/archive/debug/` 6 个调试 spec（`testDir` 为 `./specs`，从未运行）、`tests/e2e/perf/clarify-okr.metrics.ts`（无 runner）、`tests/e2e/flaky-tests.config.ts`、`tests/e2e/fixtures/retry-fixtures.ts`、`tests/e2e/helpers/{angular-dom,cleanup,mock-manager}.ts`、`tests/component/okr-sticky/` 2 个组件 spec（不在任何 Jest 配置的 roots / testMatch 内，从未运行），以及 `tests/integration/` 下旧的 `jest.config.{minimal,simple}.cjs`、`list-tests.cjs`、`resolver.cjs`、`ts-jest-transformer.cjs`、`setup.ts`（实际使用的是 `jest.config.cjs` + `setup.cjs`）。E2E 用例集不变（68 个），产品代码未改。
- 仅脚本 / 工具（T-26 PR-J）：删除过时脚本 `scripts/run-fix-tests.sh`（写死 `/mnt/d` 路径、引用已删除的 spec）和 `scripts/browser-automation-review.mjs`（无任何引用）；删除空壳 workspace `tests/performance`（jest 的 `roots` 指向不存在的 `benchmarks/`，`pnpm run test:performance` 只会报 “No tests found”）及根脚本 `test:performance`、`pnpm-workspace.yaml` 条目和发布文档里的对应命令；`scripts/original-source-*.cjs` 注释里过时的 “Jest 29” 改为不写版本（当前为 Jest 30）。产品代码未改。
- 仅 CI（T-26 PR-K）：删除不起作用的 CI 步骤——Codecov 上传（仓库没有 `CODECOV_TOKEN`，且 `fail_ci_if_error: false`，每次都静默空跑；README 无 Codecov 徽章 / 链接）；`build-release` 里的 Windows / macOS 签名准备步骤（仓库未配置任何签名 secret，且构建步骤设了 `CSC_IDENTITY_AUTO_DISCOVERY=false`，从未签过名；正式签名由 `release.yml` 的 `CSC_*` 负责，未改）；`ci.yml` 与 `install-smoke.yml` 的 Linux 依赖里不再安装 `rpm`（打包目标只有 AppImage + deb）。`playwright.ci.config.ts` 删掉指向不存在目录的 `testIgnore: ['**/review/**']` 和 2025-03 的过时注释，E2E 用例集不变（68 个）。7 个必需检查名称不变。
- 仅 contracts 内部 + 测试（T-26 PR-D）：删除 `packages/contracts/src/retry.utils.ts`（147 行，包入口未导出、产品代码无引用，与 `retry.ts` 重复）及其测试 `tests/unit/contracts/retry-utils.spec.ts`。为保持 contracts 目录覆盖率闸门（阈值不变），给仍在使用的代码补了 3 组边界测试：`parseRegenerateKrsRequest` 缺 `okrId` / `krIds` 元素超长、`isKrStale` 时间戳无法解析、`formatLocation([])` / `parseLocation('')` / `parseLocation('(根)')`。contracts 覆盖率（语句/分支/函数/行）98.01/95.63/100/100 → 98.53/96.37/100/100。`coverage-gate.test.mjs` 的源文件清单断言改为检查嵌套目录里的 `closed-loop-ipc/validators.ts`。产品行为未改。
- 仅渲染进程内部（T-26 PR-C1）：删除没有任何文件导入、也不在打包产物里的源码——`clarification/interfaces/clarification-state.interface.ts`、`shared/types/`（`aria.types`、`common.types`、`index`）、`shared/utils/`（`animation.utils`、`aria.utils`、`index`）和无人使用的 barrel `shared/{components,pipes,services}/index.ts`。`ng build` 产物与 main 逐字节相同，界面无变化。
- 仅依赖清理（T-26 PR-E）：删除未使用的依赖——渲染进程 `@ngrx/component-store`、`@angular/router`、`@angular/platform-browser-dynamic`、`zod`（渲染进程自身不导入；contracts 里的 zod 仍由 `packages/contracts` 自己的依赖提供）、`jsdom`（Jest 实际用的是 `jest-environment-jsdom` 自带的 jsdom 26）、`@ampproject/remapping`；根目录 `@ampproject/remapping`、`istanbul-lib-source-maps`；`tests/integration` 的 `jest-resolve`（唯一使用者 `resolver.cjs` 已在 #219 删除）。同时删除 `.npmrc`（唯一一行是为早已移除的 Karma 公开提升 `@ampproject/remapping`）。`pnpm-lock.yaml` 只有删除（−245 行），无版本变化；`ng build` 产物与 main 逐字节相同。
- 仅渲染进程内部 + 测试（T-26 PR-C2）：删除从未进入打包产物、只被自身测试使用的组件和服务及其测试——`okr-sticky/components/okr-{actions,feedback,header,view-mode}`（含 `okr-feedback.scss`、`okr-feedback.types.ts`、`types.ts`）、`shared/components/{card,input,loading-spinner}.component.ts`、`success-celebration.*`（6 个文件）、`core/error-boundary.{component,handler,service,types}.ts` 与 `core/index.ts`、`lib/retry-timeout.ts`（+ `tests/unit/lib/retry-timeout.spec.ts`，并从单元测试 roots 去掉空目录）、`clarification/services/llm-gateway.service.ts`。仍在使用的 `GlobalErrorHandler` 测试从 `error-handling.test.ts` 移到 `core/error-handler.test.ts`（用例不变）；`llm-gateway-contract.test.ts` 只保留生产实际使用的 `IpcLlmGateway`。`ng build` 产物与 main 逐字节相同，界面无变化。
- 仅主进程内部（T-26 D-02 非安全部分）：删除从未被主进程入口（`main.ts` / `preload.ts` / `test-mode.ts`）加载、只被测试引用的代码——`core/error-boundary{,.class,.strategies,.types}.ts`（主进程版 ErrorBoundary，从未接入）及其测试，和只有转出口、无人使用的 barrel `core/index.ts`、`config/index.ts`、`persistence/index.ts`、`test-mode/index.ts`、`services/okr-agent.service.types.ts`；两个测试改为直接从 `core/logger`、`test-mode/global` / `test-mode/types` 导入。安全 / 加密相关的未接入代码（secure-storage、encryption、env.ts）不在本次范围。产品行为未改。
- 仅开发工具（T-26 PR-A）：ESLint 8（已停止维护）→ 10，`.eslintrc.cjs` + `.eslintignore` 改为 flat config `eslint.config.mjs`，规则与被检查的文件不变（与 main 上 ESLint 8 检查的文件集合逐一相同）；删除未使用的 `eslint-plugin-import`、`eslint-import-resolver-typescript` 和无人引用的 `tsconfig.eslint.json`，新增 `@eslint/js`、`globals`；`app/renderer`（原 ESLint 9）与 `packages/contracts`（原 8）统一为 10，workspace 的 `lint` 脚本去掉 flat config 不再支持的 `--ext`。ESLint 10 推荐规则新发现的 6 处已修：3 处 `no-useless-assignment`（渲染进程里 `try` / `switch` 前多余的初始值，`let ok = false` → `let ok: boolean` 等，逻辑不变）、3 处 `preserve-caught-error`（`encrypted-storage.service.ts` 重新抛出的错误带上 `cause`）；删除 26 条 ESLint 现在会报告的「未使用的 eslint-disable」注释（大多在测试里，规则本来就对测试关闭）。
- 仅 E2E（T-26 PR-F）：`interview-flow.spec.ts` 里两处固定等待（共 2 秒）改为等条件——启动后等「目标」输入框出现，点击「开始澄清」后用 `expect.poll` 等 mock 服务器收到请求。其余 `waitForTimeout`（`draft-restore` ×5、`export-held-save` ×1）是「确认某件事**没有**发生」的宽限等待，或等渲染进程上报到达主进程（没有可观察的信号），保留不动。
- 仅主进程内部（T-26 D-02 安全部分）：删除从未接入运行时的加密 / 密钥存储代码——`services/secure-storage/*`（含 [#185](https://github.com/Jackela/ClarityOKR/pull/185) 迁移到 Electron 异步 `safeStorage` 的 `safe-storage-crypto.ts` 及其同步回退）、`encryption.service.ts`、`encrypted-storage.service.ts`、`secure-storage.service.ts`、`env.ts`、`core/encryption-port.ts` 及只测它们的测试和 Jest mock。所有已发布版本（v0.2.0–v0.3.8）的主进程入口都不会加载这些代码，任何已发布版本（v0.2.0 起）的数据都没有经过它加密，删除不会让任何数据变得不可读；开发期（首个发布之前）可能留下的 `~/.clarityokr/llm-config.enc` 只是不再被读取，没有任何影响。`okr-agent.service.spec` 的「去掉末尾斜杠」用例改为通过 `LLM_BASE_URL` 真正测试 `app-config` 的去斜杠逻辑（原先调用的 `setFallbackConfig` 对被测服务不起作用）；`startup-database.spec` 中「退役旧数据库不影响 home 目录配置文件」的用例改用合成文件。以后需要时再按需接回。产品行为未改。
- 仅主进程内部重构（T-26 PR-G1）：`ipc/closed-loop-handlers.ts` 的 `registerClosedLoopHandlers`（182 行）拆为纯提取的小函数——通道注册器 `channelRegistrar` 与按领域分组的 `registerOkrChannels` / `registerProgressChannels` / `registerReviewChannels` / `registerExportChannels` / `registerImportChannels` / `registerRevealChannel`（最长 53 行），每个处理函数的代码逐字不变，注册的通道集合与顺序不变；新增集成测试锁定有 / 无可选依赖时的注册顺序（重构前后均通过）。行为未改。
- 仅主进程内部重构（T-26 PR-G4）：`windows/clarification-ipc-router.ts` 的 `ClarificationIpcRouter.registerHandlers`（117 行）拆为每个通道一个处理函数工厂（`clarificationPrompt` / `clarificationRespond` / `llmNextQuestion` / `llmGenerateDraft` / `okrUpdate` / `stickyReopen` / `okrLatest` / `okrGenerate`，最长 34 行），依赖仍在注册时取用，处理函数代码逐字不变，注册的通道、顺序及 `handle` / `on` 方式不变；新增单元测试锁定注册顺序、注册时绑定依赖以及新旧载荷格式的报错（重构前后均通过）。行为未改。
- 仅渲染进程内部重构（T-26 PR-G3）：主窗口「恢复草稿」的 `AppComponent.applyDraft`（103 行、圈复杂度 31）拆出纯提取的 `switchToDraftOkr`（先切换到草稿所属 OKR）、`restoreWizardDraft`（目标与向导步骤）、`restoreIntentField`（回滚时还原目标输入框及其校验状态）、模块级 `noteRowsOfShownOkr`、`focusSoon`，`applyDraft` 降到 48 行、复杂度 20；执行顺序与每段代码逐字不变。行为与界面未改（截图逐像素对比一致）。
- 仅渲染进程内部重构（T-26 PR-G2）：澄清向导的 `reduceClarificationState`（`switch`，圈复杂度 27）改为「每个 action 一个纯函数」的映射表 `ACTION_REDUCERS`，各分支代码逐字搬出，入口函数复杂度降为 2（最高的 `restore` 为 9）；未知 action 类型仍原样返回当前状态（用 `Object.hasOwn` 判断，`toString` / `__proto__` 等也不会误命中）。新增组件测试覆盖未知 action 与直通型 action（重构前后均通过）。行为未改。
- 仅开发脚本（T-27）：根目录 `pnpm dev` 原先指向不存在的 `@clarityokr/desktop` 包，执行后只提示「No projects matched」什么也不做；现改为先 `pnpm run build`、确保 better-sqlite3 为 Electron 编译（`native:electron`），再在 `app/main` 用 `electron --inspect=5858 .` 启动桌面应用（界面为生产构建，与安装包一致）。产品代码未改。
- 仅文档（T-27）：CI / 开发 / 发布文档与当前代码对齐。五份重叠的 CI 文档（`ci-architecture` / `ci-cd-architecture` / `ci-performance-optimization` / `ci-simulation` / `ci-validation-checklist`）与 `testing-ci-scripts` 合并为 `docs/ci.md`，`troubleshooting-guide.md` 并入 `docs/troubleshooting.md`（删除早已不存在的 JSON 文件存储内容，改为 SQLite 数据库、`backups/`、`main.log` 的实际位置）；`docs/releases/clarify-okr-desktop.md` 改写为 `docs/release.md`，描述当前 Release 工作流（tag 推送、`workflow_dispatch` 的 `tag` / `upload` / `ref` dry run、Attach、`SHA256SUMS.txt` 及校验方法、签名 secrets），删除不存在的 `dist:*` 脚本与自动更新内容；`GIT_HOOKS.md` 按 `scripts/setup-hooks.sh` 实际的 6 项检查重写；`build-troubleshooting.md`、`CONTRIBUTING.md`、`tests/e2e/E2E_BEST_PRACTICES.md` 去掉不存在的脚本（`act-run-clarify-okr-e2e.ps1`、`check-env.sh`）、错误的 Node 版本与仓库地址；`CHANGELOG.md` 去掉两处多余空行使其通过 Prettier（历史条目未改）；`docs/release.md` 的校验 / 未签名说明与 `docs/troubleshooting.md` 的用户部分经文字润色（命令、路径与链接不变）。代码未改。
- 仅文档（T-27）：README 与面向用户 / 开发者的入门文档与当前代码对齐。README 重写：开头说明、下载与未签名提示、SHA-256 校验入口、AI 服务配置（目前只读环境变量 `LLM_API_KEY` 等，没有设置界面，应用不保存密钥——原文「API key 加密存入系统钥匙串」「在 `app/main/.env` 配置」均已不成立）、功能（含导入 / 备份、提醒、草稿恢复、主题）、数据位置、已知限制、开发命令与文档索引；删除指向不存在的 `clarify-okr.yml` 的徽章、过时的版本（Angular 20 / TypeScript 5.9）、占位截图、`data/` 目录与热重载等说法。`quickstart.md` 改写为开发者入门（Node 24、`pnpm dev` 实际行为、目录说明、测试命令），删除不存在的首次运行配置界面、`package:dev`、`app/main/.env`、`data/` 等内容。`MANUAL_TEST_CHECKLIST.md` 顶部标注为 2026-03 的历史记录，正文不改。`SECURITY.md` 补上私密报告入口与审计 / 密钥说明，并写明窗口启用 Chromium 沙箱、页面有严格的内容安全策略（CSP）。README 与 SECURITY 的用户文字经润色（命令、路径与链接不变）。代码未改。
- 文档：重写 docs/architecture.md 与组件 README 以对齐现有代码；合并两份澄清状态机文档；更新 contracts 的 clarify-to-okr 说明；删除已失效的持久化/状态迁移/维护记录文档；为历史规格与计划加注说明。

### Known issues

- 「未实测」：以下行为只有自动化测试，尚未在真机上手动验证（真机清单 [#200](https://github.com/Jackela/ClarityOKR/issues/200)；能在 GitHub 托管机器上模拟的部分已由 E2E 与 `Install smoke` 覆盖）
  - 系统托盘图标的真实显示、tooltip 与点击：macOS、Windows、Linux 均未实测
  - 真实 Dock 点击唤回便签、Dock 右键「退出」：macOS 未实测
  - ⌘Q 真实按键（含未保存修改时的确认）：macOS 未实测
  - Windows 真实注销 / 关机时保存草稿并在下次启动提供恢复
  - 下载后的首次安装与启动（SmartScreen / Gatekeeper 提示）未实测
- Windows / Linux 上无法创建托盘图标时，关闭或隐藏最后一个可见窗口会直接退出应用（按钮提示里有说明）
- 安装包未签名（macOS、Windows）
- LLM API key 只能通过环境变量 `LLM_API_KEY` 提供，应用内没有输入入口，也不会把 key 存到磁盘（[#234](https://github.com/Jackela/ClarityOKR/issues/234)）

## [0.3.8] - 2026-11-24

### Fixed

- 没有未保存内容时，从应用外部发起的退出（macOS Dock 右键「退出」、注销 / 关机时系统发起的退出）现在会真正退出，不再关掉窗口后一直留在托盘 / Dock 里（[#199](https://github.com/Jackela/ClarityOKR/issues/199)）。原因：`before-quit` 拦下这次退出后在同一调用栈里立即再次 `app.quit()`，外层被拦下的退出返回时 Electron 复位了「正在退出」状态。现在退出确认推迟到下一轮事件循环（`setImmediate`）再进行。有未保存内容时仍会弹出确认（行为不变）；应用自己的「退出」（菜单 / ⌘Q / 托盘）不受影响。新增 5 个单元测试；`Install smoke` 第二次启动改为用外部 `app.quit()` 退出并断言退出码 0。

### Internal

- CI：被后续 job 下载的产物（`build-artifacts`、`test-results`、`combined-source-coverage`）名字加上 `-${{ github.run_attempt }}`，下载方通过上游 job 的 outputs 取名字（[#211](https://github.com/Jackela/ClarityOKR/issues/211)）。原因：重跑会保留之前各次的同名产物，而 `download-artifact` 按名字（以及按 id）解析时取 id 最大的那个，产物 id 并不随时间递增；PR #210 的 run 45145123045 第 2 次运行里，E2E 上传了新的 `combined-source-coverage`（id 14804309877），Coverage Report 却下载了第 1 次的（id 14805900089），于是重跑后仍报 okr-store branches 88.95%。未重跑的 job 沿用原来的 outputs，下载方总拿到对应那次上传的产物。门槛与检查内容不变
- 修复 main 上 okr-store 目录 branches 门槛偶发 88.95% < 89% 的抖动（[#211](https://github.com/Jackela/ClarityOKR/issues/211)）：`okr-store-repository.ts` 的 `toDocument()` 中「从未编辑 → `lastEditedAt` 为 null」一臂（`updated_at === created_at`）只有 E2E 里草稿的 `generatedAt` 与保存时间落在同一毫秒时才会走到，unit / integration 的注入时钟从不相等。integration 新增一条确定性测试（`createObjective` 后 `lastEditedAt` 为 null，编辑后为编辑时间），该分支不再依赖 E2E 时机；门槛不变、不排除文件，生产代码未改
- 移除主进程未使用的运行时依赖 `dotenv`：源码、脚本、构建配置与 CI 均不导入 / 加载它（`dotenv/config`、`-r dotenv/config` 也无）。lockfile 去掉 dotenv 18.0.10；打出的 `.deb` 与 main 相比，`app.asar` 只少了 `node_modules/dotenv`（7 项，1259 → 1252）以及 `package.json` 依赖表中的这一行，其余内容与 unpacked 文件逐字节一致，应用行为不变
- 移除 `tests/e2e` 未使用的开发依赖 `nock` ^14（E2E 用例、fixtures 与 Playwright 配置均未导入它，LLM 由本地 mock 服务替代）；lockfile 随之去掉 nock 14.0.17 及其独占的 `@mswjs/interceptors` 0.41.9、`@open-draft/*`、`propagate`、`strict-event-emitter`。integration 测试使用的 nock 15.0.6 不变，无运行时改动
- integration 测试的 nock 从 13.5.6 升到 15.0.6（[#170](https://github.com/Jackela/ClarityOKR/issues/170)）：原先升级后 integration jest 在第 11 个套件后报 `MaxListenersExceededWarning`（TLSSocket）并被 SIGSEGV 杀掉。原因是 nock ≥ 14 通过 `@mswjs/interceptors` 修补共享的 http / https / net 核心模块，而 `tests/integration/setup.cjs` 在每个测试文件里都 `import('nock')`（Jest 每个文件一个新的模块注册表），却从不 `nock.restore()`，拦截器逐个文件叠加。`setup.cjs` 的 `afterAll` 加上 `nock.restore()` 后 28 个套件 / 399 个测试全过、无告警；同时去掉 `.github/dependabot.yml` 里对 nock major 的忽略。测试数量与断言不变，生产代码未改
- 依赖安全（[#130](https://github.com/Jackela/ClarityOKR/issues/130)）：`pnpm.overrides` 加两条定向覆盖——`glob@>=9.0.0 <14.0.2` → `^14.0.2`（[GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4)）、`minimatch@>=7.0.0 <11.0.1` → `^11.0.1`（[GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249)）。上游 Jest 30.5.2（glob `^13`）、`babel-plugin-istanbul` → `test-exclude@7`（glob 10 / minimatch 9–10）、`app-builder-lib` 26.18.0（minimatch `^10.2.5`）、`@electron/universal@2.0.3`（minimatch 9）的最新版仍在受影响范围内，只能覆盖。lockfile 去掉 glob 10.5.0 / 13.0.7 与 minimatch 9.0.9 / 10.2.6，`pnpm audit` 从 4 个 moderate 降到 0。两者都只在开发 / 构建链上（Jest 覆盖率、electron-builder 打包时的文件匹配），发布的应用不含它们；用覆盖后的依赖打出的 `.deb` 与 main 打出的文件清单、`app.asar` 内容清单（1259 项）和 unpacked 文件逐字节一致
- Release 工作流的 `workflow_dispatch` 新增可选输入 `ref`（[#183](https://github.com/Jackela/ClarityOKR/issues/183)）：dry run 可以直接构建一个分支或提交（工作流、脚本、源码都来自该 ref），不再需要已有 tag；`tag` 仍必填并仍须与 `package.json` 版本一致（只是不必已存在），`upload` 必须为 false，否则在检出前就失败，「Attach to the Release」任务也会再拒绝一次。tag 推送不读取 `ref`，检出仍是 `refs/tags/<tag>`；版本核对、缺 Windows 工具链脚本时正式发版失败、上传、Attach 条件与 SHA256SUMS 都与之前逐字相同，`scripts/release-config.test.mjs` 新增 3 个守卫测试（其中「正式发版检查同样严格」一项在 main 的 release.yml 上同样通过）
- `Install smoke` 的 macOS x64 改在 Intel runner（macos-26-intel）上原生运行，不再在 Apple 芯片上走 Rosetta（main 上首轮 x64 冒烟因 Rosetta 过慢失败）；冒烟中某一步失败时改为直接结束应用并报告原始错误和失败截图，不再用「退出」收尾而把原错误盖掉；artifact 按 `install-smoke-<linux|win|mac-arm64|mac-x64>` 命名（[#45](https://github.com/Jackela/ClarityOKR/issues/45)）
- 新增 CI 工作流 `Install smoke`（`.github/workflows/install-smoke.yml`，[#45](https://github.com/Jackela/ClarityOKR/issues/45)）：在 windows-latest、macos-latest、ubuntu-24.04 上按 Release 的步骤打出未签名安装包，静默安装后启动**已安装的**应用——Windows NSIS `/S`（装到 `%LOCALAPPDATA%\Programs\ClarityOKR`，结束后 `/S` 卸载）；macOS 的 arm64 dmg 在 macos-latest（Apple 芯片）、x64 dmg 在 macos-26-intel（Intel）上各自原生挂载、拷进 `/Applications`；Linux `.deb`（`apt-get install`，结束后卸载）与解包的 AppImage。每个包都在全新用户数据目录上验证：`app.isPackaged`、主窗口可见且渲染进程从 `app.asar` 以 `file://` 加载、数据库为 normal 模式并建在 userData 下、经真实界面（本地 LLM mock）新建一个 OKR、为第 1 个 KR 先后记录 40 → 60 的进度并保存一份复盘、打开便签窗口（沙箱 preload 可用、置顶开关可切换且能恢复）、用系统 `safeStorage` 加密一个标记，用应用自己的「退出」退出且退出码 0；`PRAGMA integrity_check` = ok，且库里正好 1 个 OKR、3 个 KR、2 条进度记录、1 份复盘；重新启动后 OKR、进度、进度历史、复盘都还在，`safeStorage` 能解开上次的密文；截图、应用日志和签名 / Gatekeeper 记录作为 artifact 上传。应用按发布形态运行（测试会从其环境中去掉 `E2E_*` / `CI` / `NODE_ENV` / `ELECTRON_START_URL`，只用环境变量把 LLM 地址指向 mock），生产代码未改。不属于 CI 的 7 个必需检查：push 到 main、改动打包相关文件的 PR、版本 tag、每周一次和手动触发时运行
- 拆分 `app/main/src/persistence/okr-store/okr-store.ts`（830 行，#164 第 2/2 部分）：`OkrStore` 类保留在原文件（383 行），公开方法与签名不变；类型、行映射与写入路径移到同目录 5 个文件——`okr-store-types.ts`（输入 / 摘要类型）、`okr-store-rows.ts`（数据库行类型、行映射、文本检查、`normalizeSuccessMetric` / `computeOverallProgress`）、`okr-store-writes.ts`（`createObjective` / `syncObjective` 的校验与事务写入）、`okr-store-review.ts`（复盘写入与读取）、`okr-store-import.ts`（导入写入），每个文件 ≤ 400 行。方法体逐行搬移，`this.db` 改为传入的 `db`，时间戳仍通过 `() => this.timestamp()` 在原来的时刻取值，校验顺序、事务边界和 SQL 均不变；`okr-store.ts` 再导出原有的类型与函数，原导入路径不变，编译出的 `OkrStore` 类声明与 main 逐字相同。测试未改（[#164](https://github.com/Jackela/ClarityOKR/issues/164)）
- 拆分 `packages/contracts/src/closed-loop-ipc.ts`（873 行，#164 第 1/2 部分）：按职责移到 `closed-loop-ipc/` 下 6 个文件——`result.ts`（结果信封与错误形状）、`types.ts`（请求 / 回复类型与导入上限常量）、`exit-confirmation.ts`（退出确认判定）、`validation.ts`（校验器共用的字段读取，包内私有，不对外导出）、`regenerate.ts`（KR 重新生成请求）、`validators.ts`（其余请求校验与事件读取），每个文件 ≤ 400 行（最大 356 行）。`closed-loop-ipc.ts` 保留为 13 行的再导出入口，`@clarityokr/contracts` 的导出名单与每个导出的声明逐字不变（构建产物运行时导出 157 个、类型层 318 个，main 与 PR 对比一致），代码逐行搬移、无逻辑改动，测试未改；contracts 目录覆盖率仍为 98.01/95.63/100/100（[#164](https://github.com/Jackela/ClarityOKR/issues/164)）
- 覆盖率增加目录级门槛（#151，按 2026-11-16 定的规则）：`app/main/src/lifecycle`、`app/main/src/persistence/okr-store`、`packages/contracts/src` 各自的 statements/branches/functions/lines 门槛 = 该目录在 main 上的实测值向下取整，且不低于全局门槛（全局 92/86/92/93 不变）。lifecycle 97/92/94/99，okr-store 96/89/97/96，contracts 98/95/100/100。contracts 之前不在覆盖率统计里，现在由 unit/component/integration 三层 Jest 一起计量（E2E 不计 contracts），结果单独写进 `contracts-coverage-final.json`，各层自己的产品报告范围不变；首测只有 79.73/75.61/70.71/78.38，低于全局门槛，于是补了 `retry`、`retry.utils`、错误类和 IPC 白名单/载荷守卫的单测，升到 98.01/95.63/100/100，产品代码没改。`coverage:check` 与 Coverage Report 的 Job Summary 每个目录一行，任一目录任一指标低于门槛即失败（[#151](https://github.com/Jackela/ClarityOKR/issues/151)）
- 将开发依赖组升级：`@playwright/test` 1.65.0 → 1.65.1、`@types/node` 24.19.1 → 24.19.2、`@typescript-eslint/eslint-plugin` / `@typescript-eslint/parser` 8.72.2 → 8.73.0、`baseline-browser-mapping` 2.11.37 → 2.11.38、`axe-core` 4.14.0 → 4.14.1。typescript-eslint 8.73 把 `consistent-type-imports` 的报错位置收窄到具体导入名，原来写在多行 `import {` 上方的 `eslint-disable-next-line` 不再覆盖 `Renderer2`，改为写在 `Renderer2` 那一行上方（它经构造函数注入，Angular DI 需要值导入，不能改成 `import type`）。无运行时改动（[#189](https://github.com/Jackela/ClarityOKR/pull/189)）
- 将主进程依赖 `dotenv` 从 16.6.1 升到 18.0.10。17 / 18 的变化（默认打印注入日志、日志改到 stderr、移除 `.env.vault` 与 preload、新增 CLI）都只在调用 `config()` / `dotenv/config` 时生效；本仓库源码、脚本与构建配置均未加载 dotenv，打包后的主进程不引用它，应用行为不变（[#192](https://github.com/Jackela/ClarityOKR/pull/192)）
- 将主进程依赖 `opossum` 从 9.0.0 升到 10.0.0。10.0 唯一的破坏性变更是不再支持 Node 20（`engines` 为 `^26 || ^24 || ^22`）；应用运行在 Electron 45 内置的 Node.js 24.22.3，CI 用 Node 24。npm 包内 `index.js` 与 `lib/` 和 9.0.0 逐字相同，只改了 `engines` 与开发依赖；`LlmCircuitBreaker` 用到的构造参数（`timeout` / `resetTimeout` / `errorThresholdPercentage` / `rollingCountTimeout` / `rollingCountBuckets` / `name`）、事件（`open` / `halfOpen` / `close` / `fallback`）与 `fire` / `open` / `close` / `fallback` / `stats` 均未改动，行为不变（[#191](https://github.com/Jackela/ClarityOKR/pull/191)）
- 将主进程开发依赖 `@types/better-sqlite3` 从 7.6.13 升到 9.6.0。DefinitelyTyped 仅调整了版本号与最低 TypeScript（5.1 → 5.6），`index.d.ts` 与 7.6.13 逐字相同；better-sqlite3 13 不自带类型，仍用这份声明，类型检查通过。仅类型，无运行时改动（[#190](https://github.com/Jackela/ClarityOKR/pull/190)）
- 仅 E2E：主窗客户区固定为 **1200×771**，主窗设计截图（`shot()`，`IMPL_SHOTS_DIR`；以及 CI 每次上传的 S3§12 截图 `S3_12_SHOTS_DIR`）因此尺寸与排版稳定。主窗是带框的 1200×800 外框窗口，Linux 下标题栏由 Chromium 按 GTK 标题字体绘制，CI 上有时 29px、有时 27px，客户区于是在 1200×771 与 1200×773 之间跳动，根组件 `min-height: 100vh` 跟着变，底部操作栏下移 2px、居中对话框和滚动后的画面偏 1–2px。现在每次启动后（`fixtures/index.ts` 的 `mainWindow`、`launchElectronApp`、两个 spec 里的重启；worker 级 fixture 不动，`test-responsive-layout` 仍用它自己设定视口）用 `setContentSize(1200, 771)` 设定客户区并等待 `innerWidth/innerHeight` 生效；截图时断言客户区与 PNG 都是 1200×771，否则用例失败。无框便签截图照旧按窗口实际尺寸。生产代码与应用自身的窗口尺寸不变（[#146](https://github.com/Jackela/ClarityOKR/issues/146)）

### Known issues

- 「未实测」：以下行为只有自动化测试，尚未在真机上手动验证（真机清单 [#200](https://github.com/Jackela/ClarityOKR/issues/200)）
  - 系统托盘（菜单「显示便签 / 退出」、点击唤回）：macOS、Windows、Linux 均未实测
  - Dock 唤回便签、Dock「退出」与注销 / 关机时的退出（#199 已修复，Install smoke 在三个平台用外部 `app.quit()` 验证退出码 0）：macOS 未实测
  - ⌘Q 退出确认（含未保存修改的合并提示）：macOS 未实测
  - Windows 注销 / 关机时保存草稿并在下次启动提供恢复（#110）
  - 安装包：Install smoke 在 CI 上对 Windows（NSIS）、macOS（dmg，arm64 与 x64）、Linux（deb、AppImage）做静默安装与启动冒烟（#45）；真机首次安装与启动未实测
- Windows / Linux 上无法创建托盘图标时，关闭或隐藏最后一个可见窗口会直接退出应用（按钮提示里有说明）
- macOS 安装包未签名

## [0.3.7] - 2026-11-21

### Changed

- 随安装包提供的 Electron 从 44.11.4 升到 **45.4.1**（Chromium 152 → 156.0.8078.100，V8 15.2 → 15.6，内置 Node.js 24.22.3 不变）。应用功能与界面不变；44 张设计截图对比无回归（[#186](https://github.com/Jackela/ClarityOKR/pull/186)，[#154](https://github.com/Jackela/ClarityOKR/issues/154)）

### Internal

- 将 Electron 从 44.11.4 升到 45.4.1（主版本；Chromium 152 → 156.0.8078.100，V8 15.2 → 15.6，内置 Node.js 24.22.3 不变，NODE_MODULE_VERSION 149 → 150）。对照 45.0 Breaking Changes：两个窗口均为 `sandbox: true`，打包后的 `preload.cjs` 只 `require("electron")`，没有 `Buffer` / `setImmediate` / `clearImmediate` / `events` / `timers` / `url`；不用 `window.open`、`contentTracing`、桌面捕获、扩展、`setLoginItemSettings`；asar 内无 `fs.open` 写入。同步 `safeStorage` 在 45 弃用（46 删除），主路径已在 [#185](https://github.com/Jackela/ClarityOKR/pull/185) 迁到 async，仅 async 解密失败时的兼容回退仍调用同步解密，45 下只会有弃用警告。better-sqlite3 13（N-API）在 45 上从源码编译、无需代码改动。README 版本徽章与 Dependabot 注释同步更新（[#154](https://github.com/Jackela/ClarityOKR/issues/154)）
- 仅 E2E：测试模式钩子 `__clarityokrE2E.openSticky` 先 `setImmediate` 让出一次事件循环再读库。Playwright 的 `electronApp.evaluate` 经 Node inspector 下发，V8 可在主进程其他 JS 的中断点上执行它；better-sqlite3 13 起行对象由 JS row factory 在语句仍在执行时构造，于是该钩子可能在另一条查询中途重入并抛出「This database connection is busy executing a query」（`draft-restore.spec.ts` 的 session-end 用例在 main 上本地 3/8 失败，加此修复后 12/12 通过）。生产路径不经过 inspector，不受影响
- 将渲染进程测试用的 `jsdom` 从 26.1.0 升到 31.0.1（[#175](https://github.com/Jackela/ClarityOKR/pull/175)）
- 将 Electron `safeStorage` 的同步 API（`isEncryptionAvailable` / `encryptString` / `decryptString`，9 处调用）迁到 Electron 44 已提供的异步 API（`isAsyncEncryptionAvailable` / `encryptStringAsync` / `decryptStringAsync`）。官方说明旧同步密文可用 async 解密；若 async 解密失败则回退到仍可用的同步解密（覆盖 KDE/KWallet 上已知的密钥条目不一致问题），并仅在 async 重新加密成功后才替换磁盘上的密文，失败时保留原密文（[#154](https://github.com/Jackela/ClarityOKR/issues/154)）
- 将测试包里的 `cross-env` 从 7.0.3 升到 10.1.0（unit / integration / performance 用于设置 `NODE_OPTIONS`）（[#174](https://github.com/Jackela/ClarityOKR/pull/174)）
- 将 better-sqlite3 从 12.11.1 升到 13.2.0（改为 node-addon-api / N-API；包内不再走 prebuild-install，需在各平台从源码编译）。应用只用 constructor、pragma、exec、prepare、transaction、close，未调用 unsafeMode（13.2.0 起对已关闭连接调用会抛错）。补了用 12.11.1 经 ConnectionManager / OkrStore 真实 schema 路径生成的库文件在 13 下打开、读取旧行、写入再重开仍能读到的集成测试（[#180](https://github.com/Jackela/ClarityOKR/pull/180)，取代 [#159](https://github.com/Jackela/ClarityOKR/pull/159)）

### Known issues

- 「未实测」：以下行为只有自动化测试，尚未在真机上手动验证
  - 系统托盘（菜单「显示便签 / 退出」、点击唤回）：macOS、Windows、Linux 均未实测
  - Dock 唤回便签：macOS 未实测
  - ⌘Q 退出确认（含未保存修改的合并提示）：macOS 未实测
  - Windows 注销 / 关机时保存草稿并在下次启动提供恢复（#110，跟踪 #45）
  - Electron 45 安装包：Linux AppImage 已在 Xvfb 下启动冒烟（主窗口加载、数据库建立）；Windows / macOS 安装后首次启动未实测（跟踪 #45）
- Windows / Linux 上无法创建托盘图标时，关闭或隐藏最后一个可见窗口会直接退出应用（按钮提示里有说明）
- macOS 安装包未签名

## [0.3.6] - 2026-11-21

### Security

- 将随安装包提供的 Electron 从 44.11.3 升到 44.11.4。Chromium 152.0.7977.169 与 V8 15.2.124.45 未变；内置 Node.js 从 24.22.2 升到 24.22.3，带上 2026-11-11 Node.js 安全发布中的补丁（High：CVE-2026-123863、CVE-2026-123864、CVE-2026-123865、CVE-2026-123866、CVE-2026-123872、CVE-2026-123874、CVE-2026-126051；另有 Medium/Low 项，见 [Node.js 24.22.3](https://nodejs.org/en/blog/release/v24.22.3)）（[#179](https://github.com/Jackela/ClarityOKR/pull/179)）

### Internal

- 修正 Release dry run 在旧 tag 上跳过 Windows 工具链时，日志与 Job Summary 中「旧 tag，已跳过 Windows 工具链脚本」的编码：缺脚本时改由 bash 步骤写出该句（UTF-8）；脚本存在时仍用原来的 PowerShell 步骤调用 `setup-windows-native-build.ps1`，不改变脚本内检查（[#184](https://github.com/Jackela/ClarityOKR/pull/184)）
- Release 工作流的 Windows 工具链步骤：仅在 `workflow_dispatch` 且 `upload=false`（dry run）、同时检出树没有 `scripts/setup-windows-native-build.ps1` 时跳过，并在日志与 Job Summary 写入「旧 tag，已跳过 Windows 工具链脚本」；正式发版（tag 推送，或 `upload` 为 true / 未提供）缺少该脚本则失败。未改脚本内的 vswhere 等检查（[#182](https://github.com/Jackela/ClarityOKR/pull/182)）
- 将 `istanbul-lib-source-maps` 从 4.0.1 升到 5.0.6（覆盖率收集用的 source map 库；行为应与 4.x 一致）（[#173](https://github.com/Jackela/ClarityOKR/pull/173)）
- Windows CI 与 Release 在安装依赖前改用 node-gyp ≥12.1.0（不再强制 msvs_version=2022），以便在 windows-latest 的 Visual Studio 2026（v18）上从源码编译原生模块；pnpm 9 自带的 10.3.1 无法识别该版本（为 better-sqlite3 13 / Electron 45 做准备）（[#154](https://github.com/Jackela/ClarityOKR/issues/154)、[#159](https://github.com/Jackela/ClarityOKR/pull/159)）
- Dependabot 忽略 `@types/node` 的 semver-major（运行时为 Node 24：CI 与 release 的 `NODE_VERSION` 为 24、`.nvmrc` 为 24.19.0、Electron 44.11.3 内置 Node 24.22.2；类型定义主版本需与运行时对齐，因此关闭将 24.19.1 升到 26.6.6 的 [#172](https://github.com/Jackela/ClarityOKR/pull/172)；minor 与 patch 仍会开 PR）
- Dependabot 忽略 nock 的 semver-major（integration 在 nock 15 上 jest SIGSEGV，推迟；minor 与 patch 仍会开 PR）（[#170](https://github.com/Jackela/ClarityOKR/issues/170)）
- 仅测试：`reminders.spec.ts` 对「去复盘」交接次数的计数改走测试模式钩子 `__clarityokrE2E.resetTakeReviewCount` / `getTakeReviewCount`，不再替换 Electron 内部 `_invokeHandlers`（[#144](https://github.com/Jackela/ClarityOKR/issues/144)）
- 将 `eslint-config-prettier` 从 9.1.2 升到 10.1.8。`eslint --print-config`（生产 `main.ts`、secure-storage 生产文件、renderer 组件、单测 spec）只新增 180 条 `@stylistic/*` 规则且全部为 off/0，既有规则与其他配置项无差异（[#160](https://github.com/Jackela/ClarityOKR/pull/160)）
- 开发依赖组升级：`@playwright/test` 1.64.1 → 1.65.0，`@typescript-eslint/eslint-plugin` / `parser` 8.71.2 → 8.72.2，`electron-builder` 26.15.3 → 26.18.0，prettier 3.9.10 → 3.10.1，rimraf 6.1.3 → 6.1.4，esbuild 0.28.1 → 0.28.2，`baseline-browser-mapping` 2.11.28 → 2.11.37。minimatch 告警（GHSA-g3hv-75wg-m249，Dependabot #270）未解除：`@typescript-eslint/typescript-estree`、`app-builder-lib`、`test-exclude`、`glob` 仍解析到 minimatch 10.2.6 / 9.0.9（见 [#130](https://github.com/Jackela/ClarityOKR/issues/130)）（[#158](https://github.com/Jackela/ClarityOKR/pull/158)）
- 将 `zone.js` 从 0.15.1 升到 0.16.3（production-dependencies 组，含事件监听与 `__proto__` 键加固等修复）（[#157](https://github.com/Jackela/ClarityOKR/pull/157)）
- 拆分澄清状态机：把 reducer、effects、selectors 抽到独立文件，拆后每个文件 ≤ 400 行；行为与公开 API 不变，原模块路径继续导出（[#47](https://github.com/Jackela/ClarityOKR/issues/47)）
- 拆分便签组件：模板移到 `.html`，把重新生成区（菜单 / 提示条 / 选择底栏）和已移除区抽成子组件，拆后每个文件 ≤ 400 行；DOM 结构、class、test id 与样式封装保持不变（[#47](https://github.com/Jackela/ClarityOKR/issues/47)）
- 生产代码将 `@typescript-eslint/no-non-null-assertion` 升为 `error`，并用局部绑定替换 `KrRegenerationService` 中仅有的一处 `!`；清掉该规则与 `@typescript-eslint/no-unused-vars` 的既有 warning。测试目录（`tests/**`、`*.spec.ts`、`*.test.ts`）对该断言规则关闭；`no-unused-vars` 增加与已有 `argsIgnorePattern` 配套的 `varsIgnorePattern: '^_'`（[#46](https://github.com/Jackela/ClarityOKR/issues/46)）

### Known issues

- 「未实测」：以下行为只有自动化测试，尚未在真机上手动验证
  - 系统托盘（菜单「显示便签 / 退出」、点击唤回）：macOS、Windows、Linux 均未实测
  - Dock 唤回便签：macOS 未实测
  - ⌘Q 退出确认（含未保存修改的合并提示）：macOS 未实测
  - Windows 注销 / 关机时保存草稿并在下次启动提供恢复（#110，跟踪 #45）
- Windows / Linux 上无法创建托盘图标时，关闭或隐藏最后一个可见窗口会直接退出应用（按钮提示里有说明）
- macOS 安装包未签名

## [0.3.5] - 2026-11-16

### Security

- 本版本将随安装包提供的 Electron 升到 44.11.3（44.9.3 → 44.11.3，当前 44.x 最新补丁），带上该系列的 Chromium 与 Node.js 安全补丁（[#52](https://github.com/Jackela/ClarityOKR/issues/52)）

### Internal

- 增加 Dependabot version updates 配置（`.github/dependabot.yml`）：每周检查 npm（pnpm 工作区）和 GitHub Actions；生产/开发依赖的 minor 与 patch 分组开 PR，major 单独开 PR；`open-pull-requests-limit` 为 5；忽略 Electron 主版本（45 见 [#154](https://github.com/Jackela/ClarityOKR/issues/154)）。#114 的 qs 安全更新失败是传递依赖无法升到修复版本，不由本 version-updates 配置触发；当前锁文件已无 qs。未改仓库的 Dependabot 安全更新设置（[#52](https://github.com/Jackela/ClarityOKR/issues/52)、[#114](https://github.com/Jackela/ClarityOKR/issues/114)）
- 将 Electron 从 44.9.3 升到 44.11.3（npm 上当前 44.x 的最新补丁）。未改 Electron 45（跟踪见 [#154](https://github.com/Jackela/ClarityOKR/issues/154)）（[#52](https://github.com/Jackela/ClarityOKR/issues/52)）
- 以 main `b5a6567` 的合并覆盖率为基线（语句 92.36%、分支 86.13%、函数 92.18%、行 93.62%），将覆盖率门槛改为向下取整且不低于 80%：语句 92%、分支 86%、函数 92%、行 93%。Coverage Report 在 Job Summary 里写出当前值、门槛和差值；低于门槛时该任务失败。目录级门槛见 [#151](https://github.com/Jackela/ClarityOKR/issues/151)（[#56](https://github.com/Jackela/ClarityOKR/issues/56)）
- 将 Playwright、typescript-eslint、prettier、ts-jest 升到当前次版本的最新补丁：`@playwright/test` / `playwright` / `playwright-core` 1.64.0 → 1.64.1，`@typescript-eslint/eslint-plugin` 与 `parser`（及其同版本套件）8.71.1 → 8.71.2，prettier 3.9.9 → 3.9.10，ts-jest 29.4.14 → 29.4.15。Electron 保持 44.9.3（已是 44.9 的最新补丁）。`@types/get-port` 已在 [#65](https://github.com/Jackela/ClarityOKR/pull/65) 随 `get-port` 一并移除，本分支再次确认锁文件与依赖树中均不存在（[#52](https://github.com/Jackela/ClarityOKR/issues/52) PR1）
- N38：500 个 OKR 导出测得 3.41 MB（3,576,701 字节）；往返导入后数据一致（[#82](https://github.com/Jackela/ClarityOKR/issues/82)）

### Known issues

- 「未实测」：以下行为只有自动化测试，尚未在真机上手动验证
  - 系统托盘（菜单「显示便签 / 退出」、点击唤回）：macOS、Windows、Linux 均未实测
  - Dock 唤回便签：macOS 未实测
  - ⌘Q 退出确认（含未保存修改的合并提示）：macOS 未实测
  - Windows 注销 / 关机时保存草稿并在下次启动提供恢复（#110，跟踪 #45）
- Windows / Linux 上无法创建托盘图标时，关闭或隐藏最后一个可见窗口会直接退出应用（按钮提示里有说明）
- macOS 安装包未签名

## [0.3.4] - 2026-11-14

### Internal

- 将 Angular 从 21 升到 22：框架包 21.2.26 → 22.2.6，`@angular/cli` / `@angular/build` 21.2.30 → 22.2.7；TypeScript 5.9.3 → 6.0.3（Angular 22 要求 ≥6.0 <6.1）。继续通过已有的 `provideZoneChangeDetection()` 保留 ZoneJS 变更检测。v22 将未声明策略的组件默认改为 `OnPush`；官方 `change-detection-eager` 迁移给 `AppComponent` 和 `ErrorBoundaryComponent`（仅有的两个未声明策略的生产组件）加上 `ChangeDetectionStrategy.Eager`，其余 35 个生产组件本来就是 `OnPush`，测试夹具里的 host 组件也显式钉了 Eager，以保持 v22 之前的默认检查行为。为满足 peer，将 `@ngrx/component-store` 21.1.1 → 22.0.1。未改 Electron / Playwright / prettier / typescript-eslint / Jest，也未使用 pnpm.overrides（[#52](https://github.com/Jackela/ClarityOKR/issues/52) PR3）
- 将 Angular 从 20 LTS 升到 21 LTS：框架包 20.3.34 → 21.2.26，`@angular/cli` / `@angular/build` 20.3.42 → 21.2.30；通过 `provideZoneChangeDetection()` 保留现有 ZoneJS 变更检测。为满足 peer，将 `@ngrx/component-store` 20.1.0 → 21.1.1，将 `jest-preset-angular` 升到 17.0.3，并把工作区 Jest 升到 30（jsdom 26）。未改 Electron / Playwright / prettier / typescript-eslint，也未使用 pnpm.overrides（[#52](https://github.com/Jackela/ClarityOKR/issues/52) PR2）
- 仅测试：复盘保存挂起的 E2E 改走测试模式钩子 `__clarityokrE2E.armReviewSaveHold`，不再替换 Electron 内部 `_invokeHandlers`（[#57](https://github.com/Jackela/ClarityOKR/issues/57)）
- 删除旧的整份 OKR 重新生成路径：去掉 `OkrRegenerationService` 的 regenerate 方法、`StickyWindowManager` 的对应方法，以及已无生产调用方的请求 schema；视图模型与持久化映射不再读写该字段。现有库或导入文档里若仍带有该字段，`okrDocumentSchema`（zod object 默认 strip）会丢弃未知键并继续解析，不会失败（[#64](https://github.com/Jackela/ClarityOKR/issues/64)）