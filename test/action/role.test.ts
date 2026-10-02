import { describe, expect, it } from 'vitest';
import { roleResource } from '../../nodes/DiscordBot/resources/role';
import { FakeRest } from '../helpers/fakeRest';
import {
	expectCall,
	GUILD,
	IN_GUILD,
	ROLE,
	runOperation,
	THE_ROLE,
	type CallCase,
} from '../helpers/operations';

const ROLES = `/guilds/${GUILD}/roles`;

const CASES: CallCase[] = [
	{
		operation: 'create',
		parameters: {
			...IN_GUILD,
			fields: {
				name: 'Mods',
				permissions: ['ManageMessages', 'KickMembers'],
				color: '#ff0000',
				hoist: true,
				mentionable: false,
			},
			reason: 'setup',
		},
		call: {
			method: 'POST',
			route: ROLES,
			body: {
				name: 'Mods',
				permissions: '8194',
				colors: { primary_color: 16711680 },
				hoist: true,
				mentionable: false,
			},
			reason: 'setup',
		},
	},
	{
		operation: 'create',
		parameters: { ...IN_GUILD, fields: {} },
		call: { method: 'POST', route: ROLES, body: {} },
	},
	{
		operation: 'get',
		parameters: { ...IN_GUILD, ...THE_ROLE },
		call: { method: 'GET', route: `${ROLES}/${ROLE}` },
		reply: { id: ROLE },
	},
	{
		operation: 'getMany',
		parameters: IN_GUILD,
		call: { method: 'GET', route: ROLES },
		reply: [{ id: '1' }],
	},
	{
		operation: 'update',
		parameters: {
			...IN_GUILD,
			...THE_ROLE,
			// Added but empty: the icon and the emoji are cleared.
			updateFields: { icon: '', unicodeEmoji: '', secondaryColor: '#00ff00', color: '#ff0000' },
			reason: 'cleanup',
		},
		call: {
			method: 'PATCH',
			route: `${ROLES}/${ROLE}`,
			body: {
				icon: null,
				unicode_emoji: null,
				colors: { primary_color: 16711680, secondary_color: 65280 },
			},
			reason: 'cleanup',
		},
	},
	{
		operation: 'update',
		parameters: { ...IN_GUILD, ...THE_ROLE, updateFields: { holographic: true } },
		call: {
			method: 'PATCH',
			route: `${ROLES}/${ROLE}`,
			body: {
				colors: { primary_color: 11127295, secondary_color: 16759788, tertiary_color: 16761760 },
			},
		},
	},
	{
		operation: 'delete',
		parameters: { ...IN_GUILD, ...THE_ROLE, reason: 'old' },
		call: { method: 'DELETE', route: `${ROLES}/${ROLE}`, reason: 'old' },
	},
	{
		operation: 'reposition',
		parameters: {
			...IN_GUILD,
			roles: {
				role: [
					{ roleId: ROLE, position: 3 },
					{ roleId: '555555555555555555', position: 2 },
				],
			},
		},
		call: {
			method: 'PATCH',
			route: ROLES,
			body: [
				{ id: ROLE, position: 3 },
				{ id: '555555555555555555', position: 2 },
			],
		},
		reply: [],
	},
	{
		operation: 'getMemberCounts',
		parameters: IN_GUILD,
		call: { method: 'GET', route: `${ROLES}/member-counts` },
		reply: { [ROLE]: 12 },
	},
];

describe('Role resource', () => {
	it.each(CASES)('$operation → $call.method $call.route', async (entry) => {
		await expectCall(roleResource, entry);
	});

	it('lists its seven operations', () => {
		expect(roleResource.operations.map((operation) => operation.value).sort()).toEqual([
			'create',
			'delete',
			'get',
			'getMany',
			'getMemberCounts',
			'reposition',
			'update',
		]);
	});

	it('returns the list items and the success of a deletion', async () => {
		const rest = new FakeRest().respond('GET', ROLES, [{ id: '1' }, { id: '2' }]);
		expect((await runOperation(roleResource, 'getMany', IN_GUILD, rest)).result).toEqual([
			{ json: { id: '1' } },
			{ json: { id: '2' } },
		]);
		expect(
			(await runOperation(roleResource, 'delete', { ...IN_GUILD, ...THE_ROLE })).result,
		).toEqual([{ json: { success: true, id: ROLE } }]);
	});

	it('refuses an update without any field, and a reposition without any role', async () => {
		await expect(
			runOperation(roleResource, 'update', { ...IN_GUILD, ...THE_ROLE, updateFields: {} }),
		).rejects.toThrow(/Update Fields: add at least one field/);
		await expect(
			runOperation(roleResource, 'reposition', { ...IN_GUILD, roles: {} }),
		).rejects.toThrow(/at least one role/i);
	});

	it('needs a main color with a secondary or tertiary one', async () => {
		await expect(
			runOperation(roleResource, 'update', {
				...IN_GUILD,
				...THE_ROLE,
				updateFields: { secondaryColor: '#00ff00' },
			}),
		).rejects.toThrow(/need a Color/);
	});

	it('refuses Holographic together with colors instead of dropping them silently', async () => {
		await expect(
			runOperation(roleResource, 'create', {
				...IN_GUILD,
				fields: { color: '#ff0000', holographic: true },
			}),
		).rejects.toThrow(/Holographic/);
	});

	it('refuses a color that is not #rrggbb', async () => {
		await expect(
			runOperation(roleResource, 'create', { ...IN_GUILD, fields: { color: 'red' } }),
		).rejects.toThrow(/not a color/);
	});
});
