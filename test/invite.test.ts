import { describe, expect, it } from 'vitest';
import { inviteUrl } from '../src/domain/invite.js';

describe('inviteUrl', () => {
  it('asks only for the permissions the bot uses', () => {
    const url = new URL(inviteUrl('123456789012345678'));
    expect(url.origin + url.pathname).toBe('https://discord.com/oauth2/authorize');
    expect(url.searchParams.get('client_id')).toBe('123456789012345678');
    expect(url.searchParams.get('scope')).toBe('bot applications.commands');
    // View Channel, Send Messages, Attach Files, Connect, Change Nickname
    const expected = [10n, 11n, 15n, 20n, 26n].reduce((bits, shift) => bits | (1n << shift), 0n);
    expect(url.searchParams.get('permissions')).toBe(String(expected));
  });
});
