// View Channel, Send Messages, Attach Files, Connect, Change Nickname. The bot only listens, so no Speak.
const PERMISSIONS = (1n << 10n) | (1n << 11n) | (1n << 15n) | (1n << 20n) | (1n << 26n);

export function inviteUrl(appId: string): string {
  const query = new URLSearchParams({ client_id: appId, scope: 'bot applications.commands', permissions: String(PERMISSIONS) });
  return `https://discord.com/oauth2/authorize?${query}`;
}
