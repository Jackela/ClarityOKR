# CI / 持续集成

本文是 ClarityOKR 唯一的 CI 说明，取代原来的 `ci-architecture.md`、`ci-cd-architecture.md`、`ci-performance-optimization.md`、`ci-simulation.md`、`ci-validation-checklist.md` 与 `testing-ci-scripts.md`。发布流程见 [release.md](./release.md)，本地问题排查见 [troubleshooting.md](./troubleshooting.md)。

以下内容以 `.github/workflows/` 中的文件为准；两者不一致时以工作流文件为准，并请顺手修正本文。

## 工作流一览

| 工作流        | 文件                | 触发                                                                  | 作用                                                                            |
| ------------- | ------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| CI            | `ci.yml`            | push 到 `main`、所有 PR、手动（`workflow_dispatch`，可选 `skip_e2e`） | 7 个必需检查：lint / 类型检查 / 构建 / 测试 / E2E / 覆盖率 / 三平台打包         |
| Install smoke | `install-smoke.yml` | push 到 `main`、`v*` tag、改动打包相关路径的 PR、每周一、手动         | 打出真实安装包、静默安装并驱动**已安装**的应用（不是必需检查）                  |
| Release       | `release.yml`       | push `v*` tag、手动                                                   | 构建三平台安装包并附加到该 tag 的 GitHub Release，见 [release.md](./release.md) |

CI 的并发组是 `ci-<ref>`，同一分支的新提交会取消旧的运行（`cancel-in-progress: true`）。因此 `main` 上连续合并时，前一次运行常显示为 cancelled：判断某个提交是否通过，请看该次运行里各个 job 的结论。

## CI 的 7 个必需检查

| 检查（job 名称）                                                       | 运行环境     | 内容                                                                                                                |
| ---------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------- |
| Lint • Typecheck • Unit • Component • Integration                      | ubuntu-24.04 | 依赖与安全审计、发布配置检查、构建 contracts、ESLint、`tsc`、`build:ci`、收集 unit / component / integration 覆盖率 |
| E2E (Playwright + Electron)                                            | ubuntu-24.04 | 用插桩构建（`build:coverage`）在 Xvfb 下跑 Playwright + Electron，把 E2E 覆盖率映射回源码并执行合并门槛             |
| Coverage Report                                                        | ubuntu-24.04 | 核对合并覆盖率与基线，在 Job Summary 写出表格，上传 `coverage-report`                                               |
| Build Release Artifacts (ubuntu-24.04 / windows-latest / macos-latest) | 三个平台     | `build:ci` + `build:electron`，未签名，确认安装包存在                                                               |
| CI Status                                                              | ubuntu-24.04 | 汇总：前三项（build-and-test、E2E、Coverage Report）都成功才算通过                                                  |

### build-and-test

按顺序执行：

1. `pnpm install --frozen-lockfile --prefer-offline`（pnpm store 按 `pnpm-lock.yaml` 缓存）。
2. 安全审计：`test:audit`、`test:dependency-security`、`audit:security`。`audit:security` 解析 `pnpm audit --json`，只要有 high 或 critical 就失败；数据缺失或格式不对也视为失败。
3. `test:release-config`：发布配置检查（#44），以及界面包必须是生产配置的检查（`scripts/renderer-env.test.mjs`）。
4. `build:contracts` → `lint` → `typecheck` → `build:ci`。`build:ci` 构建完成后会运行 `scripts/check-renderer-env.mjs`，确认渲染进程用的是 `environment.prod.ts`。
5. `coverage:collect`：unit、component、integration 的覆盖率。
6. 上传 `build-artifacts-<run_attempt>`（`app/main/dist`、`app/renderer/dist`、`packages/contracts/dist`，保留 30 天）和 `test-results-<run_attempt>`（保留 7 天）。

产物名带运行次数（#211）：第 1 次运行是 `build-artifacts-1`，重跑一次是 `build-artifacts-2`，这样下游 job 不会读到上一次运行的文件。

### E2E

- 下载同一次运行的构建产物与覆盖率，执行 `rebuild:electron`，然后 `build:coverage`（插桩的 main、沙箱 preload 与 Angular 渲染进程）。
- 在 `xvfb-run -a -s "-screen 0 1280x800x24"` 下运行 `pnpm run test:e2e:ci`（`tests/e2e/playwright.ci.config.ts`）。LLM 指向测试内置的本地 mock，环境变量见工作流。
- 运行后执行 `coverage:remap:e2e` 和 `coverage:check`，上传 `combined-source-coverage-<run_attempt>`。
- 其他产物：`s3-12-screenshots-<run_id>`（14 天）、`playwright-report-<run_id>`（7 天），失败时还有 `playwright-traces-<run_id>`（7 天）。
- 手动触发时设 `skip_e2e: true` 可以跳过 E2E。此时 Coverage Report 也会跳过，CI Status 不会通过。

### Build Release Artifacts

在 PR、`main` 和 `v*` tag 上运行。

#### Windows 原生模块工具链

`windows-latest` 当前只有 Visual Studio 2026（内部版本 18），没有 VS 2022。pnpm 9 自带的 node-gyp 10.3.1 认不出 VS 2026，从源码编译原生模块时会报 `unknown version "undefined"`。better-sqlite3 13 没有 prebuild，必须在 Windows 上现场编译（#159）。

因此 CI 的 Windows 打包作业和 Release 的 Windows 作业都会先运行 `scripts/setup-windows-native-build.ps1`：

1. 安装 node-gyp 12.x（≥ 12.1.0 才认识 VS 2026），并把 `npm_config_node_gyp` 指向它。
2. 用 vswhere 确认已安装带 C++ 工具集的 Visual Studio，找不到就让该步骤失败。

限制：

- 不要设置强制 2022 的 `msvs_version` / `GYP_MSVS_VERSION`。
- 不要为绕开问题把作业改成 `windows-2022`。
- 不要把任何检查改成可选。

本地 Windows 开发环境如果也是 VS 2026 + pnpm 9，可以在 PowerShell 里运行同一个脚本。

Linux 上会安装 `libarchive-tools`。产物 `release-<platform>` 保留 90 天，仅用于检查，正式发布走 Release 工作流。

## 覆盖率门禁

合并覆盖率（unit + component + integration + 映射回源码的 Electron E2E）必须不低于 `scripts/coverage-thresholds.json` 中的门槛：

| 范围                                 | statements | branches | functions | lines |
| ------------------------------------ | ---------: | -------: | --------: | ----: |
| 全局                                 |         92 |       86 |        92 |    93 |
| `app/main/src/lifecycle`             |         97 |       92 |        94 |    99 |
| `app/main/src/persistence/okr-store` |         96 |       89 |        97 |    96 |
| `packages/contracts/src`（仅 Jest）  |         98 |       95 |       100 |   100 |

（数值以 `coverage-thresholds.json` 为准。）规则：

- 门槛取 `main` 实测值向下取整，永远不低于 80%（#151）。
- 覆盖率不够时，PR 必须补测试。不得下调门槛，也不得把文件排除出统计。
- 唯一例外是明确删除了死代码。即便如此，任何下调都要向项目协调人报告。

本地命令：

```bash
pnpm run test:coverage     # 完整合并覆盖率（含 E2E）并检查门槛
pnpm run coverage:collect  # 只收集 unit / component / integration
pnpm run coverage:check    # 已有合并报告时只检查门槛
```

每次 CI 运行的数字都在 Coverage Report 的 Job Summary 和 `coverage-report` artifact（`coverage-summary.json`）里。

## Install smoke

`install-smoke.yml`（#45）按 Release 的方式打包，然后在全新的用户数据目录上静默安装并启动**已安装**的应用：

| 平台    | 安装包                                                         |
| ------- | -------------------------------------------------------------- |
| Windows | NSIS `/S`                                                      |
| macOS   | arm64 与 x64 两个 dmg，分别在 Apple 芯片和 Intel runner 上运行 |
| Linux   | `.deb` 与 AppImage                                             |

测试经真实界面完成以下流程：

1. 新建一个 OKR，记录进度，保存一份复盘。
2. 打开便签窗口。
3. 用应用自己的「退出」退出。
4. 重新启动，确认数据都还在。

应用按发布形态运行：测试会从环境中去掉 `E2E_*`、`CI`、`NODE_ENV`、`ELECTRON_START_URL`，只把 LLM 地址指向本地 mock。

它不是必需检查。只有改动下列路径的 PR 会自动触发：打包配置、`package.json`、`pnpm-lock.yaml`、`app/main/src/main.ts`、`startup/`、`lifecycle/`、`bootstrap/` 等，完整列表见工作流的 `paths`。其他 PR 需要时可以手动触发：

```bash
gh workflow run install-smoke.yml --ref <branch>
```

## 本地对应命令

推送前至少运行与 build-and-test 相同的检查：

```bash
pnpm install --frozen-lockfile
pnpm run build:contracts
pnpm run lint
pnpm run typecheck
pnpm run build:ci
pnpm run test:unit
pnpm run test:component
pnpm run test:integration
```

E2E（Linux 无显示器时用 Xvfb）：

```bash
pnpm run build && pnpm run native:electron
xvfb-run -a -s "-screen 0 1280x800x24" pnpm run test:e2e:ci
```

`pnpm run test:e2e` 会先构建再运行，相当于上面两步合在一起。

### Git 钩子

`pnpm run setup-hooks` 会安装一个 pre-push 钩子，在 push 前依次执行：

1. 构建 contracts
2. 类型检查
3. 构建 main
4. 构建渲染进程
5. ESLint
6. 单元测试

细节见 [GIT_HOOKS.md](./GIT_HOOKS.md)。钩子不跑 component、integration 和 E2E，这几项以 CI 结果为准。

### 用 act 在本地模拟（可选）

[nektos/act](https://github.com/nektos/act) 可以在 Docker 里运行 `ci.yml` 的 job。仓库里的 `.actrc` 已经配好：

- 镜像：`ghcr.io/catthehacker/ubuntu:act-24.04`
- 以非 root 用户运行
- Electron 关闭 SUID 沙箱

PowerShell 封装：

```powershell
pwsh scripts/act-run-ci.ps1                # build-and-test（默认）
pwsh scripts/act-run-ci.ps1 -Job e2e       # 只跑 E2E
pwsh scripts/act-run-ci.ps1 -Job all       # 全部
pwsh scripts/act-run-ci.ps1 -SkipLint      # ALLOW_LINT=false，跳过 lint
pwsh scripts/act-run-ci.ps1 -DryRun -Verbose  # 只打印将要执行的 act 命令
```

act 环境与 GitHub 托管 runner 并不完全一致：没有 macOS / Windows 矩阵，缓存与 artifact 的行为也不同。本地通过不等于 CI 通过，以 GitHub 上的运行结果为准。

## 常见 CI 问题

| 现象                                           | 处理                                                                                                    |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `main` 上的运行显示 cancelled                  | 被后一次 push 取消（并发组）。看下一次运行，或看该次运行各 job 的结论                                   |
| Coverage Report 失败                           | 看 Job Summary 里哪个指标、哪个目录低于门槛，然后补测试                                                 |
| E2E 偶发超时                                   | 下载 `playwright-traces-<run_id>` 查看。重跑前先确认失败与改动无关                                      |
| Windows 打包报 node-gyp / Visual Studio 找不到 | 看 `setup-windows-native-build.ps1` 的输出（node-gyp 版本、vswhere 结果）。不要换镜像，也不要跳过该步骤 |
| `--frozen-lockfile` 失败                       | 用 pnpm 9 在本地执行 `pnpm install --lockfile-only` 更新 `pnpm-lock.yaml` 后提交                        |
