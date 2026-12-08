# Shared renderer components

Reusable Angular standalone components for the renderer. The design tokens are the CSS custom properties in [`app/renderer/src/styles/tokens.css`](../../../styles/tokens.css), which is the only source for their values:

| Group      | Examples                                             |
| ---------- | ---------------------------------------------------- |
| Colour     | `--color-*`, `--status-*`, `--notice-*`, `--toast-*` |
| Spacing    | `--space-*`                                          |
| Typography | `--font-*`, `--line-*`, `--letter-*`                 |
| Shape      | `--radius-*`                                         |
| Elevation  | `--shadow-*`, `--glass-*`, `--gradient-*`            |
| Motion     | `--duration-*`, `--ease-*`, `--transition-*`         |
| Layering   | `--z-*`                                              |

- `:root` holds the light theme. `[data-theme='dark']` overrides it for dark mode. A `prefers-color-scheme` block applies the automatic theme.
- Use tokens rather than hard-coded values.

## Components

| File                                                    | Selector                        | What it is                                                           |
| ------------------------------------------------------- | ------------------------------- | -------------------------------------------------------------------- |
| `button.component.ts` (+ `.styles`, `.types`, `.utils`) | `clarityokr-button`             | Button with variants, sizes, loading state and ripple                |
| `dialog.component.ts`                                   | `clarityokr-dialog`             | Modal dialog: focus trap, Esc, page shortcuts ignored while open     |
| `meter-bar.component.ts`                                | `clarityokr-meter-bar`          | 0–100 progress bar (KR and overall progress)                         |
| `popup-select.component.ts`                             | `clarityokr-popup-select`       | Trigger button + popup list (status menu, period picker)             |
| `progress-indicator.component.ts`                       | `clarityokr-progress-indicator` | Step indicator of the clarification wizard                           |
| `skeleton.component.ts`                                 | `clarityokr-skeleton`           | Loading placeholder                                                  |
| `tab-bar.component.ts`                                  | `clarityokr-tab-bar`            | Segmented tabs (ARIA tabs pattern): 便签 / 复盘 / 历史               |
| `theme-toggle.component.ts`                             | `clarityokr-theme-toggle`       | Light / dark / automatic theme switch                                |
| `toast-host.component.ts` + `toast.service.ts`          | `clarityokr-toast-host`         | The toast at the bottom of the window, and the service that shows it |

Each component has a Jest test next to it (`*.test.ts`, run by `pnpm run test:component`).

This file replaces an older design-system page. That page described components that no longer exist (card, input, loading spinner, success celebration) and token values that had drifted from `tokens.css`.
