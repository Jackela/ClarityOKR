import { GlobalErrorHandler } from './error-handler';

describe('Actual renderer global error handler', () => {
  let send: jest.Mock;
  beforeEach(() => {
    jest.useFakeTimers();
    send = jest.fn();
    Object.defineProperty(window, 'clarifyOkr', { configurable: true, value: { send } });
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    document.getElementById('global-error-container')?.remove();
    document.getElementById('global-error-styles')?.remove();
    Reflect.deleteProperty(window, 'clarifyOkr');
  });

  it('shows plain-text global errors without duplicate containers and removes notifications', () => {
    const handler = new GlobalErrorHandler();
    handler.handleError(new Error('<script>synthetic</script>'));
    handler.handleError(new Error('second'));
    const container = document.getElementById('global-error-container');
    expect(container?.children).toHaveLength(2);
    expect(container?.querySelector('script')).toBeNull();
    expect(send).toHaveBeenCalledTimes(2);
    send.mockImplementation(() => {
      throw new Error('disconnected');
    });
    handler.handleError(new Error('third'));
    Reflect.deleteProperty(window, 'clarifyOkr');
    handler.handleError(new Error(''));
    expect(container?.textContent).toContain('Unknown error');
    jest.advanceTimersByTime(5300);
    expect(container?.children).toHaveLength(0);
  });
});
