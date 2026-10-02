import { describe, expect, it } from 'vitest';
import { guildResource } from '../../nodes/DiscordBot/resources/guild';
import { FakeRest } from '../helpers/fakeRest';
import { expectCall, GUILD, IN_GUILD, runOperation, type CallCase } from '../helpers/operations';

const G = `/guilds/${GUILD}`;

const CASES: CallCase[] = [
	{
		operation: 'get',
		parameters: { ...IN_GUILD, withCounts: true },
		call: { method: 'GET', route: G, query: { with_counts: 'true' } },
		reply: { id: GUILD },
	},
	{
		operation: 'getPreview',
		parameters: IN_GUILD,
		call: { method: 'GET', route: `${G}/preview` },
		reply: { id: GUILD },
	},
	{
		operation: 'update',
		parameters: {
			...IN_GUILD,
			updateFields: {
				name: 'New name',
				afkTimeout: 300,
				afkChannelId: '',
				systemChannelFlags: [1, 4],
				verificationLevel: 2,
				premiumProgressBarEnabled: true,
			},
			reason: 'rename',
		},
		call: {
			method: 'PATCH',
			route: G,
			body: {
				name: 'New name',
				afk_timeout: 300,
				afk_channel_id: null,
				system_channel_flags: 5,
				verification_level: 2,
				premium_progress_bar_enabled: true,
			},
			reason: 'rename',
		},
		reply: { id: GUILD },
	},
	{
		operation: 'setMfaLevel',
		parameters: { ...IN_GUILD, mfaLevel: 1, reason: 'security' },
		call: { method: 'POST', route: `${G}/mfa`, body: { level: 1 }, reason: 'security' },
		reply: { level: 1 },
	},
	{
		operation: 'leave',
		parameters: IN_GUILD,
		call: { method: 'DELETE', route: `/users/@me/guilds/${GUILD}` },
	},
	{
		operation: 'delete',
		parameters: IN_GUILD,
		call: { method: 'DELETE', route: G },
	},
	{
		operation: 'updateIncidentActions',
		parameters: {
			...IN_GUILD,
			fields: { invitesDisabledUntil: '2026-01-01T00:00:00Z', dmsDisabledUntil: '' },
		},
		call: {
			method: 'PUT',
			route: `${G}/incident-actions`,
			body: { invites_disabled_until: '2026-01-01T00:00:00.000Z', dms_disabled_until: null },
		},
		reply: { invites_disabled_until: '2026-01-01T00:00:00.000Z' },
	},
];

describe('Guild resource (core)', () => {
	it.each(CASES)('$operation → $call.method $call.route', async (entry) => {
		await expectCall(guildResource, entry);
	});

	it('lists the servers of the bot page by page with the last server ID as the cursor', async () => {
		const first = Array.from({ length: 200 }, (_, index) => ({ id: String(1000 + index) }));
		const rest = new FakeRest().respond('GET', '/users/@me/guilds', (call) =>
			call.query?.after === undefined ? first : [{ id: '2000' }],
		);
		const { result } = await runOperation(
			guildResource,
			'getMany',
			{ returnAll: true, withCounts: false },
			rest,
		);
		expect(result).toHaveLength(201);
		expect(rest.calls.map((call) => call.query)).toEqual([
			{ limit: '200' },
			{ limit: '200', after: '1199' },
		]);
	});

	it('refuses an update without any field', async () => {
		await expect(
			runOperation(guildResource, 'update', { ...IN_GUILD, updateFields: {} }),
		).rejects.toThrow(/Update Fields: add at least one field/);
	});

	it('answers success for leaving', async () => {
		expect((await runOperation(guildResource, 'leave', IN_GUILD)).result).toEqual([
			{ json: { success: true, id: GUILD } },
		]);
	});

	it('refuses a file that is not an image when updating the icon', async () => {
		await expect(
			runOperation(
				guildResource,
				'update',
				{ ...IN_GUILD, updateFields: { icon: 'doc' } },
				new FakeRest(),
				{ files: { doc: { data: Buffer.from('%PDF-1.7') } } },
			),
		).rejects.toThrow(/PNG, JPEG, GIF or WebP/);
	});
});
