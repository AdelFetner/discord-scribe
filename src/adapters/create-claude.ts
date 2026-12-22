import type { Assistant, Summarizer } from '../app/ports.js';
import type { Config } from '../domain/config.js';
import { AnthropicApiAssistant } from './anthropic-api-assistant.js';
import { ClaudeCliSummarizer } from './claude-cli-summarizer.js';

/** API key mode talks to the API; the subscription token and the local login go through the `claude` CLI. */
export function createClaude(config: Config, vocabulary: string[], cwd: string): Summarizer & Assistant {
  const { claudeAuth: auth, claudeModel: model, botName } = config;
  if (auth.mode === 'api-key') return new AnthropicApiAssistant({ apiKey: auth.secret, model, vocabulary, botName });
  return new ClaudeCliSummarizer({ bin: config.claudeBin, cwd, auth, model, vocabulary, botName });
}
