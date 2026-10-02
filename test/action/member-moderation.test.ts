import { afterEach, describe, expect, it, vi } from 'vitest';
import { memberResource } from '../../nodes/DiscordBot/resources/member';
import { FakeRest } from '../helpers/fakeRest';
import {
	expectCall,
	GUILD,
	IN_GUILD,
	MEMBER,
	runOperation,
	USER,
	type CallCase,
} from '../helpers/operations';

const MEMBERS = `/guilds/${GUILD}/members`;
const BANS = `/guilds/${GUILD}/bans`;

afterEach(() => {
	vi.useRealTimers();
});

const CASES: CallCase[] = [
	{
		operation: 'kick',
		parameters: { ...IN_GUILD, ...MEMBER, reason: 'spam' },
		call: { method: 'DELETE', route: `${MEMBERS}/${USER}`, reason: 'spam' },
	},
	{
		operation: 'ban',
		parameters: { ...IN_GUILD, ...MEMBER, deleteMessageSeconds: 3600, reason: 'raid' },
		call: {
			method: 'PUT',
			route: `${BANS}/${USER}`,
			body: { delete_message_seconds: 3600 },
			reason: 'raid',
		},
	},
	{
		operation: 'unban',
		parameters: { ...IN_GUILD, ...MEMBER, reason: 'appeal' },
		call: { method: 'DELETE', route: `${BANS}/${USER}`, reason: 'appeal' },
	},
	{
		operation: 'getBan',
		parameters: { ...IN_GUILD, ...MEMBER },
		call: { method: 'GET', route: `${BANS}/${USER}` },
		reply: { user: { id: USER } },
	},
	{
		operation: 'bulkBan',
		parameters: {
			...IN_GUILD,
			userIds: `${USER}, 555555555555555555`,
			deleteMessageSeconds: 0,
			reason: 'raid',
		},
		call: {
			method: 'POST',
			route: `/guilds/${GUILD}/bulk-ban`,
			body: { user_ids: [USER, '555555555555555555'], delete_message_seconds: 0 },
			reason: 'raid',
		},
		reply: { banned_users: [USER], failed_users: [] },
	},
	{
		operation: 'removeTimeout',
		parameters: { ...IN_GUILD, ...MEMBER },
		call: {
			method: 'PATCH',
			route: `${MEMBERS}/${USER}`,
			body: { communication_disabled_until: null },
		},
	},
	{
		operation: 'addToServer',
		parameters: {
			...IN_GUILD,
			...MEMBER,
			accessToken: 'oauth-token',
			fields: { nick: 'Newcomer', roles: '444444444444444444' },
		},
		call: {
			method: 'PUT',
			route: `${MEMBERS}/${USER}`,
			body: { access_token: 'oauth-token', nick: 'Newcomer', roles: ['444444444444444444'] },
		},
		reply: { user: { id: USER } },
	},
];

describe('Member resource (moderation)', () => {
	it.each(CASES)('$operation → $call.method $call.route', async (entry) => {
		await expectCall(memberResource, entry);
	});

	it('times a member out for a number of minutes from now', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
		const rest = new FakeRest();
		await runOperation(
			memberResource,
			'timeout',
			{ ...IN_GUILD, ...MEMBER, minutes: 90, reason: 'cool down' },
			rest,
		);
		expect(rest.calls).toEqual([
			{
				method: 'PATCH',
				route: `${MEMBERS}/${USER}`,
				body: { communication_disabled_until: '2026-01-01T01:30:00.000Z' },
				reason: 'cool down',
			},
		]);
	});

	it('refuses a timeout under a minute or over 28 days', async () => {
		for (const minutes of [0, 40321]) {
			await expect(
				runOperation(memberResource, 'timeout', { ...IN_GUILD, ...MEMBER, minutes }),
			).rejects.toThrow(/out of range/);
		}
	});

	it('refuses more than 200 users, none, or a wrong ID before calling Discord', async () => {
		const rest = new FakeRest();
		const many = Array.from({ length: 201 }, (_, index) =>
			String(100000000000000000n + BigInt(index)),
		).join(',');
		await expect(
			runOperation(memberResource, 'bulkBan', { ...IN_GUILD, userIds: many }, rest),
		).rejects.toThrow(/200/);
		await expect(
			runOperation(memberResource, 'bulkBan', { ...IN_GUILD, userIds: '' }, rest),
		).rejects.toThrow(/at least one/);
		await expect(
			runOperation(memberResource, 'bulkBan', { ...IN_GUILD, userIds: 'bob' }, rest),
		).rejects.toThrow(/User IDs must be a Discord ID/);
		expect(rest.calls).toEqual([]);
	});

	it('refuses a message deletion window over 7 days', async () => {
		await expect(
			runOperation(memberResource, 'ban', {
				...IN_GUILD,
				...MEMBER,
				deleteMessageSeconds: 604801,
			}),
		).rejects.toThrow(/out of range/);
	});

	it('lists bans page by page with the last user ID as the cursor', async () => {
		const first = Array.from({ length: 1000 }, (_, index) => ({
			user: { id: String(1000 + index) },
		}));
		const rest = new FakeRest().respond('GET', BANS, (call) =>
			call.query?.after === undefined ? first : [{ user: { id: '2000' } }],
		);
		const { result } = await runOperation(
			memberResource,
			'getManyBans',
			{ ...IN_GUILD, returnAll: true },
			rest,
		);
		expect(result).toHaveLength(1001);
		expect(rest.calls[1].query).toEqual({ limit: '1000', after: '1999' });
	});

	it('answers { success: true } for a kick', async () => {
		expect(
			(await runOperation(memberResource, 'kick', { ...IN_GUILD, ...MEMBER })).result,
		).toEqual([{ json: { success: true, id: USER } }]);
	});
});
