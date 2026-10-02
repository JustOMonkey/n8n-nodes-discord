import { describe, expect, it } from 'vitest';
import { memberResource } from '../../nodes/DiscordBot/resources/member';
import { FakeRest } from '../helpers/fakeRest';
import {
	expectCall,
	GUILD,
	IN_GUILD,
	MEMBER,
	ROLE,
	runOperation,
	THE_ROLE,
	USER,
	type CallCase,
} from '../helpers/operations';

const MEMBERS = `/guilds/${GUILD}/members`;

const CASES: CallCase[] = [
	{
		operation: 'get',
		parameters: { ...IN_GUILD, ...MEMBER },
		call: { method: 'GET', route: `${MEMBERS}/${USER}` },
		reply: { user: { id: USER } },
	},
	{
		operation: 'search',
		parameters: { ...IN_GUILD, query: 'bob', limit: 10 },
		call: { method: 'GET', route: `${MEMBERS}/search`, query: { query: 'bob', limit: '10' } },
		reply: [],
	},
	{
		operation: 'update',
		parameters: {
			...IN_GUILD,
			...MEMBER,
			updateFields: {
				nick: '',
				roles: '444444444444444444',
				mute: true,
				voiceChannelId: '',
				communicationDisabledUntil: '2026-01-01T00:00:00Z',
			},
			reason: 'cleanup',
		},
		call: {
			method: 'PATCH',
			route: `${MEMBERS}/${USER}`,
			body: {
				nick: null,
				roles: [ROLE],
				mute: true,
				channel_id: null,
				communication_disabled_until: '2026-01-01T00:00:00.000Z',
			},
			reason: 'cleanup',
		},
	},
	{
		operation: 'updateBotProfile',
		parameters: { ...IN_GUILD, updateFields: { nick: 'Helper', bio: '' } },
		call: {
			method: 'PATCH',
			route: `/guilds/${GUILD}/members/@me`,
			body: { nick: 'Helper', bio: null },
		},
	},
	{
		operation: 'addRole',
		parameters: { ...IN_GUILD, ...MEMBER, ...THE_ROLE, reason: 'verified' },
		call: { method: 'PUT', route: `${MEMBERS}/${USER}/roles/${ROLE}`, reason: 'verified' },
	},
	{
		operation: 'removeRole',
		parameters: { ...IN_GUILD, ...MEMBER, ...THE_ROLE },
		call: { method: 'DELETE', route: `${MEMBERS}/${USER}/roles/${ROLE}` },
	},
	{
		operation: 'setRoles',
		parameters: { ...IN_GUILD, ...MEMBER, roleIds: `${ROLE}, 555555555555555555` },
		call: {
			method: 'PATCH',
			route: `${MEMBERS}/${USER}`,
			body: { roles: [ROLE, '555555555555555555'] },
		},
	},
	{
		operation: 'setRoles',
		parameters: { ...IN_GUILD, ...MEMBER, roleIds: '' },
		call: { method: 'PATCH', route: `${MEMBERS}/${USER}`, body: { roles: [] } },
	},
	{
		operation: 'disconnectFromVoice',
		parameters: { ...IN_GUILD, ...MEMBER },
		call: { method: 'PATCH', route: `${MEMBERS}/${USER}`, body: { channel_id: null } },
	},
];

describe('Member resource (read, update, roles)', () => {
	it.each(CASES)('$operation → $call.method $call.route', async (entry) => {
		await expectCall(memberResource, entry);
	});

	it('says what happened for role changes that Discord answers without content', async () => {
		const { result } = await runOperation(memberResource, 'addRole', {
			...IN_GUILD,
			...MEMBER,
			...THE_ROLE,
		});
		expect(result).toEqual([{ json: { success: true, userId: USER, roleId: ROLE } }]);
	});

	it('lists members page by page with Return All, using the last user ID as the cursor', async () => {
		const first = Array.from({ length: 1000 }, (_, index) => ({
			user: { id: String(1000 + index) },
		}));
		const rest = new FakeRest().respond('GET', MEMBERS, (call) =>
			call.query?.after === undefined ? first : [{ user: { id: '2000' } }],
		);
		const { result } = await runOperation(
			memberResource,
			'getMany',
			{ ...IN_GUILD, returnAll: true },
			rest,
		);
		expect(result).toHaveLength(1001);
		expect(rest.calls.map((call) => call.query)).toEqual([
			{ limit: '1000' },
			{ limit: '1000', after: '1999' },
		]);
	});

	it('only asks for the limit', async () => {
		const rest = new FakeRest().respond('GET', MEMBERS, [{ user: { id: '1' } }]);
		await runOperation(
			memberResource,
			'getMany',
			{ ...IN_GUILD, returnAll: false, limit: 5 },
			rest,
		);
		expect(rest.calls[0].query).toEqual({ limit: '5' });
	});

	it('refuses an update without any field', async () => {
		await expect(
			runOperation(memberResource, 'update', { ...IN_GUILD, ...MEMBER, updateFields: {} }),
		).rejects.toThrow(/Update Fields: add at least one field/);
	});

	it('refuses a wrong role ID in a list', async () => {
		await expect(
			runOperation(memberResource, 'setRoles', { ...IN_GUILD, ...MEMBER, roleIds: 'admin' }),
		).rejects.toThrow(/Role IDs must be a Discord ID/);
	});
});
