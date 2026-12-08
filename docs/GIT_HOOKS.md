# Git 钩子

仓库提供一个可选的 pre-push 钩子，在 push 前快速检查一遍。完整的检查以 CI 为准，见 [ci.md](./ci.md)：

- 7 个必需检查；
- component、integration、E2E 测试；
- 覆盖率门禁。

## 安装

```bash
pnpm run setup-hooks   # 运行 scripts/setup-hooks.sh，写入 .git/hooks/pre-push
```

钩子文件放在本地 `.git/hooks/` 中，不受版本控制。`scripts/setup-hooks.sh` 更新后，需要重新运行一次安装。

## pre-push 做了什么

按顺序执行。每项都有超时；任意一项失败或超时，push 就会被阻止：

| #   | 检查             | 命令                                                                                     | 超时   |
| --- | ---------------- | ---------------------------------------------------------------------------------------- | ------ |
| 1   | 构建 contracts   | `pnpm run build:contracts`                                                               | 60 秒  |
| 2   | 类型检查         | `pnpm run typecheck`                                                                     | 120 秒 |
| 3   | 构建 main        | `pnpm run build:main`                                                                    | 120 秒 |
| 4   | 构建渲染进程     | `pnpm run build:renderer`                                                                | 300 秒 |
| 5   | ESLint（仅源码） | `pnpm exec eslint app/main/src app/renderer/src packages/contracts/src --max-warnings=0` | 180 秒 |
| 6   | 单元测试         | `pnpm run test:unit`                                                                     | 180 秒 |

需要 `timeout` 命令。Linux 自带；macOS 可通过 `brew install coreutils` 获得（`gtimeout`，需要自行建立别名）。

钩子不包含以下检查：

- component、integration 测试；
- E2E；
- CI 的 `lint`（覆盖 `tests/` 与脚本）；
- 覆盖率。

建议在提 PR 前按 [ci.md 的「本地对应命令」](./ci.md#本地对应命令) 自行运行，最终以 CI 结果为准。

## 关于 `.husky/pre-push`

仓库中还有一个 `.husky/pre-push`（4 项快速检查）。项目没有安装 husky，也没有 `prepare` 脚本，所以它默认**不会**生效。只有在本地执行了 `git config core.hooksPath .husky` 时才会运行它，此时 `setup-hooks` 安装的钩子会被忽略。

## 跳过钩子

确有需要时可以 `git push --no-verify`，比如只改了文档，或者 CI 会在同一分支上完整跑一遍。跳过钩子不会跳过 CI。
