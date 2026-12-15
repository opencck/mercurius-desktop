// The edit commands the menu of the page asks of the main process: copy, cut, paste, select all, a word of the
// spelling and a picture under the pointer. The page draws the menu; the main process does what only it can (the
// clipboard of the system, the spelling of Chromium, the bytes of a picture), and only right after its own
// `context-menu` event of the window and once per event: the page has no way to read the clipboard, and a command
// without a gesture of the person — paste into a field the page then reads — would be one.
// spec: brief/client-app.md#вид-чат (main repository) — меню правой кнопки
// ref: references/hermes-agent/apps/desktop/electron/main.ts@e96221fa:L6694-L6710, L16140-L16161 (installContextMenuBridge, hermes:context-menu:edit, copy-image) — точка жеста и правописание из события главного процесса, команды правки через webContents; отступление: команда принимается только 10 с после события и один раз

export type EditCommand = 'copy' | 'cut' | 'paste' | 'selectAll';

const COMMANDS: readonly string[] = ['copy', 'cut', 'paste', 'selectAll'];
/** how long after the menu of the window a command of it is taken */
export const MENU_WINDOW_MS = 10_000;
const MAX_SUGGESTIONS = 8;
const MAX_WORD = 100;

export const isEditCommand = (v: unknown): v is EditCommand => typeof v === 'string' && COMMANDS.includes(v);

/** The last menu of the window: a command of the page is taken once, within the window of time. */
export class EditGate {
  private at: number | null = null;
  private point: { x: number; y: number } | null = null;

  constructor(private readonly now: () => number = Date.now) {}

  /** The `context-menu` event of the window: the person pressed the right button there. */
  menu(x: number, y: number): void {
    this.at = this.now();
    this.point = { x: Math.round(x), y: Math.round(y) };
  }

  /** The point of the menu if a command may run now; null — no menu, too late or already used. */
  take(): { x: number; y: number } | null {
    const at = this.at;
    const point = this.point;
    this.at = null;
    this.point = null;
    return at !== null && this.now() - at <= MENU_WINDOW_MS ? point : null;
  }
}

/** The misspelled word of a field under the pointer and its suggestions, as the page may show them; null — none. */
export function spellingOf(p: { isEditable?: boolean; misspelledWord?: string; dictionarySuggestions?: string[] }): { word: string; suggestions: string[] } | null {
  const word = p.misspelledWord ?? '';
  if (p.isEditable !== true || word === '' || word.length > MAX_WORD) {
    return null;
  }
  const suggestions = (p.dictionarySuggestions ?? []).filter(s => typeof s === 'string' && s !== '' && s.length <= MAX_WORD).slice(0, MAX_SUGGESTIONS);
  return { word, suggestions };
}
