import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { ArchivedMeeting, MeetingArchive, MeetingMeta } from '../app/ports.js';

const readText = (path: string) => readFile(path, 'utf8').catch(() => undefined);

async function readMeta(dir: string): Promise<MeetingMeta | undefined> {
  const raw = await readText(join(dir, 'meta.json'));
  if (raw === undefined) return undefined;
  try {
    const meta = JSON.parse(raw) as Partial<MeetingMeta>;
    const { guildId, voiceChannelId, channelName, startedAt } = meta;
    if (!guildId || !voiceChannelId || !channelName || !startedAt) return undefined;
    return { guildId, voiceChannelId, channelName, startedAt };
  } catch {
    return undefined;
  }
}

/** Reads back the meetings written under the recordings folder. */
export class FilesystemMeetingArchive implements MeetingArchive {
  constructor(private readonly root: string) {}

  async findLatest(guildId: string, canRead: (voiceChannelId: string) => boolean): Promise<ArchivedMeeting | undefined> {
    const entries = await readdir(this.root, { withFileTypes: true }).catch(() => []);
    const found = await Promise.all(
      entries.filter((e) => e.isDirectory()).map(async (e) => ({ dir: join(this.root, e.name), meta: await readMeta(join(this.root, e.name)) }))
    );
    const mine = found
      .filter((m): m is { dir: string; meta: MeetingMeta } => m.meta?.guildId === guildId && canRead(m.meta.voiceChannelId))
      .sort((a, b) => Date.parse(b.meta.startedAt) - Date.parse(a.meta.startedAt));
    for (const { dir, meta } of mine) {
      const transcript = await readText(join(dir, 'transcript.md'));
      // A recording where nobody spoke only has a header: it must not hide the last real meeting.
      if (transcript === undefined || !/^\[\d/m.test(transcript)) continue;
      return { channelName: meta.channelName, startedAt: new Date(meta.startedAt), transcript, summary: await readText(join(dir, 'summary.md')) };
    }
    return undefined;
  }
}
