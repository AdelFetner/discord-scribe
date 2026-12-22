import { rmdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  Client,
  CommandInteraction,
  type AnyVoiceChannel,
  type Guild,
  type Member
} from '@projectdysnomia/dysnomia';
import type { ProcessRecordingInput } from '../../app/process-recording.js';
import type { Assistant, MeetingArchive } from '../../app/ports.js';
import { splitMessage } from '../../domain/discord-text.js';
import { formatDateTime } from '../../domain/naming.js';
import { guildsToLeave, isGuildAllowed } from '../../domain/access.js';
import { staleIndicatorFix } from '../../domain/nickname.js';
import { uniqueSpeakerNames } from '../../domain/speaker-names.js';
import type { Note } from '../../domain/transcript.js';
import type { FinishedTrack } from '../../app/session-recorder.js';
import { killRunningProcesses } from '../run-process.js';
import { ActiveRecording, type ActiveRecordingOptions } from './active-recording.js';
import { stopMessage, type StopReason } from './stop-reason.js';
import { ASK_COMMAND, ASK_OPTION, COMMANDS, NOTE_COMMAND, NOTE_OPTION, RECORD_COMMAND, STOP_COMMAND } from './commands.js';

/** Discord message flag EPHEMERAL (1 << 6): only the invoking user sees the reply. */
const EPHEMERAL_FLAG = 64;
const DEFAULT_SHUTDOWN_TIMEOUT_MS = 150 * 1000; // must stay below launchd's ExitTimeOut

/** What the bot needs from one recording; ActiveRecording is the production implementation. */
export interface RecordingHandle {
  readonly channel: ActiveRecordingOptions['channel'];
  readonly textChannelId: string;
  readonly startedAt: Date;
  readonly workDir: string;
  readonly guildId: string;
  start(): Promise<void>;
  stop(): Promise<FinishedTrack[]>;
  checkEmpty(): void;
  /** Notes added with /nota so far. */
  readonly notes: readonly Note[];
  /** Stores a note stamped with the time elapsed since the audio clock started. */
  addNote(author: string, text: string): void;
}

export type RecordingParams = ActiveRecordingOptions;

/** What `/preguntar` needs; absent when summaries are disabled. */
export interface MeetingQa {
  archive: MeetingArchive;
  assistant: Assistant;
}

export interface DiscordBotOptions {
  token: string;
  /** The only servers the bot serves; it leaves any other and never registers global commands. */
  allowedGuildIds: string[];
  recordingsDir: string;
  /** Builds the "process a finished recording" function once the client exists (the notifier needs it). */
  createProcessor: (client: Client) => (input: ProcessRecordingInput) => Promise<unknown>;
  log: (message: string, error?: unknown) => void;
  meetings?: MeetingQa | undefined;
  /** Test seams: an already-built client, a recording factory, the shutdown bound and the child killer. */
  client?: Client;
  createRecording?: (params: RecordingParams) => RecordingHandle;
  shutdownTimeoutMs?: number;
  killChildren?: () => number;
}

/**
 * Client options. `restMode` is required by every `getREST*` call (Dysnomia rejects them with
 * "REST mode is not enabled" otherwise): the nickname check/restore and name resolution use them.
 */
export function clientOptions(): ConstructorParameters<typeof Client>[1] {
  return {
    // Only the non-privileged `guilds` and `guildVoiceStates` intents are needed.
    gateway: { intents: ['guilds', 'guildVoiceStates'] },
    allowedMentions: { everyone: false, roles: false, users: false },
    messageLimit: 0,
    restMode: true
  };
}

function textOption(interaction: CommandInteraction, name: string): string {
  const option = interaction.data.options?.find((o) => o.name === name) as { value?: unknown } | undefined;
  return typeof option?.value === 'string' ? option.value.trim() : '';
}

function displayName(member: Member): string {
  return member.nick ?? member.globalName ?? member.username;
}

export class DiscordBot {
  readonly client: Client;
  private readonly recordings = new Map<string, RecordingHandle>();
  private readonly starting = new Set<string>();
  /** Auto-stop reasons that fired while the recording was still starting (not yet registered). */
  private readonly pendingStops = new Map<string, StopReason>();
  private readonly answering = new Set<string>();
  private abandoned = false;
  private shuttingDown = false;
  private readonly process: (input: ProcessRecordingInput) => Promise<unknown>;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly opts: DiscordBotOptions) {
    this.client = opts.client ?? new Client(`Bot ${opts.token}`, clientOptions());
    this.process = opts.createProcessor(this.client);
    this.wire();
  }

  async start(): Promise<void> {
    await this.client.connect();
  }

  /**
   * Graceful shutdown: finalizes active recordings, gives the processing queue a bounded time to
   * finish, then kills any whisper/claude child still running. Whatever is left stays in
   * `<recordings>/.work/` so it can be transcribed by hand.
   */
  async shutdown(): Promise<void> {
    const { log } = this.opts;
    this.shuttingDown = true; // from now on /grabar is refused: nobody would stop that recording
    await Promise.all([...this.recordings.keys()].map((guildId) => this.finishSafely(guildId, 'shutdown')));

    const timeoutMs = this.opts.shutdownTimeoutMs ?? DEFAULT_SHUTDOWN_TIMEOUT_MS;
    let timer: NodeJS.Timeout | undefined;
    const timedOut = await Promise.race([
      this.queue.then(() => false),
      new Promise<boolean>((r) => (timer = setTimeout(() => r(true), timeoutMs)))
    ]);
    clearTimeout(timer);
    if (timedOut) {
      this.abandoned = true;
      const killed = (this.opts.killChildren ?? killRunningProcesses)();
      log(`Shutdown: processing did not finish in ${Math.round(timeoutMs / 1000)}s, killed ${killed} child process(es). Unprocessed audio stays in ${join(this.opts.recordingsDir, '.work')}`);
    }
    this.client.disconnect({ reconnect: false });
  }

  private wire(): void {
    const { log } = this.opts;
    this.client.on('ready', () => void this.onReady());
    this.client.on('error', (err) => log('Discord client error', err));
    this.client.on('interactionCreate', (interaction) => {
      if (interaction instanceof CommandInteraction) void this.handleCommand(interaction);
    });
    this.client.on('guildCreate', (guild) => void this.onGuildJoin(guild.id));
    const voiceChanged = (_member: Member, channel: AnyVoiceChannel, old?: AnyVoiceChannel) => {
      for (const c of [channel, old]) if (c) this.recordings.get(c.guild.id)?.checkEmpty();
    };
    this.client.on('voiceChannelJoin', (m, c) => voiceChanged(m, c));
    this.client.on('voiceChannelLeave', (m, c) => voiceChanged(m, c));
    this.client.on('voiceChannelSwitch', (m, n, o) => voiceChanged(m, n, o));
  }

  private async onReady(): Promise<void> {
    const { log, allowedGuildIds } = this.opts;
    log(`Logged in as ${this.client.user.username}`);
    for (const id of guildsToLeave(allowedGuildIds, [...this.client.guilds.values()].map((g) => g.id))) await this.leaveIfNotAllowed(id);
    try {
      // Commands are registered per allowed guild only; clear any global ones left by an older run.
      await this.client.bulkEditCommands([]);
    } catch (e) {
      log('Failed to clear global slash commands', e);
    }
    // One at a time and independently: a server the bot has not been added to yet must not block the others.
    for (const guildId of allowedGuildIds) await this.registerCommands(guildId);
    await this.clearStaleIndicators();
  }

  private async onGuildJoin(guildId: string): Promise<void> {
    if (isGuildAllowed(this.opts.allowedGuildIds, guildId)) await this.registerCommands(guildId);
    else await this.leaveIfNotAllowed(guildId);
  }

  private async registerCommands(guildId: string): Promise<void> {
    try {
      await this.client.bulkEditGuildCommands(guildId, COMMANDS);
      this.opts.log(`Registered slash commands in guild ${guildId}`);
    } catch (e) {
      this.opts.log(`Failed to register slash commands in guild ${guildId} (is the bot added to it?)`, e);
    }
  }

  private async leaveIfNotAllowed(guildId: string): Promise<void> {
    if (isGuildAllowed(this.opts.allowedGuildIds, guildId)) return;
    this.opts.log(`Leaving guild ${guildId}: it is not in ALLOWED_GUILD_IDS`);
    try {
      await this.client.leaveGuild(guildId);
    } catch (e) {
      this.opts.log(`Could not leave guild ${guildId}`, e);
    }
  }

  /** If the bot crashed mid-recording its nickname may still carry the indicator. */
  private async clearStaleIndicators(): Promise<void> {
    for (const guild of this.client.guilds.values()) {
      if (!isGuildAllowed(this.opts.allowedGuildIds, guild.id)) continue;
      try {
        const me = await this.client.getRESTGuildMember(guild.id, this.client.user.id);
        const fix = staleIndicatorFix(me.nick);
        if (fix) await this.client.editGuildMember(guild.id, '@me', { nick: fix.nick }, 'Clearing stale recording indicator');
      } catch (e) {
        this.opts.log(`Could not check the nickname in guild ${guild.id}`, e);
      }
    }
  }

  /** Entry point for slash commands. Public so tests can drive it with fakes. */
  async handleCommand(interaction: CommandInteraction): Promise<void> {
    if (!isGuildAllowed(this.opts.allowedGuildIds, interaction.guild?.id)) {
      const where = interaction.guild ? `guild ${interaction.guild.id}` : 'a direct message';
      this.opts.log(`Ignored /${interaction.data.name} from ${where}`);
      await this.reply(interaction, 'Este bot no está autorizado en este servidor.', true).catch(() => {});
      return;
    }
    try {
      if (interaction.data.name === RECORD_COMMAND) await this.handleRecord(interaction);
      else if (interaction.data.name === STOP_COMMAND) await this.handleStop(interaction);
      else if (interaction.data.name === NOTE_COMMAND) await this.handleNote(interaction);
      else if (interaction.data.name === ASK_COMMAND) await this.handleAsk(interaction);
    } catch (e) {
      this.opts.log(`Command ${interaction.data.name} failed`, e);
      await this.reply(interaction, 'Algo falló. Probá de nuevo en un rato.').catch(() => {});
    }
  }

  private async reply(interaction: CommandInteraction, content: string, ephemeral = false): Promise<void> {
    if (interaction.acknowledged) await interaction.editOriginalMessage({ content });
    else await interaction.createMessage({ content, flags: ephemeral ? EPHEMERAL_FLAG : 0 });
  }

  private voiceChannelOf(guild: Guild, userId: string): AnyVoiceChannel | undefined {
    for (const channel of guild.channels.values()) {
      if ('voiceMembers' in channel && channel.voiceMembers.has(userId)) return channel as AnyVoiceChannel;
    }
    return undefined;
  }

  /** Handles `/grabar`. Public so tests can drive it with fakes. */
  async handleRecord(interaction: CommandInteraction): Promise<void> {
    const guildId = interaction.guild?.id;
    const guild = guildId ? this.client.guilds.get(guildId) : undefined;
    const userId = interaction.member?.id;
    if (!guild || !userId) return this.reply(interaction, 'Este comando solo funciona en un servidor.', true);
    if (this.shuttingDown) return this.reply(interaction, 'El bot se está apagando y no puede empezar grabaciones nuevas. Probá en unos minutos.', true);

    if (this.recordings.has(guild.id) || this.starting.has(guild.id)) {
      return this.reply(interaction, 'Ya hay una grabación en curso en este servidor. Usá `/parar` para terminarla.', true);
    }
    const channel = this.voiceChannelOf(guild, userId);
    if (!channel) return this.reply(interaction, 'Primero entrá a un canal de voz y después usá `/grabar`.', true);

    this.starting.add(guild.id);
    let rec: RecordingHandle;
    try {
      await interaction.defer();
      const params: RecordingParams = {
        client: this.client,
        channel,
        textChannelId: interaction.channel?.id ?? channel.id,
        workDir: resolve(this.opts.recordingsDir, '.work', `${guild.id}-${Date.now()}`),
        log: (m, e) => this.opts.log(`[${guild.name}] ${m}`, e),
        onAutoStop: (reason) => this.autoStop(guild.id, reason)
      };
      rec = this.opts.createRecording ? this.opts.createRecording(params) : new ActiveRecording(params);
      try {
        await rec.start();
      } catch (e) {
        this.opts.log('Could not start the recording', e);
        await rec.stop().catch(() => {});
        return this.reply(interaction, 'No pude entrar al canal de voz. Fijate que tenga permiso para conectarme y probá de nuevo.');
      }
      if (this.shuttingDown) {
        // Shutdown began while this recording was still starting: nobody would stop it, so cancel it now.
        await rec.stop().catch((e) => this.opts.log('Stopping a recording that started during shutdown failed', e));
        return this.reply(interaction, 'El bot se está apagando, así que la grabación se canceló. Probá en unos minutos.');
      }
      this.recordings.set(guild.id, rec);
    } finally {
      // Always release the guard and drop any stop reason that belonged to this attempt.
      this.starting.delete(guild.id);
      if (!this.recordings.has(guild.id)) this.pendingStops.delete(guild.id);
    }

    try {
      await interaction.editOriginalMessage({
        content:
          `🔴 **Grabando** ${channel.mention}.\n` +
          'Todo lo que se diga en este canal se está grabando para transcribirlo y resumirlo. ' +
          'El audio se procesa en un equipo propio. Si no querés que se grabe tu voz, salí del canal.\n' +
          'Para dejar un link o una nota usá `/nota`. Cuando terminen, usen `/parar`.'
      });
    } catch (e) {
      this.opts.log('Could not announce the recording', e);
    } finally {
      // An auto-stop (e.g. moved, disconnected) may have fired while the recording was still starting.
      // Always consume it, even if the announcement failed, so it is neither lost nor applied to a later recording.
      const pending = this.pendingStops.get(guild.id);
      this.pendingStops.delete(guild.id);
      if (pending) await this.finishSafely(guild.id, pending);
    }
  }

  /** Handles `/parar`. */
  async handleStop(interaction: CommandInteraction): Promise<void> {
    const guildId = interaction.guild?.id;
    const rec = guildId ? this.recordings.get(guildId) : undefined;
    if (!rec) return this.reply(interaction, 'No hay ninguna grabación en curso.', true);
    if (!rec.channel.voiceMembers.has(interaction.member?.id ?? '')) {
      return this.reply(interaction, 'Solo quien esté en el canal de voz que se está grabando puede detener la grabación.', true);
    }
    await interaction.defer();
    await this.finish(rec.guildId, 'user', interaction);
  }

  /** Handles `/nota`: same access rule as `/parar`. */
  async handleNote(interaction: CommandInteraction): Promise<void> {
    const guildId = interaction.guild?.id;
    const rec = guildId ? this.recordings.get(guildId) : undefined;
    if (!rec) return this.reply(interaction, 'No hay ninguna grabación en curso.', true);
    const member = interaction.member;
    if (!member || !rec.channel.voiceMembers.has(member.id)) {
      return this.reply(interaction, 'Solo quien esté en el canal de voz que se está grabando puede agregar notas.', true);
    }
    const text = textOption(interaction, NOTE_OPTION);
    if (text === '') return this.reply(interaction, 'La nota no puede estar vacía.', true);
    rec.addNote(displayName(member), text);
    await this.reply(interaction, '📎 Nota guardada.', true);
  }

  /** Handles `/preguntar`: only meetings from voice channels the member can see and join, answered privately. */
  async handleAsk(interaction: CommandInteraction): Promise<void> {
    const guildId = interaction.guild?.id;
    const guild = guildId ? this.client.guilds.get(guildId) : undefined;
    const member = interaction.member;
    if (!guild || !member) return this.reply(interaction, 'Este comando solo funciona en un servidor.', true);
    const { meetings } = this.opts;
    if (!meetings) return this.reply(interaction, 'Las preguntas están desactivadas porque el resumen con Claude está apagado.', true);
    const question = textOption(interaction, ASK_OPTION);
    if (question === '') return this.reply(interaction, 'La pregunta no puede estar vacía.', true);
    if (this.answering.has(guild.id)) return this.reply(interaction, 'Estoy respondiendo otra pregunta, probá en un ratito.', true);

    const canRead = (voiceChannelId: string): boolean => {
      const channel = guild.channels.get(voiceChannelId);
      if (!channel) return false;
      const permissions = channel.permissionsOf(member);
      return permissions.has('viewChannel') && permissions.has('voiceConnect');
    };

    this.answering.add(guild.id);
    try {
      await interaction.defer(EPHEMERAL_FLAG);
      const meeting = await meetings.archive.findLatest(guild.id, canRead);
      if (!meeting) return await this.reply(interaction, 'No encontré ninguna reunión grabada en canales a los que tengas acceso.');
      const answer = await meetings.assistant.answer(question, meeting);
      const header = `_Sobre la reunión en #${meeting.channelName} del ${formatDateTime(meeting.startedAt)}:_`;
      const [first, ...rest] = splitMessage(`${header}\n\n${answer}`);
      await interaction.editOriginalMessage({ content: first! });
      for (const content of rest) await interaction.createFollowup({ content, flags: EPHEMERAL_FLAG });
    } catch (e) {
      this.opts.log('Could not answer a question', e);
      await this.reply(interaction, 'No pude responder. El detalle quedó en el log del bot.', true);
    } finally {
      this.answering.delete(guild.id);
    }
  }

  /** Auto-stop entry point: applies the stop now, or remembers it if the recording is still starting. */
  private autoStop(guildId: string, reason: StopReason): void {
    if (this.recordings.has(guildId)) void this.finishSafely(guildId, reason);
    else if (this.starting.has(guildId) && !this.pendingStops.has(guildId)) this.pendingStops.set(guildId, reason);
  }

  /** Like finish(), but never rejects: used where nobody awaits the result (auto-stops, shutdown). */
  private async finishSafely(guildId: string, reason: StopReason): Promise<void> {
    const textChannelId = this.recordings.get(guildId)?.textChannelId;
    try {
      await this.finish(guildId, reason);
    } catch (e) {
      this.opts.log(`Stopping the recording (${reason}) failed`, e);
      if (textChannelId) {
        await this.client
          .createMessage(textChannelId, '⚠️ Falló al cortar la grabación. Si hay audio, queda guardado en disco.')
          .catch(() => {});
      }
    }
  }

  /** Stops a recording and queues its transcription + summary. */
  private async finish(guildId: string, reason: StopReason, interaction?: CommandInteraction): Promise<void> {
    const rec = this.recordings.get(guildId);
    if (!rec) return;
    this.recordings.delete(guildId); // also makes a second trigger (e.g. auto-stop racing /parar) a no-op
    const guild = rec.channel.guild;
    const tracks = await rec.stop();

    const text = `⏹️ ${stopMessage(reason)} Procesando la transcripción, puede tardar unos minutos.`;
    if (interaction) await interaction.editOriginalMessage({ content: text }).catch((e) => this.opts.log('Could not edit reply', e));
    else await this.client.createMessage(rec.textChannelId, text).catch((e) => this.opts.log('Could not announce stop', e));

    const names = uniqueSpeakerNames(await Promise.all(tracks.map(async (t) => ({ userId: t.userId, name: await this.resolveName(guild, t.userId) }))));
    const input: ProcessRecordingInput = {
      channelName: rec.channel.name,
      guildId: guild.id,
      voiceChannelId: rec.channel.id,
      textChannelId: rec.textChannelId,
      startedAt: rec.startedAt,
      tracks: tracks.map((t) => ({ speaker: names.get(t.userId) ?? `Usuario ${t.userId}`, wavPath: t.wavPath })),
      notes: [...rec.notes]
    };

    // One transcription at a time: whisper-large saturates the GPU.
    this.queue = this.queue.then(async () => {
      if (this.abandoned) {
        this.opts.log(`Skipping processing of ${rec.workDir}: shutting down. Audio kept there.`);
        return;
      }
      try {
        await this.process(input);
      } catch (e) {
        this.opts.log('Processing failed', e);
        await this.client
          .createMessage(rec.textChannelId, '⚠️ Falló el procesamiento de la grabación. El audio sigue en disco.')
          .catch(() => {});
      } finally {
        // Only succeeds when every track was transcribed and discarded; otherwise say where the audio is.
        await rmdir(rec.workDir).catch(() => this.opts.log(`Unprocessed audio kept in ${rec.workDir}`));
      }
    });
  }

  private async resolveName(guild: Guild, userId: string): Promise<string> {
    const cached = guild.members.get(userId);
    if (cached) return displayName(cached);
    try {
      return displayName(await this.client.getRESTGuildMember(guild.id, userId));
    } catch {
      return `Usuario ${userId}`;
    }
  }
}

