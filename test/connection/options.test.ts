import { ActivityType } from 'discord.js';
import { describe, expect, it } from 'vitest';
import {
	connectionKey,
	DEFAULT_MESSAGE_CACHE_LIFETIME_SECONDS,
	DEFAULT_MESSAGE_CACHE_SIZE,
	optionsFingerprint,
	parseCredentials,
} from '../../shared/connection/options';

describe('parseCredentials', () => {
	it('reads the trimmed token and the privileged intents', () => {
		const options = parseCredentials({
			botToken: '  abc  ',
			intentGuildMembers: true,
			intentGuildPresences: false,
			intentMessageContent: true,
		});
		expect(options.token).toBe('abc');
		expect(options.privilegedIntents).toEqual({
			guildMembers: true,
			guildPresences: false,
			messageContent: true,
		});
	});

	it('falls back to the cache defaults', () => {
		const options = parseCredentials({ botToken: 't' });
		expect(options.messageCacheSize).toBe(DEFAULT_MESSAGE_CACHE_SIZE);
		expect(options.messageCacheLifetimeSeconds).toBe(DEFAULT_MESSAGE_CACHE_LIFETIME_SECONDS);
	});

	it('keeps an explicit zero cache size', () => {
		expect(parseCredentials({ botToken: 't', messageCacheSize: 0 }).messageCacheSize).toBe(0);
	});

	it('defaults the presence to online without activity', () => {
		expect(parseCredentials({ botToken: 't' }).presence).toEqual({ status: 'online' });
	});

	it('builds a presence with an activity', () => {
		const options = parseCredentials({
			botToken: 't',
			presenceStatus: 'dnd',
			activityType: 'watching',
			activityName: 'the logs',
		});
		expect(options.presence).toEqual({
			status: 'dnd',
			activities: [{ name: 'the logs', type: ActivityType.Watching }],
		});
	});

	it('maps a custom status to the state field', () => {
		const options = parseCredentials({
			botToken: 't',
			activityType: 'custom',
			activityName: 'Helping',
		});
		expect(options.presence).toEqual({
			status: 'online',
			activities: [{ name: 'Custom Status', state: 'Helping', type: ActivityType.Custom }],
		});
	});

	it('adds the stream URL for streaming activities', () => {
		const options = parseCredentials({
			botToken: 't',
			activityType: 'streaming',
			activityName: 'Live',
			activityUrl: 'https://twitch.tv/x',
		});
		expect(options.presence.activities).toEqual([
			{ name: 'Live', type: ActivityType.Streaming, url: 'https://twitch.tv/x' },
		]);
	});

	it('ignores an activity without text', () => {
		const options = parseCredentials({ botToken: 't', activityType: 'playing', activityName: '' });
		expect(options.presence).toEqual({ status: 'online' });
	});
});

describe('connectionKey', () => {
	it('is a stable sha256 that never contains the token', () => {
		const key = connectionKey('secret-token');
		expect(key).toMatch(/^[0-9a-f]{64}$/);
		expect(key).toBe(connectionKey('secret-token'));
		expect(key).not.toContain('secret-token');
		expect(connectionKey('other-token')).not.toBe(key);
	});
});

describe('optionsFingerprint', () => {
	it('ignores the token but reflects the settings', () => {
		const a = parseCredentials({ botToken: 'a', intentGuildMembers: true });
		const b = parseCredentials({ botToken: 'b', intentGuildMembers: true });
		const c = parseCredentials({ botToken: 'a', intentGuildMembers: false });
		expect(optionsFingerprint(a)).toBe(optionsFingerprint(b));
		expect(optionsFingerprint(a)).not.toBe(optionsFingerprint(c));
	});
});
