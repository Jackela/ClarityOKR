import { ClarificationStateMachine } from './clarification-state-machine.service';

const NO_KEY =
  "Error invoking remote method 'clarityokr:llm:next-question': Error: Invalid configuration: llm.apiKey: Required";

describe('ClarificationStateMachine: the missing AI service key (#234)', () => {
  const logger = { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() };
  const create = (): ClarificationStateMachine => {
    const state = new ClarificationStateMachine(logger as never);
    state.setLoading(true);
    return state;
  };

  it('turns the configuration text into the fixed sentence and a kind', () => {
    const state = create();
    state.setError({ message: NO_KEY, recoverable: true });
    expect(state.errorKind()).toBe('llm_key_missing');
    expect(state.errorMessage()).toBe('生成问题需要 AI 服务密钥。');
  });

  it('does the same for an error given as a string', () => {
    const state = create();
    state.setError(NO_KEY);
    expect(state.errorKind()).toBe('llm_key_missing');
  });

  it('leaves every other error as it is', () => {
    const state = create();
    state.setError('network error');
    expect(state.errorKind()).toBeNull();
    expect(state.errorMessage()).toBe('network error');
    state.clearError();
    expect(state.errorMessage()).toBeNull();
  });
});
