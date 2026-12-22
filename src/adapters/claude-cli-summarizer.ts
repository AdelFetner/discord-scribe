import type { ArchivedMeeting, Assistant, Summarizer } from '../app/ports.js';
import { buildClaudeEnv, type ClaudeAuth } from '../domain/claude-auth.js';
import { buildAnswerPrompt, buildSummaryPrompt, meetingInput, SYSTEM_PROMPT } from './claude-prompts.js';
import { runProcess } from './run-process.js';

/** Second layer against "@path" expansion (see buildClaudeEnv): a zero-width space after every @. */
export const defuseMentions = (text: string) => text.replaceAll('@', '@\u200b');

export function buildClaudeArgs(opts: { prompt: string; model?: string | undefined }): string[] {
  const model = opts.model?.trim();
  return [
    '-p',
    '--no-session-persistence',
    // No tools, MCP servers or user settings: whatever gets said in a meeting can only turn into text.
    '--tools', '',
    '--strict-mcp-config',
    '--setting-sources', '',
    '--disable-slash-commands',
    '--system-prompt', SYSTEM_PROMPT,
    ...(model ? ['--model', model] : []),
    opts.prompt
  ];
}

export interface ClaudeCliOptions {
  bin: string;
  cwd: string;
  auth: ClaudeAuth;
  model?: string | undefined;
  vocabulary: string[];
  botName: string;
  timeoutMs?: number;
}

export class ClaudeCliSummarizer implements Summarizer, Assistant {
  constructor(private readonly opts: ClaudeCliOptions) {}

  summarize(transcriptMarkdown: string): Promise<string> {
    return this.run(buildSummaryPrompt(this.opts), transcriptMarkdown);
  }

  answer(question: string, meeting: ArchivedMeeting): Promise<string> {
    return this.run(buildAnswerPrompt(this.opts), meetingInput(question, meeting));
  }

  private async run(prompt: string, stdin: string): Promise<string> {
    const { bin, cwd, auth, model, timeoutMs = 10 * 60 * 1000 } = this.opts;
    const args = buildClaudeArgs({ prompt, model });
    const run = await runProcess(bin, args, { stdin: defuseMentions(stdin), cwd, timeoutMs, env: buildClaudeEnv(process.env, auth) });
    if (run.code !== 0) throw new Error(`claude exited with code ${run.code}: ${(run.stderr || run.stdout).trim().slice(-500)}`);
    const out = run.stdout.trim();
    if (out === '') throw new Error('claude returned an empty answer');
    return out;
  }
}
