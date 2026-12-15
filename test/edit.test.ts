import { describe, expect, it } from 'vitest';
import { EditGate, isEditCommand, MENU_WINDOW_MS, spellingOf } from '../electron/edit.js';

describe('the edit commands of the menu of the page', () => {
  it('takes one command within ten seconds after the menu of the window, at its point', () => {
    let now = 1000;
    const gate = new EditGate(() => now);
    expect(gate.take()).toBeNull();
    gate.menu(40, 70);
    now += MENU_WINDOW_MS - 1;
    expect(gate.take()).toEqual({ x: 40, y: 70 });
    expect(gate.take()).toBeNull();
  });

  it('refuses a command that comes too late', () => {
    let now = 0;
    const gate = new EditGate(() => now);
    gate.menu(1, 2);
    now += MENU_WINDOW_MS + 1;
    expect(gate.take()).toBeNull();
  });

  it('knows only the four commands', () => {
    expect(['copy', 'cut', 'paste', 'selectAll'].every(isEditCommand)).toBe(true);
    expect(isEditCommand('print')).toBe(false);
    expect(isEditCommand('undo')).toBe(false);
    expect(isEditCommand(5)).toBe(false);
  });

  it('passes a misspelled word of an editable with up to eight suggestions', () => {
    const suggestions = Array.from({ length: 12 }, (_, i) => 'w' + String(i));
    expect(spellingOf({ isEditable: true, misspelledWord: 'helo', dictionarySuggestions: suggestions })).toEqual({ word: 'helo', suggestions: suggestions.slice(0, 8) });
    expect(spellingOf({ isEditable: false, misspelledWord: 'helo', dictionarySuggestions: [] })).toBeNull();
    expect(spellingOf({ isEditable: true, misspelledWord: '', dictionarySuggestions: [] })).toBeNull();
    expect(spellingOf({ isEditable: true, misspelledWord: 'x'.repeat(101), dictionarySuggestions: [] })).toBeNull();
    expect(spellingOf({ isEditable: true, misspelledWord: 'ok', dictionarySuggestions: ['a'.repeat(200), 'b'] })).toEqual({ word: 'ok', suggestions: ['b'] });
  });
});
