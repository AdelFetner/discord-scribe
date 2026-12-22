import { describe, expect, it } from 'vitest';
import { buildWhisperPrompt, parseVocabulary } from '../src/domain/vocabulary.js';

describe('parseVocabulary', () => {
  it('reads terms separated by commas or lines, skipping comments and repeats', () => {
    expect(parseVocabulary('# equipo\nAdel, SLOP\r\n\n  Quint  # lenguaje\nadel')).toEqual(['Adel', 'SLOP', 'Quint']);
  });
  it('returns nothing for empty input', () => {
    expect(parseVocabulary('  \n# solo comentario\n')).toEqual([]);
  });
});

describe('buildWhisperPrompt', () => {
  it('returns the base prompt when there is nothing to add', () => {
    expect(buildWhisperPrompt('Che, ¿cómo andás?', [], [])).toBe('Che, ¿cómo andás?');
  });
  it('appends speaker names and team terms without repeating them', () => {
    expect(buildWhisperPrompt('Che.', ['SLOP', 'adel'], ['Adel', 'Ana'])).toBe('Che. Adel, Ana, SLOP.');
  });
  it('drops whole terms that do not fit in the length budget', () => {
    const prompt = buildWhisperPrompt('Che.', ['uno', 'dos', 'x'.repeat(50)], [], 20);
    expect(prompt).toBe('Che. uno, dos.');
    expect(prompt.length).toBeLessThanOrEqual(20);
  });
  it('stays empty when the base prompt is disabled', () => {
    expect(buildWhisperPrompt('', ['SLOP'], ['Ana'])).toBe('');
  });
});
