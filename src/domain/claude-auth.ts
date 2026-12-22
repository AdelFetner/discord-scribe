/** How the `claude` CLI authenticates. `cli` means whatever session is already logged in on this machine. */
export type ClaudeAuth =
  | { mode: 'api-key'; secret: string }
  | { mode: 'subscription'; secret: string }
  | { mode: 'cli' };

type Env = Record<string, string | undefined>;

const MODES = ['api-key', 'subscription', 'cli'] as const;
const SECRET_VARIABLE = { 'api-key': 'ANTHROPIC_API_KEY', subscription: 'CLAUDE_CODE_OAUTH_TOKEN' } as const;
const STRIPPED = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'DISCORD_TOKEN'];

/** Picks the credential from CLAUDE_AUTH, or from what is set: API key first, then the subscription token. */
export function resolveClaudeAuth(env: Env): { auth: ClaudeAuth; problem?: string } {
  const requested = env.CLAUDE_AUTH?.trim().toLowerCase() || undefined;
  const fallback: ClaudeAuth = { mode: 'cli' };
  if (requested && !(MODES as readonly string[]).includes(requested)) {
    return { auth: fallback, problem: `CLAUDE_AUTH must be one of ${MODES.join(', ')}` };
  }
  const mode =
    (requested as ClaudeAuth['mode'] | undefined) ??
    (env.ANTHROPIC_API_KEY?.trim() ? 'api-key' : env.CLAUDE_CODE_OAUTH_TOKEN?.trim() ? 'subscription' : 'cli');
  if (mode === 'cli') return { auth: fallback };
  const variable = SECRET_VARIABLE[mode];
  const secret = env[variable]?.trim();
  if (!secret) return { auth: fallback, problem: `CLAUDE_AUTH=${mode} needs ${variable}` };
  return { auth: { mode, secret } };
}

/**
 * Environment for the `claude` child: exactly one credential. Claude Code prefers ANTHROPIC_API_KEY over the
 * OAuth token, so leaving both in place would silently bill the API key in subscription mode.
 */
export function buildClaudeEnv(base: Env, auth: ClaudeAuth): Env {
  const env: Env = { ...base };
  for (const name of STRIPPED) delete env[name];
  // `claude -p` expands "@path" in its input into the file's contents, even with no tools. What it reads here comes
  // from whoever speaks, adds a note or asks, so that expansion must stay off.
  env.CLAUDE_CODE_DISABLE_ATTACHMENTS = '1';
  if (auth.mode !== 'cli') env[SECRET_VARIABLE[auth.mode]] = auth.secret;
  return env;
}
