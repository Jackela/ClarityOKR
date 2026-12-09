import { Injectable, inject, signal } from '@angular/core';
import { readLlmKeyStatus, type LlmKeyStatus, type SetLlmKeyRequest } from '@clarityokr/contracts';

import { announceAgain } from './announce';
import { ClosedLoopApi } from './closed-loop-api.service';
import { COPY } from './copy';

/** What the dialog shows when the main process cannot be asked: 缺 key, encryption possible. */
const UNKNOWN_STATUS: LlmKeyStatus = {
  set: false,
  source: null,
  decryptFailed: false,
  canStore: true,
};

export type SaveOutcome =
  | { kind: 'ok' }
  /** The system cannot encrypt (D): nothing was written, the dialog switches to D. */
  | { kind: 'unavailable' }
  /** A saved key exists but cannot be read (E / C+E): clear it first. */
  | { kind: 'unreadable' }
  /** The main process refused the value (the dialog checks it first, so this is rare). */
  | { kind: 'invalid'; reason: 'empty' | 'too_long' | 'invalid_value' }
  | { kind: 'failed' };

/**
 * #234 state of the AI service key dialog (one per window): whether it is open, the last status
 * from the main process and the spoken announcements. The status is only the four fields of
 * {@link LlmKeyStatus}; the key itself is never kept here: it goes from the input to the main
 * process in {@link save} and is not stored on any signal, field or log line.
 */
@Injectable({ providedIn: 'root' })
export class LlmKeyStore {
  private readonly api = inject(ClosedLoopApi);

  readonly status = signal<LlmKeyStatus>(UNKNOWN_STATUS);
  readonly isOpen = signal(false);
  /** The text of the main window's 《role=status》 live region. */
  readonly announcement = signal('');
  /** Where the focus goes back to when the dialog closes (the entry or the wizard button). */
  private opener: HTMLElement | null = null;
  private opening = false;

  /** Opens the dialog (from the title card entry or from the wizard error). */
  async open(opener: HTMLElement | null): Promise<void> {
    if (this.isOpen() || this.opening) return;
    this.opening = true;
    this.opener = opener;
    try {
      await this.refresh();
      this.isOpen.set(true);
    } finally {
      this.opening = false;
    }
  }

  close(): void {
    this.isOpen.set(false);
  }

  /** The element to focus after the dialog closed (falls back to the title card entry). */
  returnTarget(): HTMLElement | null {
    if (this.opener?.isConnected) return this.opener;
    return document.querySelector<HTMLElement>('[data-testid="llm-key-entry"]');
  }

  /** Reads the status again; when the main process cannot be asked, the dialog shows 未设置. */
  async refresh(): Promise<void> {
    const reply = await this.api.llmKeyStatus();
    this.status.set((reply.ok ? readLlmKeyStatus(reply.data) : null) ?? UNKNOWN_STATUS);
  }

  announce(text: string): void {
    announceAgain(this.announcement, text);
  }

  async save(apiKey: string): Promise<SaveOutcome> {
    const request: SetLlmKeyRequest = { apiKey };
    const reply = await this.api.llmKeySet(request);
    if (reply.ok) {
      const status = readLlmKeyStatus(reply.data);
      if (!status) return { kind: 'failed' };
      this.status.set(status);
      this.announce(COPY.llmKey.saved);
      return { kind: 'ok' };
    }
    switch (reply.error.code) {
      case 'ENCRYPTION_UNAVAILABLE':
        this.status.update((s) => ({ ...s, canStore: false }));
        return { kind: 'unavailable' };
      case 'STORED_KEY_UNREADABLE':
        await this.refresh();
        return { kind: 'unreadable' };
      case 'INVALID_REQUEST': {
        const reason = (reply.error as { reason?: unknown }).reason;
        if (reason === 'empty' || reason === 'too_long' || reason === 'invalid_value') {
          return { kind: 'invalid', reason };
        }
        return { kind: 'failed' };
      }
      default:
        return { kind: 'failed' };
    }
  }

  /** Deletes the saved key; true when the main process did it (the status is the new one). */
  async clear(): Promise<boolean> {
    const reply = await this.api.llmKeyClear();
    const status = reply.ok ? readLlmKeyStatus(reply.data) : null;
    if (!status) return false;
    this.status.set(status);
    this.announce(COPY.llmKey.cleared);
    return true;
  }
}
