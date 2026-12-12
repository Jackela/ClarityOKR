import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

import { EditModeStore } from '../okr-sticky/state/edit-mode.store';
import { ANNOUNCE_GAP_MS } from './announce';
import { TextEditComponent } from './text-edit.component';

/**
 * #119 G10 ①③③b④⑧ and T13 (spec v4.6 §3.9b, decision.md 12-09 B) on the text edit form wired to
 * a real EditModeStore, so the renumbering, the undo stack and the no-op of disabled buttons are
 * checked on the real state. The same checks run in both windows in E2E (#119 G10 spec).
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: true,
  imports: [TextEditComponent],
  providers: [EditModeStore],
  template: `<clarityokr-text-edit
    [objective]="editor.draftObjective()"
    [keyResults]="editor.draftKeyResults()"
    [canUndo]="editor.canUndo()"
    [canRedo]="editor.canRedo()"
    [canSave]="editor.isDirty() && editor.isValid()"
    (deleteKr)="editor.deleteKeyResult($event)"
    (moveKr)="editor.moveKeyResult($event.id, $event.direction)"
    (undo)="editor.undo()"
    (redo)="editor.redo()"
  />`,
})
class Host {
  readonly editor = inject(EditModeStore);
}

describe('#119 key result delete / move buttons in the text edit (G10, T13)', () => {
  let fixture: ComponentFixture<Host>;
  const editor = (): EditModeStore => fixture.componentInstance.editor;
  const root = (): HTMLElement => fixture.nativeElement;
  const q = (id: string): HTMLElement | null => root().querySelector(`[data-testid="${id}"]`);
  const render = (): void => fixture.detectChanges();
  const ids = (): string[] =>
    editor()
      .draftKeyResults()
      .map((kr) => kr.id);
  const named = (re: RegExp): HTMLElement[] =>
    Array.from(root().querySelectorAll<HTMLElement>('[aria-label]')).filter((el) =>
      re.test(el.getAttribute('aria-label')!),
    );
  const labels = (kind: '删除' | '上移' | '下移'): string[] =>
    named(new RegExp(`^${kind}关键结果 \\d+$`)).map((el) => el.getAttribute('aria-label')!);
  const disabledLabels = (): string[] =>
    named(/关键结果 \d+$/)
      .filter((el) => el.getAttribute('aria-disabled') === 'true')
      .map((el) => el.getAttribute('aria-label')!);

  const open = (count: number): void => {
    TestBed.configureTestingModule({ imports: [Host] });
    fixture = TestBed.createComponent(Host);
    document.body.appendChild(fixture.nativeElement);
    editor().enterEditMode(
      '目标',
      Array.from({ length: count }, (_, i) => ({
        id: `k${i + 1}`,
        statement: `关键结果文字 ${i + 1}`,
        successMetric: `度量 ${i + 1}`,
      })),
      'okr-1',
    );
    render();
  };
  const click = (id: string): void => {
    q(id)!.click();
    render();
  };
  /** Runs the timers (announcement gap, focus after render). */
  const settle = (): void => {
    jest.advanceTimersByTime(ANNOUNCE_GAP_MS + 1);
    render();
  };

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    fixture.nativeElement.remove();
    jest.useRealTimers();
  });

  /** ① and ③ for m key results. */
  const checkCountsAndDisabled = (m: number): void => {
    const n = Array.from({ length: m }, (_, i) => i + 1);
    expect(labels('删除')).toEqual(n.map((i) => `删除关键结果 ${i}`));
    expect(labels('上移')).toEqual(n.map((i) => `上移关键结果 ${i}`));
    expect(labels('下移')).toEqual(n.map((i) => `下移关键结果 ${i}`));
    expect(root().querySelectorAll('textarea')).toHaveLength(1 + 2 * m);
    const expected =
      m === 1
        ? ['上移关键结果 1', '下移关键结果 1', '删除关键结果 1']
        : ['上移关键结果 1', `下移关键结果 ${m}`];
    expect(disabledLabels().sort()).toEqual(expected.sort());
    for (const el of named(/关键结果 \d+$/)) {
      expect(el.tagName).toBe('BUTTON');
      expect(el.hasAttribute('disabled')).toBe(false);
      expect(el.tabIndex).toBe(0);
      if (el.getAttribute('aria-disabled') === 'true') {
        const tip = document.getElementById(el.getAttribute('aria-describedby')!);
        expect(tip?.textContent?.trim()).toBeTruthy();
      } else {
        expect(el.hasAttribute('aria-describedby')).toBe(false);
      }
    }
  };

  it.each([1, 2, 3, 5])('① ③ with %i key results: one of each per row, n = 1…m', (m) => {
    open(m);
    checkCountsAndDisabled(m);
  });

  it('③ the disabled hints use the final copy', () => {
    open(1);
    const tip = (id: string): string =>
      document.getElementById(q(id)!.getAttribute('aria-describedby')!)!.textContent!.trim();
    expect(tip('kr-delete-0')).toBe('至少要保留 1 个关键结果');
    expect(tip('kr-up-0')).toBe('已经是第一个关键结果');
    expect(tip('kr-down-0')).toBe('已经是最后一个关键结果');
  });

  it('④ numbers follow the new places right after a delete or a move', () => {
    open(4);
    click('kr-delete-1');
    checkCountsAndDisabled(3);
    click('kr-up-2');
    checkCountsAndDisabled(3);
    expect(ids()).toEqual(['k1', 'k4', 'k3']);
    click('kr-delete-0');
    click('kr-delete-0');
    checkCountsAndDisabled(1);
  });

  describe('③b a disabled button does nothing (click, Enter, Space)', () => {
    const snapshot = (): unknown => ({
      krs: editor().draftKeyResults(),
      undo: editor().canUndo(),
      redo: editor().canRedo(),
      live: q('kr-live')!.textContent,
      save: q('edit-save')!.getAttribute('aria-disabled') ?? q('edit-save')!.outerHTML,
    });
    const press = (el: HTMLElement, how: 'click' | 'Enter' | ' '): void => {
      el.focus();
      if (how === 'click') el.click();
      else {
        el.dispatchEvent(
          new KeyboardEvent('keydown', { key: how, bubbles: true, cancelable: true }),
        );
        el.dispatchEvent(new KeyboardEvent('keyup', { key: how, bubbles: true, cancelable: true }));
      }
      render();
      settle();
    };

    it.each(['click', 'Enter', ' '] as const)(
      'with %p: list, undo stack, status and save unchanged',
      (how) => {
        open(2);
        editor().updateKeyResult('k1', { statement: '改过' });
        render();
        for (const id of ['kr-up-0', 'kr-down-1']) {
          const before = JSON.stringify(snapshot());
          press(q(id)!, how);
          expect(JSON.stringify(snapshot())).toBe(before);
          expect(document.activeElement).toBe(q(id));
        }
        click('kr-delete-1');
        settle();
        const before = JSON.stringify(snapshot());
        for (const id of ['kr-up-0', 'kr-down-0', 'kr-delete-0']) {
          press(q(id)!, how);
          expect(JSON.stringify(snapshot())).toBe(before);
          expect(document.activeElement).toBe(q(id));
        }
      },
    );
  });

  describe('announcements (role=status)', () => {
    it('「已删除关键结果 {n}，保存后生效」 with the place before the delete', () => {
      open(3);
      expect(q('kr-live')!.getAttribute('role')).toBe('status');
      click('kr-delete-1');
      settle();
      expect(q('kr-live')!.textContent!.trim()).toBe('已删除关键结果 2，保存后生效');
    });

    it('「已上移/已下移，现在是关键结果 {m}」 with the place after the move', () => {
      open(3);
      click('kr-up-2');
      settle();
      expect(q('kr-live')!.textContent!.trim()).toBe('已上移，现在是关键结果 2');
      click('kr-down-0');
      settle();
      expect(q('kr-live')!.textContent!.trim()).toBe('已下移，现在是关键结果 2');
    });
  });

  describe('⑧ focus', () => {
    it('delete in the middle → the delete of the row now in this place', () => {
      open(3);
      click('kr-delete-1');
      settle();
      expect(document.activeElement).toBe(q('kr-delete-1'));
      expect(ids()).toEqual(['k1', 'k3']);
    });

    it('delete the last → the delete of the new last; down to one → its disabled delete', () => {
      open(3);
      click('kr-delete-2');
      settle();
      expect(document.activeElement).toBe(q('kr-delete-1'));
      click('kr-delete-1');
      settle();
      expect(document.activeElement).toBe(q('kr-delete-0'));
      expect(q('kr-delete-0')!.getAttribute('aria-disabled')).toBe('true');
    });

    it('move follows the key result and stays on the same (then disabled) button', () => {
      open(3);
      click('kr-up-2');
      settle();
      expect(document.activeElement).toBe(q('kr-up-1'));
      click('kr-up-1');
      settle();
      expect(document.activeElement).toBe(q('kr-up-0'));
      expect(q('kr-up-0')!.getAttribute('aria-disabled')).toBe('true');
      click('kr-down-0');
      settle();
      expect(document.activeElement).toBe(q('kr-down-1'));
      click('kr-down-1');
      settle();
      expect(document.activeElement).toBe(q('kr-down-2'));
      expect(q('kr-down-2')!.getAttribute('aria-disabled')).toBe('true');
    });
  });

  it('⑥ undo / redo through the form: N steps back to the snapshot and forward again, focus stays', () => {
    open(4);
    click('kr-delete-3'); // delete the last one
    click('kr-up-2');
    click('kr-up-1'); // k3 to the first place
    click('kr-delete-1');
    settle();
    const final = ids();
    expect(final).toEqual(['k3', 'k2']);
    const undo = q('edit-undo')!;
    for (let i = 0; i < 4; i++) {
      undo.focus();
      click('edit-undo');
      settle();
      if (i < 3) expect(document.activeElement).toBe(undo);
    }
    expect(ids()).toEqual(['k1', 'k2', 'k3', 'k4']);
    expect(editor().canUndo()).toBe(false);
    expect(editor().isDirty()).toBe(false);
    expect(q('edit-save')!.hasAttribute('disabled')).toBe(true);
    const redo = q('edit-redo')!;
    for (let i = 0; i < 4; i++) {
      redo.focus();
      click('edit-redo');
      settle();
      if (i < 3) expect(document.activeElement).toBe(redo);
    }
    expect(ids()).toEqual(final);
    expect(editor().canRedo()).toBe(false);
  });

  it('⑥ one delete is one step: a single undo brings it back', () => {
    open(3);
    click('kr-delete-0');
    click('edit-undo');
    expect(ids()).toEqual(['k1', 'k2', 'k3']);
    expect(editor().isDirty()).toBe(false);
  });

  it('T13 undo / redo at the end of the history are aria-disabled: focus stays after the last undo and after the last redo, and activating them does nothing', () => {
    open(3);
    click('kr-delete-0');
    click('kr-up-1');
    settle();
    const undo = q('edit-undo')!;
    const redo = q('edit-redo')!;
    const isAria = (el: HTMLElement): boolean => el.getAttribute('aria-disabled') === 'true';
    expect(isAria(redo)).toBe(true);
    // all the way back
    undo.focus();
    click('edit-undo');
    expect(isAria(undo)).toBe(false);
    click('edit-undo');
    settle();
    expect(editor().canUndo()).toBe(false);
    expect(isAria(undo)).toBe(true);
    expect(undo.hasAttribute('disabled')).toBe(false);
    expect(document.activeElement).toBe(undo); // focus stays after the LAST undo
    // activating it now does nothing: click, Enter, Space
    const before = JSON.stringify([ids(), editor().canRedo(), q('kr-live')!.textContent]);
    click('edit-undo');
    for (const key of ['Enter', ' ']) {
      undo.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      undo.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true, cancelable: true }));
    }
    render();
    settle();
    expect(JSON.stringify([ids(), editor().canRedo(), q('kr-live')!.textContent])).toBe(before);
    expect(document.activeElement).toBe(undo);
    // all the way forward
    redo.focus();
    click('edit-redo');
    expect(isAria(redo)).toBe(false);
    click('edit-redo');
    settle();
    expect(editor().canRedo()).toBe(false);
    expect(isAria(redo)).toBe(true);
    expect(redo.hasAttribute('disabled')).toBe(false);
    expect(document.activeElement).toBe(redo); // focus stays after the LAST redo
    click('edit-redo');
    settle();
    expect(document.activeElement).toBe(redo);
  });

  it('T13: objective → [上移 1 → 下移 1 → 删除 1] → KR 1 → metric 1 → … → 撤销 → 重做 → 取消 → 保存', () => {
    open(2);
    const order = Array.from(
      root().querySelectorAll<HTMLElement>('textarea, button, [tabindex="0"]'),
    )
      .filter((el) => el.tabIndex >= 0)
      .map(
        (el) =>
          el.getAttribute('data-testid') ??
          el.closest('[data-testid]')?.getAttribute('data-testid'),
      );
    expect(order).toEqual([
      'edit-objective',
      'kr-up-0',
      'kr-down-0',
      'kr-delete-0',
      'edit-kr-0',
      'edit-metric-0',
      'kr-up-1',
      'kr-down-1',
      'kr-delete-1',
      'edit-kr-1',
      'edit-metric-1',
      'edit-undo',
      'edit-redo',
      'edit-cancel',
      'edit-save',
    ]);
  });

  it('the key results container (restore focus target): role=group, name 「关键结果」, tabindex -1, wraps every key result', () => {
    open(2);
    const krs = q('edit-krs')!;
    expect(krs.getAttribute('role')).toBe('group');
    expect(krs.getAttribute('aria-label')).toBe('关键结果');
    expect(krs.getAttribute('tabindex')).toBe('-1');
    expect(krs.querySelectorAll('[data-testid="edit-kr"]')).toHaveLength(2);
    expect(root().querySelectorAll('h3')).toHaveLength(0);
    krs.focus();
    expect(document.activeElement).toBe(krs);
  });
});
