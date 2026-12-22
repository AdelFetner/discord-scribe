export type StopReason = 'user' | 'empty' | 'disconnected' | 'moved' | 'encryption' | 'no-audio' | 'error' | 'storage' | 'shutdown';

/** How long the recording may go without a single accepted audio packet before it stops itself. */
export const NO_AUDIO_TIMEOUT_MS = 5 * 60 * 1000;

const MESSAGES: Record<Exclude<StopReason, 'no-audio'>, string> = {
  user: 'Grabación detenida.',
  empty: 'El canal quedó vacío, así que corté la grabación.',
  disconnected: 'Me desconectaron del canal de voz, así que corté la grabación con lo que tenía.',
  moved: 'Me movieron a otro canal, así que corté la grabación.',
  encryption:
    'Por problemas con el cifrado de voz no pude escuchar a nadie. Cambiá la región del canal de voz y probá de nuevo. Corto la grabación.',
  error: 'Perdí la conexión de voz y no pude recuperarla, así que corté la grabación con lo que tenía.',
  storage: 'No pude escribir el audio en disco, así que corté la grabación con lo que tenía.',
  shutdown: 'El bot se está apagando, así que corté la grabación. Voy a intentar procesarla antes de cerrar.'
};

/** User-facing (Spanish) explanation of why a recording ended. */
export function stopMessage(reason: StopReason): string {
  if (reason === 'no-audio') {
    return `No recibí audio de nadie en ${Math.round(NO_AUDIO_TIMEOUT_MS / 60000)} minutos, así que corté la grabación.`;
  }
  return MESSAGES[reason];
}
