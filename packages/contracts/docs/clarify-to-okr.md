# Clarify-to-OKR contracts

The shared types and IPC channels for the clarify → generate → edit → export flow. The code is the source of truth. This page only maps it.

| What                                                               | File                                                            |
| ------------------------------------------------------------------ | --------------------------------------------------------------- |
| Types                                                              | `packages/contracts/src/clarify-to-okr.contract.ts`             |
| Zod schemas                                                        | `packages/contracts/src/validators/clarify-to-okr.validator.ts` |
| Channel names                                                      | `packages/contracts/src/ipc-channels.ts`                        |
| Closed-loop payloads (progress, review, export, import, reminders) | `packages/contracts/src/closed-loop-ipc/`                       |

## Flow

1. **Clarify.** The renderer sends the user's intent. The main process opens a `ClarificationSession` (`collecting`) and returns `ClarificationPrompt`s with 2–5 `ClarificationOption`s each. The user's choices are recorded as `ClarificationSelection`s. See [clarification-state-machine.md](../../../docs/clarification-state-machine.md).
2. **Generate.** `LLM_GENERATE_DRAFT` asks the model for a draft. The resulting `OKRDocument` is broadcast to every window on `OKR_GENERATE`.
3. **Edit.** `OKR_UPDATE` validates the editable fields with `updateOKRRequestSchema`, saves the document, broadcasts it on `OKR_GENERATE` and logs an `edit` action. (`OKRDocument.manualEdits` / `ManualEditRecord` are still part of the type, but nothing fills them today; the list is always empty.)
4. **Regenerate key results.** `OKR_REGENERATE_KRS` → `KrRegenerationService` (`app/main/src/regenerate/kr-regeneration.service.ts`). The model proposes a new KR set for the existing objective, and progress is kept on KR ids the model returns. There is no whole-document regenerate.
5. **Export.**
   - `CLIPBOARD_EXPORT` (`{ okrId }`) copies the same Markdown as the `.md` export to the system clipboard.
   - `EXPORT_SAVE` (`{ okrId, format: 'md' | 'json' }`) writes a file.
   - `EXPORT_BACKUP` writes a full backup.

## Clarification channels

| Channel                 | Payload                                                                                                  |
| ----------------------- | -------------------------------------------------------------------------------------------------------- |
| `CLARIFICATION_PROMPT`  | `ClarificationPromptRequest` `{ sessionId, intent }` → `ClarificationPromptResponse` `{ prompt }`        |
| `CLARIFICATION_RESPOND` | `ClarificationOptionSelection` `{ sessionId, promptId, optionId }`                                       |
| `LLM_NEXT_QUESTION`     | `{ sessionId, currentQuestionId, context }`; the older `{ context, lastChoice }` shape is still accepted |
| `LLM_GENERATE_DRAFT`    | `{ sessionId }`; the older `{ context }` shape is still accepted                                         |

## Validation

Every request is parsed in the main process before a handler runs:

- **Clarification channels** use the Zod schemas. An invalid payload rejects the `invoke` with an error.
- **Closed-loop channels** use the `closed-loop-ipc` validators. An invalid payload gets an `IpcResult` failure with code `INVALID_REQUEST`.

Either way, an invalid payload never reaches a service. Timestamps are ISO-8601 strings.

`IPC_CHANNELS.SESSION_PERSIST` and `PersistClarificationRequest` are still defined, but no handler is registered for them. Sessions are saved inside the main process.

## Action log

`UserActionLogEntry` (`actionType`: `generate` | `regenerate` | `edit` | `copy`) records user actions in the local SQLite database through `SqliteActionLogWriter`. Nothing is sent off the machine.
