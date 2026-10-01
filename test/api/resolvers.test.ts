import { describe, expect, it } from 'vitest';
import { DiscordInputError } from '../../shared/api/errors';
import {
	emojiRouteParam,
	parseDiscordLink,
	parseEmoji,
	parseSnowflake,
	snowflakeDate,
} from '../../shared/api/resolvers';

describe('parseEmoji (Review Focus 1)', () => {
	it('accepts every way a user can write an emoji', () => {
		expect(parseEmoji('👍')).toEqual({ name: '👍' });
		expect(parseEmoji('<:party:123456789012345678>')).toEqual({
			id: '123456789012345678',
			name: 'party',
			animated: false,
		});
		expect(parseEmoji('<a:dance:123456789012345678>')).toEqual({
			id: '123456789012345678',
			name: 'dance',
			animated: true,
		});
		expect(parseEmoji('party:123456789012345678')).toEqual({
			id: '123456789012345678',
			name: 'party',
			animated: false,
		});
		expect(parseEmoji('apple:123456789012345678')).toEqual({
			id: '123456789012345678',
			name: 'apple',
			animated: false,
		});
		expect(parseEmoji(' 123456789012345678 ')).toEqual({ id: '123456789012345678' });
		expect(parseEmoji('  ')).toBeUndefined();
	});

	it('formats emojis for the reaction routes', () => {
		expect(emojiRouteParam('👍')).toBe('👍');
		expect(emojiRouteParam('<a:dance:123456789012345678>')).toBe('dance:123456789012345678');
		expect(() => emojiRouteParam('123456789012345678')).toThrow(DiscordInputError);
		expect(() => emojiRouteParam('')).toThrow(DiscordInputError);
	});
});

describe('parseDiscordLink (Review Focus 2)', () => {
	it('reads message and channel links from every Discord client', () => {
		const ids = {
			guildId: '111111111111111111',
			channelId: '222222222222222222',
			messageId: '333333333333333333',
		};
		for (const host of ['discord.com', 'ptb.discord.com', 'canary.discord.com', 'discordapp.com']) {
			expect(
				parseDiscordLink(
					`https://${host}/channels/111111111111111111/222222222222222222/333333333333333333`,
				),
			).toEqual(ids);
		}
		expect(
			parseDiscordLink('https://discord.com/channels/111111111111111111/222222222222222222'),
		).toEqual({
			guildId: '111111111111111111',
			channelId: '222222222222222222',
		});
		expect(
			parseDiscordLink('https://discord.com/channels/@me/222222222222222222/333333333333333333'),
		).toEqual({
			channelId: '222222222222222222',
			messageId: '333333333333333333',
		});
		expect(parseDiscordLink('https://example.com/channels/1/2')).toBeUndefined();
	});
});

describe('parseSnowflake', () => {
	it('accepts raw IDs and mentions', () => {
		const id = '123456789012345678';
		for (const input of [id, ` ${id} `, `<@${id}>`, `<@!${id}>`, `<#${id}>`, `<@&${id}>`]) {
			expect(parseSnowflake(input, 'User')).toBe(id);
		}
	});

	it('rejects anything else with the field name', () => {
		expect(() => parseSnowflake('bob', 'User')).toThrow('User must be a Discord ID');
	});

	it('decodes the creation date', () => {
		expect(snowflakeDate('175928847299117063').toISOString()).toBe('2016-04-30T11:18:25.796Z');
	});
});
