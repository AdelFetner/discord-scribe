import { describe, expect, it } from 'vitest';
import { buildClaudeEnv, resolveClaudeAuth } from '../src/domain/claude-auth.js';

const KEY = { ANTHROPIC_API_KEY: 'sk-ant-key' };
const TOKEN = { CLAUDE_CODE_OAUTH_TOKEN: 'sk-ant-oat-token' };

describe('resolveClaudeAuth', () => {
  it('prefers the API key when both credentials are present and no mode is set', () => {
    expect(resolveClaudeAuth({ ...KEY, ...TOKEN }).auth).toEqual({ mode: 'api-key', secret: 'sk-ant-key' });
  });
  it('falls back to the subscription token, then to the CLI login', () => {
    expect(resolveClaudeAuth(TOKEN).auth).toEqual({ mode: 'subscription', secret: 'sk-ant-oat-token' });
    expect(resolveClaudeAuth({}).auth).toEqual({ mode: 'cli' });
  });
  it('honours an explicit mode over what else is in the environment', () => {
    expect(resolveClaudeAuth({ CLAUDE_AUTH: ' Subscription ', ...KEY, ...TOKEN }).auth).toEqual({ mode: 'subscription', secret: 'sk-ant-oat-token' });
    expect(resolveClaudeAuth({ CLAUDE_AUTH: 'cli', ...KEY }).auth).toEqual({ mode: 'cli' });
  });
  it('reports an explicit mode whose credential is missing', () => {
    expect(resolveClaudeAuth({ CLAUDE_AUTH: 'api-key' }).problem).toMatch(/ANTHROPIC_API_KEY/);
    expect(resolveClaudeAuth({ CLAUDE_AUTH: 'subscription' }).problem).toMatch(/CLAUDE_CODE_OAUTH_TOKEN/);
  });
  it('rejects an unknown mode', () => {
    expect(resolveClaudeAuth({ CLAUDE_AUTH: 'max' }).problem).toMatch(/api-key, subscription, cli/);
  });
});

describe('buildClaudeEnv', () => {
  it('always turns off @file expansion, which would read files named in a question or a note', () => {
    for (const auth of [{ mode: 'cli' }, { mode: 'api-key', secret: 'k' }, { mode: 'subscription', secret: 't' }] as const) {
      expect(buildClaudeEnv({ CLAUDE_CODE_DISABLE_ATTACHMENTS: '0' }, auth).CLAUDE_CODE_DISABLE_ATTACHMENTS).toBe('1');
    }
  });

  const dirty = { PATH: '/bin', ...KEY, ...TOKEN, ANTHROPIC_AUTH_TOKEN: 'bearer', DISCORD_TOKEN: 'discord' };

  it('passes only the API key in api-key mode', () => {
    expect(buildClaudeEnv(dirty, { mode: 'api-key', secret: 'sk-ant-key' })).toEqual({ PATH: '/bin', CLAUDE_CODE_DISABLE_ATTACHMENTS: '1', ANTHROPIC_API_KEY: 'sk-ant-key' });
  });
  it('passes only the OAuth token in subscription mode, so a stray API key cannot take over', () => {
    expect(buildClaudeEnv(dirty, { mode: 'subscription', secret: 'sk-ant-oat-token' })).toEqual({ PATH: '/bin', CLAUDE_CODE_DISABLE_ATTACHMENTS: '1', CLAUDE_CODE_OAUTH_TOKEN: 'sk-ant-oat-token' });
  });
  it('passes no credential variable in cli mode', () => {
    expect(buildClaudeEnv(dirty, { mode: 'cli' })).toEqual({ PATH: '/bin', CLAUDE_CODE_DISABLE_ATTACHMENTS: '1' });
  });
});
