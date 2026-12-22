import Anthropic from '@anthropic-ai/sdk';
import type { ArchivedMeeting, Assistant, Summarizer } from '../app/ports.js';
import { buildAnswerPrompt, buildSummaryPrompt, meetingInput, SYSTEM_PROMPT } from './claude-prompts.js';

const DEFAULT_MODEL = 'claude-opus-5-6';
const ALIASES: Record<string, string> = {
  opus: DEFAULT_MODEL,
  sonnet: 'claude-sonnet-5-6',
  haiku: 'claude-haiku-5-5',
  fable: 'claude-fable-5-2'
};
/** Models that can re-run a declined request on another one inside the same call. */
const WITH_FALLBACK = /^claude-(fable-5-[12]|opus-5(-[56])?|sonnet-5-[56])$/;
const MAX_TOKENS = 16000;

/** CLAUDE_MODEL accepts the short names the CLI takes; the API needs full ids. */
export function resolveModel(model: string | undefined): string {
  const name = model?.trim();
  if (!name) return DEFAULT_MODEL;
  return ALIASES[name.toLowerCase()] ?? name;
}

export type MessageSender = (params: Anthropic.Beta.MessageCreateParamsNonStreaming) => Promise<Anthropic.Beta.BetaMessage>;

export interface ApiAssistantOptions {
  apiKey: string;
  model?: string | undefined;
  vocabulary: string[];
  botName: string;
  /** Test seam; defaults to a streamed request through the SDK. */
  send?: MessageSender;
}

/**
 * Calls the Messages API directly. Used in API key mode: the API credits included in subscriptions cover these calls,
 * while `claude -p` with the same key was answered "Credit balance is too low".
 */
export class AnthropicApiAssistant implements Summarizer, Assistant {
  private readonly send: MessageSender;

  constructor(private readonly opts: ApiAssistantOptions) {
    if (opts.send) this.send = opts.send;
    else {
      // authToken: null so a stray ANTHROPIC_AUTH_TOKEN in the environment is never sent along with the key.
      const client = new Anthropic({ apiKey: opts.apiKey, authToken: null });
      this.send = (params) => client.beta.messages.stream(params).finalMessage();
    }
  }

  summarize(transcriptMarkdown: string): Promise<string> {
    return this.run(buildSummaryPrompt(this.opts), transcriptMarkdown);
  }

  answer(question: string, meeting: ArchivedMeeting): Promise<string> {
    return this.run(buildAnswerPrompt(this.opts), meetingInput(question, meeting));
  }

  private async run(instructions: string, input: string): Promise<string> {
    const model = resolveModel(this.opts.model);
    const message = await this.send({
      model,
      max_tokens: MAX_TOKENS,
      system: `${SYSTEM_PROMPT}\n\n${instructions}`,
      messages: [{ role: 'user', content: input }],
      ...(WITH_FALLBACK.test(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {})
    });
    if (message.stop_reason !== 'end_turn') throw new Error(`Claude stopped without finishing: ${message.stop_reason}`);
    const out = message.content
      .flatMap((block) => (block.type === 'text' ? [block.text] : []))
      .join('')
      .trim();
    if (out === '') throw new Error('claude returned an empty answer');
    return out;
  }
}
