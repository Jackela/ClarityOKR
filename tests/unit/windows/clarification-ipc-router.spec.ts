import { jest } from '@jest/globals';
import { IPC_CHANNELS, clarificationPromptResponseSchema } from '@clarityokr/contracts';
import { ClarificationIpcRouter } from '@clarityokr/main/windows/clarification-ipc-router';
import type { ClarificationIpcRouterDeps } from '@clarityokr/main/windows/clarification-ipc-router';

it('returns next questions in the renderer shared response envelope', async () => {
  const handlers = new Map<string, (event: unknown, payload: unknown) => Promise<unknown>>();
  const prompt = {
    id: 'q2',
    sequence: 1,
    question: 'Which outcome matters?',
    context: 'Team goal',
    options: [
      { id: 'a', label: 'Quality', scopeTag: 'llm' },
      { id: 'b', label: 'Speed', scopeTag: 'llm' },
    ],
  };
  const context = {
    turns: [{ questionId: 'q1', optionId: 'a', timestamp: new Date().toISOString() }],
  };
  const getNextQuestion = jest
    .fn<(...args: unknown[]) => Promise<typeof prompt>>()
    .mockResolvedValue(prompt);
  const deps = {
    ipcMain: {
      handle: (channel: string, handler: (event: unknown, payload: unknown) => Promise<unknown>) =>
        handlers.set(channel, handler),
      on: jest.fn(),
    },
    getAllWebContents: () => [],
    sessionManager: { getCurrentSessionId: () => 'session-1' },
    promptHandler: { getNextQuestion },
    responseHandler: {},
    draftHandler: {},
    okrRepository: {},
    stickyWindowManager: {},
    actionLogService: {},
  } as unknown as ClarificationIpcRouterDeps;
  ClarificationIpcRouter.registerHandlers(deps);
  const handler = handlers.get(IPC_CHANNELS.LLM_NEXT_QUESTION);
  expect(handler).toBeDefined();
  const response = await handler?.(
    {},
    { context, lastChoice: { questionId: 'q1', optionId: 'a' } },
  );
  expect(clarificationPromptResponseSchema.parse(response).prompt).toEqual(prompt);
  expect(getNextQuestion).toHaveBeenCalledWith('session-1', 'q1', context);
});

function editRouter() {
  const handlers = new Map<string, (event: unknown, payload: unknown) => Promise<unknown>>();
  const document = {
    id: 'okr-1',
    objective: 'Original',
    sourceSessionId: 'session-1',
    generatedAt: '2026-10-09T00:00:00.000Z',
    manualEdits: [],
    keyResults: [{ id: 'kr-1', statement: 'Existing result' }],
  };
  const save = jest.fn<(...args: unknown[]) => Promise<void>>().mockResolvedValue(undefined);
  const send = jest.fn();
  const deps = {
    ipcMain: {
      handle: (channel: string, handler: (event: unknown, payload: unknown) => Promise<unknown>) =>
        handlers.set(channel, handler),
      on: jest.fn(),
    },
    getAllWebContents: () => [{ send }],
    okrRepository: {
      findById: jest.fn<() => Promise<unknown>>().mockResolvedValue(document),
      save,
    },
    actionLogService: { logAction: jest.fn<() => Promise<void>>().mockResolvedValue(undefined) },
    sessionManager: {},
    promptHandler: {},
    responseHandler: {},
    draftHandler: {},
    stickyWindowManager: {},
  } as unknown as ClarificationIpcRouterDeps;
  ClarificationIpcRouter.registerHandlers(deps);
  return { handlers, document, save, send };
}

it('persists only validated editable fields and broadcasts server-owned metadata', async () => {
  const { handlers, document, save, send } = editRouter();
  const result = await handlers.get(IPC_CHANNELS.OKR_UPDATE)?.(
    {},
    {
      id: document.id,
      objective: 'Edited',
      keyResults: document.keyResults,
      sourceSessionId: 'forged',
      generatedAt: 'forged',
      manualEdits: [{ forged: true }],
    },
  );
  expect(result).toEqual({ ...document, objective: 'Edited' });
  expect(save).toHaveBeenCalledWith(result);
  expect(send).toHaveBeenCalledWith(IPC_CHANNELS.OKR_GENERATE, { okr: result });
});

it('rejects invalid edits before persistence or broadcasts', async () => {
  const { handlers, document, save, send } = editRouter();
  await expect(
    handlers.get(IPC_CHANNELS.OKR_UPDATE)?.({}, { id: document.id, objective: '', keyResults: [] }),
  ).rejects.toThrow();
  expect(save).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

// T-26 PR-G4: registerHandlers was split into one factory per channel. This pins the exact
// channels, their order and handle-vs-on, and that each handler reads its deps at registration.
it('registers the same channels in the same order (handle vs on)', () => {
  const calls: string[] = [];
  const deps = {
    ipcMain: {
      handle: (channel: string) => calls.push(`handle:${channel}`),
      on: (channel: string) => calls.push(`on:${channel}`),
    },
    getAllWebContents: () => [],
    sessionManager: {},
    promptHandler: {},
    responseHandler: {},
    draftHandler: {},
    okrRepository: {},
    stickyWindowManager: {},
    actionLogService: {},
  } as unknown as ClarificationIpcRouterDeps;
  ClarificationIpcRouter.registerHandlers(deps);
  expect(calls).toEqual([
    `handle:${IPC_CHANNELS.CLARIFICATION_PROMPT}`,
    `on:${IPC_CHANNELS.CLARIFICATION_RESPOND}`,
    `handle:${IPC_CHANNELS.LLM_NEXT_QUESTION}`,
    `handle:${IPC_CHANNELS.LLM_GENERATE_DRAFT}`,
    `handle:${IPC_CHANNELS.OKR_UPDATE}`,
    `handle:${IPC_CHANNELS.STICKY_REOPEN}`,
    `handle:${IPC_CHANNELS.OKR_LATEST}`,
    `handle:${IPC_CHANNELS.OKR_GENERATE}`,
  ]);
});

it('binds the deps given at registration, not ones swapped in later', async () => {
  const handlers = new Map<string, (event: unknown, payload?: unknown) => Promise<unknown>>();
  const loadLatest = jest.fn<() => Promise<unknown>>().mockResolvedValue({ id: 'okr-1' });
  const deps = {
    ipcMain: {
      handle: (channel: string, handler: (event: unknown, payload?: unknown) => Promise<unknown>) =>
        handlers.set(channel, handler),
      on: jest.fn(),
    },
    getAllWebContents: () => [],
    sessionManager: {},
    promptHandler: {},
    responseHandler: {},
    draftHandler: {},
    okrRepository: { loadLatest },
    stickyWindowManager: {},
    actionLogService: {},
  } as unknown as ClarificationIpcRouterDeps;
  ClarificationIpcRouter.registerHandlers(deps);
  (deps as { okrRepository: unknown }).okrRepository = {
    loadLatest: () => Promise.reject(new Error('late swap must not be used')),
  };
  await expect(handlers.get(IPC_CHANNELS.OKR_LATEST)?.({})).resolves.toEqual({ id: 'okr-1' });
  expect(loadLatest).toHaveBeenCalledTimes(1);
});

it('LLM_NEXT_QUESTION and LLM_GENERATE_DRAFT reject legacy payloads without a session and unknown payloads', async () => {
  const handlers = new Map<string, (event: unknown, payload?: unknown) => Promise<unknown>>();
  const deps = {
    ipcMain: {
      handle: (channel: string, handler: (event: unknown, payload?: unknown) => Promise<unknown>) =>
        handlers.set(channel, handler),
      on: jest.fn(),
    },
    getAllWebContents: () => [],
    sessionManager: { getCurrentSessionId: () => null },
    promptHandler: {},
    responseHandler: {},
    draftHandler: {},
    okrRepository: {},
    stickyWindowManager: {},
    actionLogService: {},
  } as unknown as ClarificationIpcRouterDeps;
  ClarificationIpcRouter.registerHandlers(deps);
  const context = { turns: [] };
  await expect(
    handlers.get(IPC_CHANNELS.LLM_NEXT_QUESTION)?.(
      {},
      { context, lastChoice: { questionId: 'q1', optionId: 'a' } },
    ),
  ).rejects.toThrow('No active session found');
  await expect(handlers.get(IPC_CHANNELS.LLM_NEXT_QUESTION)?.({}, { nope: 1 })).rejects.toThrow(
    'Invalid payload format for LLM_NEXT_QUESTION',
  );
  await expect(handlers.get(IPC_CHANNELS.LLM_GENERATE_DRAFT)?.({}, { context })).rejects.toThrow(
    'No active session found',
  );
  await expect(handlers.get(IPC_CHANNELS.LLM_GENERATE_DRAFT)?.({}, { nope: 1 })).rejects.toThrow(
    'Invalid payload format for LLM_GENERATE_DRAFT',
  );
});
