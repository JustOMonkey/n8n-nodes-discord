import { describe, expect, it } from 'vitest';
import type { FilterKey } from '../../shared/events/catalog';
import type { FilterContext } from '../../shared/events/context';
import { matchesFilters, parseFilters, parseIdList } from '../../shared/events/filters';

const ALL: FilterKey[] = [
	'guild',
	'channel',
	'user',
	'role',
	'ignoreBots',
	'ignoreWebhooks',
	'ignoreSystem',
	'scope',
	'content',
	'mentionsBot',
	'hasAttachments',
	'emoji',
	'auditAction',
	'channelType',
	'connectionStatus',
	'gatewayType',
];

const context = (overrides: Partial<FilterContext> = {}): FilterContext => ({
	gatewayType: 'MESSAGE_CREATE',
	channelIds: [],
	roleIds: [],
	isBot: false,
	isWebhook: false,
	isSystem: false,
	isSelf: false,
	isDm: false,
	attachmentCount: 0,
	mentionsBot: false,
	...overrides,
});

describe('parseIdList', () => {
	it('splits on commas and whitespace and accepts arrays', () => {
		expect(parseIdList(' 1, 2\n3 ,,')).toEqual(['1', '2', '3']);
		expect(parseIdList(['a', 1, 'b'])).toEqual(['a', '1', 'b']);
		expect(parseIdList(undefined)).toEqual([]);
	});
});

describe('parseFilters and matchesFilters', () => {
	it('ignores the bot itself by default (Review Focus 1)', () => {
		const filters = parseFilters({}, ALL, true);
		expect(matchesFilters(context({ isSelf: true }), filters)).toBe(false);
		expect(matchesFilters(context(), filters)).toBe(true);
		expect(matchesFilters(context({ isSelf: true }), parseFilters({}, ALL, false))).toBe(true);
	});

	it('ignores values of filters that do not apply to the event (Review Focus 3)', () => {
		const filters = parseFilters(
			{ contentValue: 'hello', guildIds: 'g9', ignoreBots: true },
			['guild'],
			true,
		);
		expect(filters.content).toBeUndefined();
		expect(filters.ignoreBots).toBe(false);
		expect(filters.guildIds).toEqual(['g9']);
		expect(matchesFilters(context({ guildId: 'g9', content: 'other', isBot: true }), filters)).toBe(
			true,
		);
	});

	it('matches servers, and channels through their parents', () => {
		const filters = parseFilters({ guildIds: 'g1', channelIds: 'cat1' }, ALL, true);
		expect(
			matchesFilters(context({ guildId: 'g1', channelIds: ['t1', 'c1', 'cat1'] }), filters),
		).toBe(true);
		expect(matchesFilters(context({ guildId: 'g2', channelIds: ['cat1'] }), filters)).toBe(false);
		expect(matchesFilters(context({ guildId: 'g1', channelIds: ['c9'] }), filters)).toBe(false);
	});

	it('applies include and exclude lists for users and roles', () => {
		const users = parseFilters({ userIds: 'u1, u2', excludeUserIds: 'u2' }, ALL, true);
		expect(matchesFilters(context({ userId: 'u1' }), users)).toBe(true);
		expect(matchesFilters(context({ userId: 'u2' }), users)).toBe(false);
		expect(matchesFilters(context({ userId: 'u3' }), users)).toBe(false);
		const roles = parseFilters({ roleIds: 'r1', excludeRoleIds: 'r9' }, ALL, true);
		expect(matchesFilters(context({ roleIds: ['r1'] }), roles)).toBe(true);
		expect(matchesFilters(context({ roleIds: ['r1', 'r9'] }), roles)).toBe(false);
		expect(matchesFilters(context({ roleIds: ['r2'] }), roles)).toBe(false);
	});

	it('matches content with each mode', () => {
		const check = (raw: object, content: string) =>
			matchesFilters(context({ content }), parseFilters({ ...raw }, ALL, true));
		expect(check({ contentValue: 'HELLO' }, 'oh hello there')).toBe(true);
		expect(check({ contentValue: 'HELLO', contentCaseSensitive: true }, 'oh hello there')).toBe(
			false,
		);
		expect(check({ contentMode: 'startsWith', contentValue: '!ping' }, '!ping now')).toBe(true);
		expect(check({ contentMode: 'startsWith', contentValue: '!ping' }, 'say !ping')).toBe(false);
		expect(check({ contentMode: 'equals', contentValue: 'yes' }, 'Yes')).toBe(true);
		expect(check({ contentMode: 'regex', contentValue: '^ticket-\\d+$' }, 'TICKET-42')).toBe(true);
		expect(check({ contentMode: 'regex', contentValue: '^ticket-\\d+$' }, 'ticket-x')).toBe(false);
	});

	it('rejects an invalid regular expression', () => {
		expect(() => parseFilters({ contentMode: 'regex', contentValue: '(' }, ALL, true)).toThrow(
			SyntaxError,
		);
	});

	it('filters bots, webhooks, system messages, scope, mentions and attachments', () => {
		const filters = parseFilters(
			{
				ignoreBots: true,
				ignoreWebhooks: true,
				ignoreSystem: true,
				mentionsBot: true,
				hasAttachments: true,
				scope: 'guild',
			},
			ALL,
			true,
		);
		const valid = context({ guildId: 'g1', mentionsBot: true, attachmentCount: 1 });
		expect(matchesFilters(valid, filters)).toBe(true);
		expect(matchesFilters({ ...valid, isBot: true }, filters)).toBe(false);
		expect(matchesFilters({ ...valid, isWebhook: true }, filters)).toBe(false);
		expect(matchesFilters({ ...valid, isSystem: true }, filters)).toBe(false);
		expect(matchesFilters({ ...valid, mentionsBot: false }, filters)).toBe(false);
		expect(matchesFilters({ ...valid, attachmentCount: 0 }, filters)).toBe(false);
		expect(matchesFilters({ ...valid, guildId: undefined, isDm: true }, filters)).toBe(false);
		const dmOnly = parseFilters({ scope: 'dm' }, ALL, true);
		expect(matchesFilters(context({ isDm: true }), dmOnly)).toBe(true);
		expect(matchesFilters(context({ guildId: 'g1' }), dmOnly)).toBe(false);
	});

	it('filters emojis by name or id', () => {
		const filters = parseFilters({ emojis: '👍, 123' }, ALL, true);
		expect(matchesFilters(context({ emoji: { name: '👍' } }), filters)).toBe(true);
		expect(matchesFilters(context({ emoji: { id: '123', name: 'party' } }), filters)).toBe(true);
		expect(matchesFilters(context({ emoji: { name: '👎' } }), filters)).toBe(false);
		expect(matchesFilters(context(), filters)).toBe(false);
	});

	it('filters audit actions, channel types, statuses and gateway types', () => {
		const filters = parseFilters(
			{
				auditActionTypes: [22, '24'],
				channelTypes: [0],
				connectionStatuses: ['ready'],
				gatewayTypes: ['MESSAGE_CREATE'],
			},
			ALL,
			true,
		);
		const valid = context({ auditActionType: 24, channelType: 0, connectionStatus: 'ready' });
		expect(matchesFilters(valid, filters)).toBe(true);
		expect(matchesFilters({ ...valid, auditActionType: 1 }, filters)).toBe(false);
		expect(matchesFilters({ ...valid, channelType: 2 }, filters)).toBe(false);
		expect(matchesFilters({ ...valid, connectionStatus: 'error' }, filters)).toBe(false);
		expect(matchesFilters({ ...valid, gatewayType: 'TYPING_START' }, filters)).toBe(false);
	});
});
