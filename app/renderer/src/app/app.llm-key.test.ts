import { TestBed } from '@angular/core/testing';

import { AppComponent } from './app.component';
import { ClarificationOrchestratorService } from './clarification/services/clarification-orchestrator.service';
import { ClarificationStateMachine } from './clarification/services/clarification-state-machine.service';
import { ClosedLoopApi } from './closed-loop/closed-loop-api.service';
import { LlmKeyStore } from './closed-loop/llm-key.store';
import { Logger } from './core/services/logger.service';
import { OkrStickyService } from './okr-sticky/services/okr-sticky.service';

describe('AppComponent: the AI service key entry (#234)', () => {
  const state = {
    reset: jest.fn(),
    workflowState: () => 'idle',
    history: () => [],
    hasPrompt: () => false,
    hasError: () => false,
    getStateSnapshot: () => ({ selections: {} }),
    isReadyToGenerate: () => false,
    currentPrompt: () => null,
  };
  const api = {
    onEvent: jest.fn(() => jest.fn()),
    reportUnsaved: jest.fn().mockResolvedValue({ ok: true, data: { recorded: true } }),
    llmKeyStatus: jest.fn().mockResolvedValue({
      ok: true,
      data: { set: false, source: null, decryptFailed: false, canStore: true },
    }),
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        { provide: ClarificationStateMachine, useValue: state },
        { provide: ClarificationOrchestratorService, useValue: {} },
        { provide: OkrStickyService, useValue: { getCurrentViewModel: () => null } },
        { provide: Logger, useValue: {} },
        { provide: ClosedLoopApi, useValue: api },
      ],
    }).overrideComponent(AppComponent, { set: { template: '', imports: [] } });
  });

  it('opens the dialog for the element that asked and remembers it for the focus', async () => {
    const component = TestBed.createComponent(AppComponent).componentInstance;
    const store = TestBed.inject(LlmKeyStore);
    const button = document.createElement('button');
    document.body.appendChild(button);
    component.openKeyDialog(button);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api.llmKeyStatus).toHaveBeenCalledTimes(1);
    expect(store.isOpen()).toBe(true);
    expect(store.returnTarget()).toBe(button);
    store.close();
    button.remove();
  });

  it('a second request while it is open does nothing', async () => {
    const component = TestBed.createComponent(AppComponent).componentInstance;
    const store = TestBed.inject(LlmKeyStore);
    api.llmKeyStatus.mockClear();
    component.openKeyDialog(null);
    component.openKeyDialog(null);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api.llmKeyStatus).toHaveBeenCalledTimes(1);
    store.close();
  });
});
