import { describe, expect, it } from 'vitest';
import { guildResource } from '../../nodes/DiscordBot/resources/guild';
import { FakeRest } from '../helpers/fakeRest';
import {
	expectCall,
	GUILD,
	IN_GUILD,
	runOperation,
	USER,
	type CallCase,
} from '../helpers/operations';

const G = `/guilds/${GUILD}`;

const CASES: CallCase[] = [
	{
		operation: 'getManyIntegrations',
		parameters: IN_GUILD,
		call: { method: 'GET', route: `${G}/integrations` },
		reply: [{ id: '1' }],
	},
	{
		operation: 'deleteIntegration',
		parameters: { ...IN_GUILD, integrationId: '999999999999999999', reason: 'unused' },
		call: { method: 'DELETE', route: `${G}/integrations/999999999999999999`, reason: 'unused' },
	},
	{
		operation: 'getVanityUrl',
		parameters: IN_GUILD,
		call: { method: 'GET', route: `${G}/vanity-url` },
		reply: { code: 'cool', uses: 3 },
	},
	{
		operation: 'getVoiceRegions',
		parameters: IN_GUILD,
		call: { method: 'GET', route: `${G}/regions` },
		reply: [{ id: 'europe' }],
	},
	{
		operation: 'getWidgetSettings',
		parameters: IN_GUILD,
		call: { method: 'GET', route: `${G}/widget` },
		reply: { enabled: true, channel_id: null },
	},
	{
		operation: 'updateWidget',
		parameters: { ...IN_GUILD, updateFields: { enabled: true, channelId: '' }, reason: 'widget' },
		call: {
			method: 'PATCH',
			route: `${G}/widget`,
			body: { enabled: true, channel_id: null },
			reason: 'widget',
		},
		reply: { enabled: true },
	},
	{
		operation: 'getWidget',
		parameters: IN_GUILD,
		call: { method: 'GET', route: `${G}/widget.json` },
		reply: { id: GUILD },
	},
];

describe('Guild resource (info)', () => {
	it.each(CASES)('$operation → $call.method $call.route', async (entry) => {
		await expectCall(guildResource, entry);
	});

	it('reads the audit log with its filters and returns one item per entry', async () => {
		const rest = new FakeRest().respond('GET', `${G}/audit-logs`, {
			audit_log_entries: [{ id: '10' }, { id: '9' }],
			users: [],
		});
		const { result } = await runOperation(
			guildResource,
			'getAuditLog',
			{ ...IN_GUILD, returnAll: false, limit: 2, filters: { userId: USER, actionType: 22 } },
			rest,
		);
		expect(rest.calls).toEqual([
			{
				method: 'GET',
				route: `${G}/audit-logs`,
				query: { limit: '2', user_id: USER, action_type: '22' },
			},
		]);
		expect(result).toEqual([{ json: { id: '10' } }, { json: { id: '9' } }]);
	});

	it('pages the audit log backwards with the id of the last entry', async () => {
		const first = Array.from({ length: 100 }, (_, index) => ({ id: String(1000 - index) }));
		const rest = new FakeRest().respond('GET', `${G}/audit-logs`, (call) => ({
			audit_log_entries: call.query?.before === undefined ? first : [{ id: '5' }],
		}));
		const { result } = await runOperation(
			guildResource,
			'getAuditLog',
			{ ...IN_GUILD, returnAll: true },
			rest,
		);
		expect(result).toHaveLength(101);
		expect(rest.calls[1].query).toEqual({ limit: '100', before: '901' });
	});

	it('gives the widget image URL without calling Discord', async () => {
		const rest = new FakeRest();
		const { result } = await runOperation(
			guildResource,
			'getWidgetImage',
			{ ...IN_GUILD, style: 'banner2' },
			rest,
		);
		expect(result).toEqual({
			json: { url: `https://discord.com/api/v10/guilds/${GUILD}/widget.png?style=banner2` },
		});
		expect(rest.calls).toEqual([]);
	});
});
