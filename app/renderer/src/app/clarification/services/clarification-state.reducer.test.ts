import { Logger } from '../../core/services/logger.service';
import { INITIAL_STATE } from './clarification-state.constants.js';
import { reduceClarificationState } from './clarification-state.reducer';
import type { ClarificationState, StateAction } from './clarification-state.types.js';

// T-26 PR-G2: the reducer moved from a switch to one function per action type. These pin the
// edges the switch handled through `default`, and the pass-through actions, on both versions.
describe('reduceClarificationState', () => {
  const logger = new Logger();
  const state: ClarificationState = {
    ...INITIAL_STATE,
    intent: 'goal',
    workflowState: 'prompting',
  };

  it.each(['NOT_AN_ACTION', 'toString', 'constructor', '__proto__', 'hasOwnProperty'])(
    'leaves the state unchanged (same object) for an unknown action type %s',
    (type) => {
      const action = { type } as unknown as StateAction;
      expect(reduceClarificationState(state, action, logger)).toBe(state);
    },
  );

  it('LOAD_SNAPSHOT returns the snapshot itself and RESET the initial state', () => {
    const snapshot: ClarificationState = { ...INITIAL_STATE, intent: 'snap' };
    expect(
      reduceClarificationState(
        state,
        { type: 'LOAD_SNAPSHOT', payload: { state: snapshot } },
        logger,
      ),
    ).toBe(snapshot);
    expect(reduceClarificationState(state, { type: 'RESET' }, logger)).toBe(INITIAL_STATE);
  });

  it('SET_SESSION_ID, SET_VALIDATION_ERROR and SET_INTENT only change their own field', () => {
    expect(
      reduceClarificationState(
        state,
        { type: 'SET_SESSION_ID', payload: { sessionId: 's1' } },
        logger,
      ),
    ).toEqual({ ...state, sessionId: 's1' });
    expect(
      reduceClarificationState(
        state,
        { type: 'SET_VALIDATION_ERROR', payload: { message: 'bad' } },
        logger,
      ),
    ).toEqual({ ...state, validationError: 'bad' });
    expect(
      reduceClarificationState(state, { type: 'SET_INTENT', payload: { intent: 'new' } }, logger),
    ).toEqual({ ...state, intent: 'new' });
  });

  it('RESTORE with no steps and not ready goes back to prompting with no current prompt', () => {
    const restored = reduceClarificationState(
      state,
      { type: 'RESTORE', payload: { intent: 'again', sessionId: 's2', steps: [], ready: false } },
      logger,
    );
    expect(restored).toEqual({
      ...INITIAL_STATE,
      intent: 'again',
      sessionId: 's2',
      history: [],
      selections: {},
      isReadyToGenerate: false,
      currentPrompt: null,
      workflowState: 'prompting',
    });
  });
});
