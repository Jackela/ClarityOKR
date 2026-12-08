# 澄清流程状态机

澄清向导有两台互相独立的有限状态机：

- **渲染进程**管界面上的工作流状态；
- **主进程**管会话本身的生命周期。

两者只通过 IPC 交换数据（会话 id、问题、选择、草稿），不共享状态。

本文对应的代码：

| 位置     | 文件                                                                                                         |
| -------- | ------------------------------------------------------------------------------------------------------------ |
| 渲染进程 | `app/renderer/src/app/clarification/services/clarification-state-machine.service.ts`（对外 API）             |
| 渲染进程 | `clarification-state.reducer.ts` / `.effects.ts` / `.selectors.ts` / `.constants.ts` / `.types.ts`（同目录） |
| 主进程   | `app/main/src/clarification/clarification-state-machine.ts`                                                  |
| 主进程   | `clarification-session-manager.ts` 及 `*-handler.ts`（同目录）                                               |
| 共享类型 | `packages/contracts/src/workflow-state.ts`（`WorkflowState`）                                                |

## 渲染进程：工作流状态（`WorkflowState`）

`ClarificationStateMachine` 是一个 Angular 服务，状态存放在 signal 中。所有变更都经由 `dispatch(action)` 进入 reducer；effects 文件给每个动作提供一个具名方法（`start()`、`setPrompt()`……），组件和 `ClarificationOrchestrator` 只调用这些方法。

### 合法转换（`VALID_TRANSITIONS`）

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> loading
  loading --> prompting
  loading --> generating
  loading --> error
  prompting --> loading
  prompting --> ready
  prompting --> generating
  prompting --> error
  ready --> generating
  ready --> loading
  ready --> error
  generating --> completed
  generating --> error
  completed --> idle
  error --> idle
  error --> loading
  error --> prompting
```

### 动作

| 动作                                                     | 效果                                                                                             | 是否校验转换   |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | -------------- |
| `START`                                                  | 记录 intent，进入 `loading`                                                                      | 是             |
| `SET_PROMPT`                                             | 设置当前问题，进入 `prompting`                                                                   | 是             |
| `SET_LOADING`                                            | `true` 时进入 `loading`；`false` 只清掉 `isLoading`                                              | 是             |
| `SET_ERROR`                                              | 记录错误，进入 `error`                                                                           | 是             |
| `CLEAR_ERROR`                                            | 清掉错误；如果当前是 `error`，回到 `idle`                                                        | —              |
| `RECORD_SELECTION`                                       | 记录对某个问题的选择；有至少一个选择后进入 `ready`                                               | —              |
| `SET_GENERATING` / `SET_COMPLETED`                       | 进入 `generating` / `completed`                                                                  | 是             |
| `SET_SESSION_ID` / `SET_INTENT` / `SET_VALIDATION_ERROR` | 只改对应字段                                                                                     | —              |
| `RESTORE`                                                | 从草稿恢复（会话、intent、历史）；最后一个问题已作答或已就绪时进入 `ready`，否则进入 `prompting` | 否（直接恢复） |
| `LOAD_SNAPSHOT`                                          | 整体替换为给定状态（测试和内部用）                                                               | 否             |
| `RESET`                                                  | 回到 `INITIAL_STATE`（`idle`）                                                                   | 否             |

**非法转换：**

- 开发构建（`environment.production === false`）里直接抛错，问题在测试中就会暴露；
- 生产构建里记一条错误日志，并保留原状态，不让界面崩溃。

## 主进程：会话状态（`ClarificationStatus`）

```mermaid
stateDiagram-v2
  [*] --> collecting
  collecting --> ready
  collecting --> completed
  ready --> collecting
  ready --> completed
  completed --> [*]
```

- **`collecting`**：仍在提问 / 收集回答。新的回答（`clarification-response-handler`）会把 `ready` 拉回 `collecting`。
- **`ready`**：信息足够生成草稿。生成问题或草稿时（`clarification-prompt-handler`、`clarification-draft-handler`），满足条件就转到 `ready`。
- **`completed`**：会话已结束（`ClarificationSessionManager.endSession`），这是终态，不能再转出。

**规则：**

- `transition()` 遇到非法转换时抛出 `StateTransitionError`；
- 调用方先用 `canTransition()` 判断，再进行转换；
- 会话通过 `SqliteSessionRepository` 存入 SQLite。

## 测试

| 范围               | 文件                                                                                                  |
| ------------------ | ----------------------------------------------------------------------------------------------------- |
| 单元（两台状态机） | `tests/unit/clarification/`（如 `clarification-state-machine.spec.ts`、`state-machine.main.spec.ts`） |
| 组件               | `app/renderer/src/app/clarification/services/*.test.ts`                                               |
| 集成               | `tests/integration/specs/clarification.*.spec.ts`                                                     |

两部分都计入覆盖率门禁，见 [ci.md](./ci.md#覆盖率门禁)。

## 历史

[`docs/plans/2026-03-05-clarification-state-machine.md`](./plans/2026-03-05-clarification-state-machine.md) 是一份实施计划：用可区分联合表示状态，并用 `@ngrx/component-store` 承载状态。这份计划没有按原样落地，现在的实现是上文描述的 `VALID_TRANSITIONS` + reducer + signals，项目里也没有 ComponentStore。

早先的 `clarification-state-machine-architecture.md` 和本文的旧版已合并进本文。
