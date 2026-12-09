# 真机检查清单（无法在 GitHub 托管机器上自动化的项）

本文列出 ClarityOKR 发版前仍需在真实电脑上人工确认的项目，以及每一项为什么不能自动化。它取代 [#200](https://github.com/Jackela/ClarityOKR/issues/200) 的跟踪。能在 GitHub 托管机器上自动化的部分都已放进 CI 与 [Install smoke](./ci.md#install-smoke)，见文末「已自动化」。

根目录的 `MANUAL_TEST_CHECKLIST.md` 是 2026-03 的历史记录，不再维护；以本文为准。

## 什么时候做

- 每次发版前，在至少一台 Windows 11 和一台 macOS（Apple 芯片）上，用 Release 里的安装包走一遍下表。
- 改动托盘、窗口外壳、退出流程（`app/main/src/lifecycle/`、`app/main/src/main.ts`）或打包配置后，再走一遍相关项。
- 记录方式：在对应的发版 PR 或 Release 讨论里写明系统版本、安装包文件名和每项结果。

## 清单

| #   | 项目                      | 平台                                           | 怎么做                                                                                                                                      | 预期                                                                                  | 为什么不能自动化                                                                                                                                                                                                                                    |
| --- | ------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 托盘菜单（macOS）         | macOS                                          | 点击菜单栏里的 ClarityOKR 图标；分别点「显示便签」「退出」                                                                                  | 弹出「显示便签 / 退出」菜单；「显示便签」叫回便签，「退出」按退出确认流程走           | macOS 上点击状态项会进入系统的菜单跟踪循环（`popUpContextMenu`），System Events 的点击要等菜单关闭才返回，脚本无法同时读取并点击菜单项。图标确实显示在菜单栏、Dock 点击、⌘Q 已自动化                                                                |
| 2   | 托盘右键菜单（Windows）   | Windows                                        | 右键通知区域的 ClarityOKR 图标                                                                                                              | 弹出同样的菜单，两项可用                                                              | 左键真实点击已自动化；右键菜单是系统弹出菜单，UI Automation 在托管机器上读取不稳定，不作为自动化检查                                                                                                                                                |
| 3   | 托盘图标外观              | 三个平台                                       | 浅色 / 深色菜单栏或任务栏、125% / 200% 缩放下看图标                                                                                         | 图标清晰，macOS 模板图随深浅色反色                                                    | 需要人眼判断显示效果；托管机器只有一种主题与缩放                                                                                                                                                                                                    |
| 4   | Linux 托盘                | Linux（GNOME + AppIndicator 扩展、KDE Plasma） | 安装 .deb 或运行 AppImage，查看托盘并点击                                                                                                   | 有托盘图标，菜单可用                                                                  | CI 的 Linux 用 Xvfb，没有托盘宿主（StatusNotifier / AppIndicator）和面板                                                                                                                                                                            |
| 5   | N15：真正没有托盘的桌面   | Linux（未装 AppIndicator 扩展的 GNOME）        | 打开应用，只留便签，点「隐藏」                                                                                                              | 「隐藏」变为「退出 ClarityOKR（没有托盘图标，隐藏后无法唤回）」；有未保存内容时先确认 | 逻辑和文案已在 E2E 用模拟的「托盘缺失」测过；真实桌面上 `new Tray()` 是否失败、如何上报，只能在那样的桌面上看                                                                                                                                       |
| 6   | N16 / N22：真实注销与关机 | Windows（必做）、macOS                         | 在复盘里输入内容不保存，然后注销 / 关机                                                                                                     | 不弹确认、不阻止关机；重新登录后打开应用，未保存内容作为草稿恢复，数据完好            | 事件处理（`query-session-end` / `session-end`）已在已安装应用上模拟；真的注销或关机会结束托管机器的会话，作业随之中断                                                                                                                               |
| 7   | Windows SmartScreen       | Windows                                        | 用浏览器从 Release 下载安装包（带「来自网络」标记）后双击                                                                                   | 未签名时出现 SmartScreen 提示，「更多信息 → 仍要运行」可继续安装                      | 需要带 Mark-of-the-Web 的下载文件、由资源管理器启动以及 SmartScreen 的在线信誉服务；托管机器是服务器镜像，结果不代表用户电脑。CI 只记录 `Get-AuthenticodeSignature` = NotSigned                                                                     |
| 8   | macOS Gatekeeper          | macOS                                          | 用浏览器下载 dmg，拖入「应用程序」后第一次打开                                                                                              | 未签名时被拦下；在「系统设置 → 隐私与安全性」点「仍要打开」后可以运行，之后不再提示   | 需要带 quarantine 属性的下载、由访达 / LaunchServices 启动和人工点击系统对话框；CI 只记录 `codesign` / `spctl` 输出                                                                                                                                 |
| 9   | 代码签名与公证            | macOS、Windows                                 | 配置证书后构建，检查 `codesign --verify --deep --strict`、`spctl --assess`、`Get-AuthenticodeSignature` = Valid，以及第 7、8 项不再出现警告 | 签名有效、公证通过                                                                    | 项目没有签名证书。需要 Apple Developer Program（付费年费，用于 Developer ID 证书和公证）和 Windows 代码签名证书（向 CA 购买 OV / EV 证书，或使用云签名服务）。**不在本项目范围内购买或注册**；配置方式见 [release.md 的「签名」](./release.md#签名) |

## 已自动化（不必人工再测）

| 项目                                           | 在哪                                             | 怎么测的                                                                                                |
| ---------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| 托盘图标创建成功；N15 在有托盘时「隐藏」只隐藏 | Install smoke（4 平台）                          | 日志没有「Could not create the tray icon」；只剩便签可见时 `hideQuits === false`                        |
| 托盘图标真实显示在 macOS 菜单栏                | Install smoke（mac-arm64、mac-x64）              | System Events：应用在菜单栏有 1 个状态项                                                                |
| 真实左键点击 Windows 托盘图标叫回便签          | Install smoke（win）                             | UI Automation 在通知区域 / 隐藏图标浮层找到图标，真实鼠标点击（`tests/e2e/install-smoke/win-tray.ps1`） |
| 真实点击 Dock 图标叫回便签                     | Install smoke（mac-arm64）                       | System Events 点击 Dock 图标                                                                            |
| ⌘Q 真实按键退出                                | Install smoke（mac-arm64、mac-x64）              | System Events 真实按 ⌘Q，退出码 0，数据库完好                                                           |
| Dock 菜单「退出」                              | Install smoke（mac-arm64）                       | System Events 打开 Dock 图标菜单并点 Quit，退出码 0                                                     |
| 再次启动已安装的应用（单实例）                 | Install smoke（4 平台）                          | 第二个进程退出码 0，原进程叫回便签                                                                      |
| N16 / N22 事件处理（模拟）                     | Install smoke（win）                             | 所有窗口 `query-session-end` + `session-end`，不弹确认、退出码 0，草稿写入 `drafts/sticky.json`         |
| N15 无托盘时的文案与退出确认（模拟）           | E2E `shell-recall-no-tray.spec.ts`               | 模拟托盘缺失                                                                                            |
| 托盘菜单模板与各平台点击接线                   | 单元测试 `tests/unit/main/tray-and-menu.spec.ts` | —                                                                                                       |

托管机器的能力（2026-12-09 探测）：macOS 镜像给 `osascript` 授了辅助功能权限，可以用 System Events 做真实点击和按键；Windows 机器以 runneradmin 登录在交互式 console 会话里，有任务栏和通知区域，可以用 UI Automation 和真实鼠标；Intel 的 macOS 镜像（macos-26-intel）里 Dock 对 System Events 没有 UI 元素，所以 Dock 的两项只在 arm64 上测；Linux 只有 Xvfb，没有托盘宿主和 Dock。
