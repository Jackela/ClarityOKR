/**
 * #200: real operating-system input for the install smoke, where a GitHub-hosted runner allows
 * it. Nothing here goes through Electron: the clicks and key presses come from the OS, so they
 * take the same path as a person's.
 *
 * - macOS: System Events UI scripting (the hosted image grants osascript the Accessibility
 *   permission): the app's status item in the menu bar, a click on its Dock icon, the Dock
 *   menu's Quit, and a real ⌘Q key press.
 * - Windows: UI Automation finds the app's icon in the taskbar notification area (opening the
 *   hidden-icons flyout when it is there) and a real left mouse click is sent to it
 *   (win-tray.ps1).
 * - Linux: Xvfb has no tray host and no dock, so nothing here runs there.
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/** The app's process / Dock / status-item name (CFBundleName, tray tooltip). */
export const APP_NAME = 'ClarityOKR';

function run(command: string, args: string[], timeoutMs: number): string {
  const result = spawnSync(command, args, { encoding: 'utf8', timeout: timeoutMs });
  if (result.error) throw new Error(command + ' failed: ' + String(result.error));
  if (result.status !== 0) {
    throw new Error(
      command + ' exited ' + String(result.status) + ': ' + (result.stderr || result.stdout).trim(),
    );
  }
  return result.stdout.trim();
}

/** Runs AppleScript lines through osascript and returns its output. */
export function osascript(...lines: string[]): string {
  return run(
    'osascript',
    lines.flatMap((line) => ['-e', line]),
    60_000,
  );
}

const systemEvents = (body: string): string =>
  osascript('tell application "System Events"', body, 'end tell');

/** How many status items the app has in the macOS menu bar (the tray icon is one). */
export function macStatusItemCount(): number {
  return Number(
    systemEvents('tell process "' + APP_NAME + '" to count menu bar items of menu bar 2'),
  );
}

/** Clicks the app's icon in the Dock (macOS then sends the app activate / reopen). */
export function macClickDockIcon(): void {
  systemEvents('tell process "Dock" to click UI element "' + APP_NAME + '" of list 1');
}

/** Opens the Dock icon's menu and clicks its Quit item; returns the menu's item names. */
export function macDockMenuQuit(): string[] {
  systemEvents(
    'tell process "Dock" to perform action "AXShowMenu" of UI element "' + APP_NAME + '" of list 1',
  );
  const items = systemEvents(
    'tell process "Dock" to get name of every menu item of menu 1 of UI element "' +
      APP_NAME +
      '" of list 1',
  ).split(', ');
  const quit = items.find((name) => name === 'Quit' || name === '退出');
  if (!quit) throw new Error('no Quit in the Dock menu: ' + items.join(' | '));
  systemEvents(
    'tell process "Dock" to click menu item "' +
      quit +
      '" of menu 1 of UI element "' +
      APP_NAME +
      '" of list 1',
  );
  return items;
}

/** Brings the app to the front and presses ⌘Q on the keyboard. */
export function macPressCommandQ(): void {
  systemEvents('set frontmost of process "' + APP_NAME + '" to true');
  osascript('delay 1');
  const front = systemEvents('get name of first process whose frontmost is true');
  if (front !== APP_NAME) throw new Error('frontmost process is ' + front + ', not ' + APP_NAME);
  systemEvents('keystroke "q" using command down');
}

export interface WinTrayClick {
  /** Where the icon was: the taskbar's notification area or the hidden-icons flyout. */
  where: 'taskbar' | 'overflow';
  name: string;
  x: number;
  y: number;
}

/** Finds the app's notification-area icon and left-clicks it with the real mouse. */
export function winClickTrayIcon(): WinTrayClick {
  const out = run(
    'powershell',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      join(here, 'win-tray.ps1'),
      '-Name',
      APP_NAME,
    ],
    90_000,
  );
  const last = out.split(/\r?\n/).filter(Boolean).pop() ?? '';
  return JSON.parse(last) as WinTrayClick;
}
