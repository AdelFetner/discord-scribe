// `npm run doctor`: checks everything the bot needs before the first meeting, without joining any call.
import 'dotenv/config';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildClaudeArgs } from './adapters/claude-cli-summarizer.js';
import { runProcess } from './adapters/run-process.js';
import { buildClaudeEnv } from './domain/claude-auth.js';
import { ConfigError, loadConfig } from './domain/config.js';
import { inviteUrl } from './domain/invite.js';

let failures = 0;
function report(ok: boolean, label: string, detail = ''): void {
  if (!ok) failures++;
  console.log(`${ok ? 'OK   ' : 'FALTA'} ${label}${detail ? `: ${detail}` : ''}`);
}

async function discordApi(path: string, token: string): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`https://discord.com/api/v10${path}`, { headers: { Authorization: `Bot ${token}` } });
  return { status: res.status, body: await res.json().catch(() => undefined) };
}

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig(process.env);
  } catch (e) {
    if (!(e instanceof ConfigError)) throw e;
    for (const problem of e.problems) report(false, 'Configuración (.env)', problem);
    return;
  }
  report(true, 'Configuración (.env)');

  try {
    const help = await runProcess(config.whisperBin, ['--help'], { timeoutMs: 30_000 });
    report(help.code === 0, 'whisper-cli', config.whisperBin);
  } catch (e) {
    report(false, 'whisper-cli', (e as Error).message);
  }
  report(existsSync(resolve(config.whisperModel)), 'Modelo de Whisper', config.whisperModel);
  report(existsSync(resolve(config.whisperVadModel)), 'Modelo de detección de voz', config.whisperVadModel);

  const cwd = resolve(config.recordingsDir);
  try {
    mkdirSync(cwd, { recursive: true });
    const probe = join(cwd, '.doctor');
    writeFileSync(probe, '');
    rmSync(probe);
    report(true, 'Carpeta de grabaciones', cwd);
  } catch (e) {
    report(false, 'Carpeta de grabaciones', (e as Error).message);
  }

  if (config.summaryEnabled) {
    try {
      const run = await runProcess(config.claudeBin, buildClaudeArgs({ prompt: 'Respondé solo: listo', model: config.claudeModel, maxBudgetUsd: config.claudeAuth.mode === 'api-key' ? config.claudeMaxBudgetUsd : undefined }), {
        cwd,
        timeoutMs: 120_000,
        env: buildClaudeEnv(process.env, config.claudeAuth)
      });
      report(run.code === 0, `Claude (modo ${config.claudeAuth.mode})`, (run.stdout || run.stderr).trim().slice(-200));
    } catch (e) {
      report(false, `Claude (modo ${config.claudeAuth.mode})`, (e as Error).message);
    }
  }

  const me = await discordApi('/users/@me', config.discordToken);
  report(me.status === 200, 'Token de Discord', me.status === 200 ? (me.body as { username: string }).username : `HTTP ${me.status}`);
  if (me.status === 200) {
    const guilds = await discordApi('/users/@me/guilds', config.discordToken);
    const joined = new Set((guilds.body as Array<{ id: string }>).map((g) => g.id));
    for (const id of config.allowedGuildIds) report(joined.has(id), `Bot agregado al servidor ${id}`, joined.has(id) ? '' : 'usá el link de abajo');
  }
  console.log(`\nLink para agregar el bot a un servidor:\n${inviteUrl(config.discordAppId)}`);
}

await main();
// Not process.exit(): on Windows it can crash Node while the HTTP connections are still closing.
process.exitCode = failures === 0 ? 0 : 1;
