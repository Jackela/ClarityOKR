import type { Logger } from '../../core/services/logger.service';
import { environment } from '../../../environments/environment';
import { type ClarificationState, type StateAction } from './clarification-state.types.js';
import { INITIAL_STATE, VALID_TRANSITIONS } from './clarification-state.constants.js';

/**
 * Validates a state transition according to the state machine rules.
 *
 * Checks if the transition from oldState to newState is allowed.
 * In development, throws an error for invalid transitions.
 * In production, falls back to the old state gracefully.
 *
 * @param oldState - The current state before transition
 * @param newState - The proposed new state
 * @param logger - Service for debug and error logging
 * @returns The new state if valid, or old state if invalid (in production)
 * @throws Error in development mode if transition is invalid
 */
export function validateClarificationTransition(
  oldState: ClarificationState,
  newState: ClarificationState,
  logger: Logger,
): ClarificationState {
  if (oldState.workflowState === newState.workflowState) {
    return newState;
  }

  const allowedTransitions = VALID_TRANSITIONS[oldState.workflowState];
  if (!allowedTransitions.includes(newState.workflowState)) {
    const error = `Invalid state transition: ${oldState.workflowState} -> ${newState.workflowState}`;
    logger.error('[STATE-MACHINE]', error);
    // Throw error in development, fall back to old state in production
    if (!environment.production) {
      throw new Error(error);
    }
    return oldState;
  }

  logger.info(
    '[STATE-MACHINE] Transition:',
    `${oldState.workflowState} -> ${newState.workflowState}`,
  );
  return newState;
}

type ActionOf<T extends StateAction['type']> = Extract<StateAction, { type: T }>;
type ActionReducer<T extends StateAction['type']> = (
  state: ClarificationState,
  action: ActionOf<T>,
  logger: Logger,
) => ClarificationState;

function start(state: ClarificationState, action: ActionOf<'START'>, logger: Logger) {
  const newState: ClarificationState = {
    ...INITIAL_STATE,
    workflowState: 'loading',
    isLoading: true,
    intent: action.payload.intent,
  };
  return validateClarificationTransition(state, newState, logger);
}

function setPrompt(state: ClarificationState, action: ActionOf<'SET_PROMPT'>, logger: Logger) {
  const { prompt } = action.payload;
  if (!prompt) {
    return { ...state, currentPrompt: null };
  }
  const newState: ClarificationState = {
    ...state,
    currentPrompt: prompt,
    isLoading: false,
    workflowState: 'prompting',
    history: [...state.history, prompt],
  };
  return validateClarificationTransition(state, newState, logger);
}

function setLoading(state: ClarificationState, action: ActionOf<'SET_LOADING'>) {
  const { loading } = action.payload;
  const newWorkflowState = loading ? 'loading' : state.workflowState;
  return {
    ...state,
    isLoading: loading,
    workflowState: newWorkflowState,
    ...(loading && { validationError: null }),
  };
}

function setError(state: ClarificationState, action: ActionOf<'SET_ERROR'>, logger: Logger) {
  const { error } = action.payload;
  if (!error) {
    return { ...state, error: null };
  }
  const newState: ClarificationState = {
    ...state,
    error,
    isLoading: false,
    workflowState: 'error',
  };
  return validateClarificationTransition(state, newState, logger);
}

function clearError(state: ClarificationState) {
  const newWorkflowState = state.workflowState === 'error' ? 'idle' : state.workflowState;
  return {
    ...state,
    error: null,
    workflowState: newWorkflowState,
  };
}

function recordSelection(state: ClarificationState, action: ActionOf<'RECORD_SELECTION'>) {
  const { promptId, optionId } = action.payload;
  const newSelections = { ...state.selections, [promptId]: optionId };
  const selectionCount = Object.keys(newSelections).length;

  // 自动计算就绪状态: 至少1个选择即为ready
  const isReadyToGenerate = selectionCount >= 1;
  const newWorkflowState = isReadyToGenerate ? 'ready' : state.workflowState;

  return {
    ...state,
    selections: newSelections,
    isReadyToGenerate,
    workflowState: newWorkflowState,
    validationError: null,
  };
}

function setGenerating(
  state: ClarificationState,
  _action: ActionOf<'SET_GENERATING'>,
  logger: Logger,
) {
  const newState: ClarificationState = {
    ...state,
    isLoading: true,
    workflowState: 'generating',
  };
  return validateClarificationTransition(state, newState, logger);
}

function setCompleted(
  state: ClarificationState,
  _action: ActionOf<'SET_COMPLETED'>,
  logger: Logger,
) {
  const newState: ClarificationState = {
    ...state,
    isLoading: false,
    workflowState: 'completed',
  };
  return validateClarificationTransition(state, newState, logger);
}

function restore(_state: ClarificationState, action: ActionOf<'RESTORE'>): ClarificationState {
  const { intent, sessionId, steps, ready } = action.payload;
  const history = steps.map((s) => s.prompt);
  const selections: Record<string, string> = {};
  for (const s of steps) if (s.selectedOptionId) selections[s.prompt.id] = s.selectedOptionId;
  const answered = Object.keys(selections).length > 0;
  const last = steps.at(-1);
  return {
    ...INITIAL_STATE,
    intent,
    sessionId,
    history,
    selections,
    isReadyToGenerate: answered,
    currentPrompt: ready ? null : (last?.prompt ?? null),
    workflowState: ready || last?.selectedOptionId ? 'ready' : 'prompting',
  };
}

/** One pure reducer per action type (T-26 PR-G2: the former switch, case bodies unchanged). */
const ACTION_REDUCERS: { [T in StateAction['type']]: ActionReducer<T> } = {
  START: start,
  SET_PROMPT: setPrompt,
  SET_LOADING: setLoading,
  SET_ERROR: setError,
  CLEAR_ERROR: clearError,
  RECORD_SELECTION: recordSelection,
  SET_SESSION_ID: (state, action) => ({ ...state, sessionId: action.payload.sessionId }),
  SET_VALIDATION_ERROR: (state, action) => ({ ...state, validationError: action.payload.message }),
  SET_INTENT: (state, action) => ({ ...state, intent: action.payload.intent }),
  SET_GENERATING: setGenerating,
  SET_COMPLETED: setCompleted,
  RESTORE: restore,
  LOAD_SNAPSHOT: (_state, action) => action.payload.state,
  RESET: () => INITIAL_STATE,
};

/**
 * Reducer - Pure function that processes all state transitions.
 *
 * Core rules:
 * 1. Validates state transitions for legality
 * 2. Computes new state based on action
 * 3. Automatically computes derived values (like isReadyToGenerate)
 *
 * @param state - Current state
 * @param action - Action to process
 * @param logger - Service for debug and error logging
 * @returns New state
 */
export function reduceClarificationState(
  state: ClarificationState,
  action: StateAction,
  logger: Logger,
): ClarificationState {
  logger.debug('[STATE-MACHINE] Reducer processing:', action.type);
  // An unknown action type (not in the union) leaves the state as it is, like the former default.
  if (!Object.hasOwn(ACTION_REDUCERS, action.type)) {
    return state;
  }
  const reduce = ACTION_REDUCERS[action.type] as ActionReducer<StateAction['type']>;
  return reduce(state, action as never, logger);
}
