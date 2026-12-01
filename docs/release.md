# 发布流程

本文描述 ClarityOKR 当前的发布方式，以 `.github/workflows/release.yml` 为准。它取代原来的 `docs/releases/clarify-okr-desktop.md`。旧版里的 `dist:*` 脚本、自动更新和手工打包清单都不再适用。

## 原则

- **tag 由人推送。** Release 工作流从不创建或移动 tag。
- **tag 必须与版本号一致。** tag 必须等于 `v` + 根 `package.json` 的 `version`，否则构建前就失败。
- **不改动已有的 Release 文字。** Release 已存在时，只追加或替换同名安装包。未签名时，在正文末尾追加一次「安装包未签名」提示。
- **Release 不存在时只建草稿。** 用 `gh release create --verify-tag --draft` 为已有 tag 建草稿，不会顺带创建 tag。
- **签名只来自 secrets。** 没有配置证书时产出未签名安装包，CI 和 Release 都接受。

## 产物

每次发布附加到 Release 的文件（以 v0.3.8 为例）：

| 文件                                      | 平台                                     |
| ----------------------------------------- | ---------------------------------------- |
| `ClarityOKR-<版本>-win-x64.exe`           | Windows x64，NSIS 安装程序，可选安装目录 |
| `ClarityOKR-<版本>-mac-arm64.dmg`         | macOS Apple 芯片                         |
| `ClarityOKR-<版本>-mac-x64.dmg`           | macOS Intel                              |
| `ClarityOKR-<版本>-linux-x86_64.AppImage` | Linux x64                                |
| `ClarityOKR-<版本>-linux-amd64.deb`       | Debian / Ubuntu x64                      |
| `SHA256SUMS.txt`                          | 以上所有安装包的 SHA-256                 |

打包配置在 `electron-builder.config.cjs`。`scripts/stage-app.mjs` 先把要打包的内容整理到 `build/app`；better-sqlite3 放在 asar 之外（`asarUnpack`）。

## 发布步骤

1. **准备版本 PR**（例如 `chore(release): v0.3.8`）：
   - 把 CHANGELOG 的 `[Unreleased]` 改成 `## [x.y.z] - YYYY-MM-DD`，再在上方新建一个空的 `[Unreleased]`。
   - 更新根 `package.json` 以及 `app/main`、`app/renderer`、`packages/contracts`、`tests/unit`、`tests/integration`、`tests/e2e` 各自 `package.json` 的 `version`。
   - 更新 README 顶部的版本徽章。
   - CI 7/7 后合并。
2. **（可选）在 tag 之前先 dry run**：手动运行 Release，填 `tag=vX.Y.Z`、`upload=false`、`ref=main`（或某个提交）。三个平台都会完整构建，但不上传。
3. **推送 tag**：在合并后的 `main` 提交上执行：
   ```bash
   git tag vX.Y.Z <merge-sha>
   git push origin vX.Y.Z
   ```
   tag 推送会自动触发 Release，同一提交也会触发 Install smoke。
4. **等待工作流完成**：
   - 三个 `Installers (linux / win / mac)` 作业成功后，`Attach to the Release` 计算 `SHA256SUMS.txt` 并上传全部文件。
   - Release 原本不存在时得到一个草稿，补写说明后再发布。
5. **核对**：
   - Release 上有 5 个安装包和 `SHA256SUMS.txt`。
   - 同一 tag 的 Install smoke 通过。
   - 按下文的方法下载并校验一次。

## 手动运行（workflow_dispatch）

| 输入          | 说明                                                                                                                                                                                     |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tag`（必填） | 已有的 tag，例如 `v0.3.8`；不填 `ref` 时检出的就是这个 tag                                                                                                                               |
| `upload`      | `true`：构建后附加到 Release。`false`（默认）：只构建（dry run），产物留在 artifact `installers-<platform>`（30 天）                                                                     |
| `ref`         | 仅用于 dry run（#183）：改为检出某个分支或提交，此时 tag 不必存在，但仍须与该 ref 上 `package.json` 的版本一致；`ref` 与 `upload=true` 同时使用会在构建前失败，Attach 作业也会再拒绝一次 |

示例：

```bash
# 为已有 tag 重新构建并替换同名安装包
gh workflow run release.yml -R Jackela/ClarityOKR -f tag=v0.3.8 -f upload=true

# dry run 当前 main（不上传）
gh workflow run release.yml -R Jackela/ClarityOKR -f tag=v0.3.9 -f upload=false -f ref=main
```

dry run 旧 tag 时，如果该 tag 里还没有 `scripts/setup-windows-native-build.ps1`，Windows 作业会跳过这一步，并在日志和 Job Summary 写入「旧 tag，已跳过 Windows 工具链脚本」。正式发布（tag 推送，或 `upload` 不是 `false`）缺少该脚本时一律失败。

## 签名

签名所需的 secrets 都没有配置时，构建出的是未签名安装包，`CSC_IDENTITY_AUTO_DISCOVERY=false`。

| 平台    | secrets                                                                                                                                  |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| macOS   | `MACOS_CERTIFICATE`（base64 的 .p12）、`MACOS_CERTIFICATE_PASSWORD`；公证还需 `APPLE_ID`、`APPLE_APP_SPECIFIC_PASSWORD`、`APPLE_TEAM_ID` |
| Windows | `WINDOWS_CERTIFICATE`（base64 的 .p12）、`WINDOWS_CERTIFICATE_PASSWORD`                                                                  |

值为空的 secret 会被清除，不传给 electron-builder：空的 `CSC_LINK` 会被当成路径，导致构建失败。

## 校验下载（SHA-256）

`SHA256SUMS.txt` 的每一行格式为 `<sha256>  <文件名>`。将该文件与安装包下载到同一目录后，按系统执行：

```bash
# Linux
sha256sum --check --ignore-missing SHA256SUMS.txt

# macOS
shasum -a 256 --check --ignore-missing SHA256SUMS.txt
```

```powershell
# Windows PowerShell：与 SHA256SUMS.txt 中对应行比较
(Get-FileHash .\ClarityOKR-0.3.8-win-x64.exe -Algorithm SHA256).Hash.ToLower()
```

使用 GitHub CLI 下载：

```bash
gh release download v0.3.8 -R Jackela/ClarityOKR -p '*.deb' -p SHA256SUMS.txt
```

## 未签名安装包的提示

- **macOS**：第一次打开时，在「应用程序」中右键应用并选择「打开」；也可在「系统设置 → 隐私与安全性」中允许。
- **Windows**：若 SmartScreen 拦截，点击「更多信息 → 仍要运行」。

## 相关检查

- CI 的 `test:release-config`（`scripts/release-config.test.mjs`）会锁定 Release 工作流的关键约束，改动 `release.yml` 时必须让它通过：
  - 只由 tag 推送或手动触发，不创建 tag；
  - 只追加安装包；
  - 计算校验和；
  - 签名只来自 secrets；
  - `ref` 只能用于 dry run。
- CI 的 `Build Release Artifacts` 在每个 PR 上三平台各打一次包，未签名，不上传。
- [Install smoke](./ci.md#install-smoke) 在 tag 上安装并启动真实安装包。
