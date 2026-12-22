import { describe, expect, it } from 'vitest';
import { AnthropicApiAssistant, resolveModel, type MessageSender } from '../src/adapters/anthropic-api-assistant.js';
import type { ArchivedMeeting } from '../src/app/ports.js';

const meeting: ArchivedMeeting = { channelName: 'general', startedAt: new Date(2026, 9, 4, 10, 0), transcript: '[00:00] **Ana**: hola', summary: 'res' };

function sender(reply: { stop_reason?: string; content?: Array<{ type: string; text?: string }> } = {}) {
  const sent: any[] = [];
  const send: MessageSender = async (params) => {
    sent.push(params);
    return { stop_reason: 'end_turn', content: [{ type: 'thinking' }, { type: 'text', text: ' Listo. ' }], ...reply } as never;
  };
  return { send, sent };
}

const assistant = (send: MessageSender, model?: string) => new AnthropicApiAssistant({ apiKey: 'k', model, vocabulary: ['SLOP'], botName: 'bot', send });

describe('resolveModel', () => {
  it('turns the CLI aliases into API model ids and defaults to the latest Opus', () => {
    expect(resolveModel('sonnet')).toBe('claude-sonnet-5-6');
    expect(resolveModel('Haiku')).toBe('claude-haiku-5-5');
    expect(resolveModel('opus')).toBe('claude-opus-5-6');
    expect(resolveModel(undefined)).toBe('claude-opus-5-6');
    expect(resolveModel('claude-sonnet-5-5')).toBe('claude-sonnet-5-5');
  });
});

describe('AnthropicApiAssistant', () => {
  it('sends the instructions as system prompt and the transcript as the user turn', async () => {
    const s = sender();
    expect(await assistant(s.send, 'sonnet').summarize('[00:00] **Ana**: hola')).toBe('Listo.');
    expect(s.sent[0].model).toBe('claude-sonnet-5-6');
    expect(s.sent[0].system).toMatch(/## Tareas pendientes[\s\S]*/);
    expect(s.sent[0].system).toContain('SLOP');
    expect(s.sent[0].messages).toEqual([{ role: 'user', content: '[00:00] **Ana**: hola' }]);
    expect(s.sent[0].max_tokens).toBe(16000);
  });

  it('puts the meeting and the question in the user turn', async () => {
    const s = sender();
    await assistant(s.send).answer('¿qué me toca?', meeting);
    expect(s.sent[0].messages[0].content).toMatch(/\*\*Ana\*\*: hola[\s\S]*res[\s\S]*Pregunta: ¿qué me toca\?/);
  });

  it('asks for a server-side fallback on the models that support it', async () => {
    const sonnet = sender();
    await assistant(sonnet.send, 'sonnet').summarize('x');
    expect(sonnet.sent[0]).toMatchObject({ betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
    const haiku = sender();
    await assistant(haiku.send, 'haiku').summarize('x');
    expect(haiku.sent[0]).not.toHaveProperty('fallbacks');
    expect(haiku.sent[0]).not.toHaveProperty('betas');
  });

  it('fails on a refusal, a truncated reply or an empty one instead of saving it', async () => {
    await expect(assistant(sender({ stop_reason: 'refusal' }).send).summarize('x')).rejects.toThrow(/refusal/);
    await expect(assistant(sender({ stop_reason: 'max_tokens' }).send).summarize('x')).rejects.toThrow(/max_tokens/);
    await expect(assistant(sender({ content: [] }).send).summarize('x')).rejects.toThrow(/empty/);
  });
});
