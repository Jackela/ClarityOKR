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

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/**
 * Retries a System Events step: the Dock and its menus appear a moment after the app starts or
 * the menu is asked for (System Events then answers -1719 "Invalid index").
 */
async function retry<T>(what: string, step: () => T, tries = 30, everyMs = 500): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return step();
    } catch (error) {
      last = error;
      await sleep(everyMs);
    }
  }
  let dock: string;
  try {
    dock = systemEvents('tell process "Dock" to get {role, name} of every UI element');
  } catch (error) {
    dock = String(error);
  }
  throw new Error(what + ': ' + String(last) + ' (Dock UI elements: ' + dock + ')');
}

/**
 * Whether the Dock exposes its icons to UI scripting. On the arm64 image it does; on the Intel
 * image (macos-26-intel) System Events sees no UI elements in the Dock at all (Install smoke run
 * 48210340654), so the real Dock steps can only run on arm64.
 */
export function macDockScriptable(): boolean {
  return Number(systemEvents('tell process "Dock" to count UI elements')) > 0;
}

const dockIcon = 'UI element "' + APP_NAME + '" of list 1';

/** Clicks the app's icon in the Dock (macOS then sends the app activate / reopen). */
export async function macClickDockIcon(): Promise<void> {
  await retry('click the Dock icon', () =>
    systemEvents('tell process "Dock" to click ' + dockIcon),
  );
}

/** Opens the Dock icon's menu and clicks its Quit item; returns the menu's item names. */
export async function macDockMenuQuit(): Promise<string[]> {
  await retry('open the Dock menu', () =>
    systemEvents('tell process "Dock" to perform action "AXShowMenu" of ' + dockIcon),
  );
  const items = await retry('read the Dock menu', () =>
    systemEvents('tell process "Dock" to get name of every menu item of menu 1 of ' + dockIcon),
  );
  const names = items.split(', ');
  const quit = names.find((name) => name === 'Quit' || name === '退出');
  if (!quit) throw new Error('no Quit in the Dock menu: ' + names.join(' | '));
  systemEvents('tell process "Dock" to click menu item "' + quit + '" of menu 1 of ' + dockIcon);
  return names;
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
