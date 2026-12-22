import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FilesystemMeetingArchive } from '../src/adapters/filesystem-meeting-archive.js';

let root: string;
beforeEach(async () => (root = await mkdtemp(join(tmpdir(), 'archive-'))));
afterEach(() => rm(root, { recursive: true, force: true }));

async function meeting(dir: string, meta: object, transcript = '[00:00] **Ana**: texto', summary?: string) {
  await mkdir(join(root, dir));
  await writeFile(join(root, dir, 'meta.json'), JSON.stringify(meta));
  await writeFile(join(root, dir, 'transcript.md'), transcript);
  if (summary) await writeFile(join(root, dir, 'summary.md'), summary);
}

const meta = (guildId: string, voiceChannelId: string, startedAt: string, channelName = 'general') => ({ guildId, voiceChannelId, startedAt, channelName });

describe('FilesystemMeetingArchive.findLatest', () => {
  it('returns the newest meeting of the guild that the caller may read', async () => {
    await meeting('a', meta('g1', 'open', '2026-01-01T10:00:00.000Z'), '[00:00] **Ana**: vieja');
    await meeting('b', meta('g1', 'open', '2026-02-01T10:00:00.000Z'), '[00:00] **Ana**: nueva', 'resumen nuevo');
    await meeting('c', meta('g1', 'private', '2026-03-01T10:00:00.000Z'), 'secreta');
    await meeting('d', meta('g2', 'open', '2026-04-01T10:00:00.000Z'), 'de otro server');

    const found = await new FilesystemMeetingArchive(root).findLatest('g1', (channel) => channel !== 'private');

    expect(found).toEqual({ channelName: 'general', startedAt: new Date('2026-02-01T10:00:00.000Z'), transcript: '[00:00] **Ana**: nueva', summary: 'resumen nuevo' });
  });
  it('skips a newer recording where nobody spoke', async () => {
    await meeting('a', meta('g1', 'open', '2026-01-01T10:00:00.000Z'), '# Transcripción\n\n_hoy_\n\n[00:01] **Ana**: hola\n');
    await meeting('b', meta('g1', 'open', '2026-02-01T10:00:00.000Z'), '# Transcripción\n\n_hoy_\n\n');
    const found = await new FilesystemMeetingArchive(root).findLatest('g1', () => true);
    expect(found?.startedAt).toEqual(new Date('2026-01-01T10:00:00.000Z'));
  });

  it('ignores folders without readable metadata', async () => {
    await mkdir(join(root, '.work'));
    await mkdir(join(root, 'sin-meta'));
    await mkdir(join(root, 'rota'));
    await writeFile(join(root, 'rota', 'meta.json'), '{no');
    expect(await new FilesystemMeetingArchive(root).findLatest('g1', () => true)).toBeUndefined();
  });
  it('returns undefined when the folder does not exist yet', async () => {
    expect(await new FilesystemMeetingArchive(join(root, 'nada')).findLatest('g1', () => true)).toBeUndefined();
  });
});
