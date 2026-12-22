/** Team words (names, products, jargon) that Whisper and the summary model should spell correctly. */
export function parseVocabulary(text: string): string[] {
  const terms = text
    .split(/\r?\n/)
    .flatMap((line) => line.replace(/#.*$/, '').split(','))
    .map((term) => term.trim())
    .filter(Boolean);
  return dedupe(terms);
}

function dedupe(terms: string[]): string[] {
  const seen = new Set<string>();
  return terms.filter((term) => {
    const key = term.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Whisper only reads about 224 tokens of initial prompt, so the glossary has to stay short. */
export const WHISPER_PROMPT_MAX_LENGTH = 700;

/** Appends the speakers' names and the team vocabulary to the base prompt, as far as they fit. */
export function buildWhisperPrompt(base: string, vocabulary: string[], speakers: string[], maxLength = WHISPER_PROMPT_MAX_LENGTH): string {
  if (!base) return '';
  const included: string[] = [];
  for (const term of dedupe([...speakers, ...vocabulary])) {
    if (`${base} ${[...included, term].join(', ')}.`.length > maxLength) continue;
    included.push(term);
  }
  return included.length === 0 ? base : `${base} ${included.join(', ')}.`;
}
