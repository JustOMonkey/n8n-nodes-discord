import { describe, expect, it } from 'vitest';
import { guildResource } from '../../nodes/DiscordBot/resources/guild';
import {
	expectCall,
	GUILD,
	IN_GUILD,
	ROLE,
	runOperation,
	type CallCase,
} from '../helpers/operations';

const G = `/guilds/${GUILD}`;

const CASES: CallCase[] = [
	{
		operation: 'getOnboarding',
		parameters: IN_GUILD,
		call: { method: 'GET', route: `${G}/onboarding` },
		reply: { enabled: true },
	},
	{
		operation: 'updateOnboarding',
		parameters: {
			...IN_GUILD,
			updateFields: {
				enabled: true,
				mode: 1,
				defaultChannelIds: '222222222222222222',
				prompts: '[]',
			},
			reason: 'onboarding',
		},
		call: {
			method: 'PUT',
			route: `${G}/onboarding`,
			body: { enabled: true, mode: 1, default_channel_ids: ['222222222222222222'], prompts: [] },
			reason: 'onboarding',
		},
		reply: { enabled: true },
	},
	{
		operation: 'getWelcomeScreen',
		parameters: IN_GUILD,
		call: { method: 'GET', route: `${G}/welcome-screen` },
		reply: { description: null },
	},
	{
		operation: 'updateWelcomeScreen',
		parameters: {
			...IN_GUILD,
			updateFields: {
				enabled: true,
				description: '',
				welcomeChannels: '[{"channel_id":"2","description":"Rules","emoji_name":"📜"}]',
			},
			reason: 'welcome',
		},
		call: {
			method: 'PATCH',
			route: `${G}/welcome-screen`,
			body: {
				enabled: true,
				description: null,
				welcome_channels: [{ channel_id: '2', description: 'Rules', emoji_name: '📜' }],
			},
			reason: 'welcome',
		},
		reply: { enabled: true },
	},
	{
		operation: 'getPruneCount',
		parameters: { ...IN_GUILD, days: 7, includeRoles: ROLE },
		call: { method: 'GET', route: `${G}/prune`, query: { days: '7', include_roles: ROLE } },
		reply: { pruned: 4 },
	},
	{
		operation: 'prune',
		parameters: {
			...IN_GUILD,
			days: 30,
			includeRoles: '',
			computeCount: false,
			reason: 'inactive',
		},
		call: {
			method: 'POST',
			route: `${G}/prune`,
			body: { days: 30, compute_prune_count: false, include_roles: [] },
			reason: 'inactive',
		},
		reply: { pruned: null },
	},
	{
		operation: 'getManyTemplates',
		parameters: IN_GUILD,
		call: { method: 'GET', route: `${G}/templates` },
		reply: [{ code: 'abc' }],
	},
	{
		operation: 'createTemplate',
		parameters: { ...IN_GUILD, templateName: 'Starter', templateDescription: 'A start' },
		call: { method: 'POST', route: `${G}/templates`, body: { name: 'Starter', description: 'A start' } },
		reply: { code: 'abc' },
	},
	{
		operation: 'syncTemplate',
		parameters: { ...IN_GUILD, templateCode: 'abc' },
		call: { method: 'PUT', route: `${G}/templates/abc` },
		reply: { code: 'abc' },
	},
	{
		operation: 'updateTemplate',
		parameters: { ...IN_GUILD, templateCode: 'abc', updateFields: { name: 'Renamed', description: '' } },
		call: { method: 'PATCH', route: `${G}/templates/abc`, body: { name: 'Renamed', description: null } },
		reply: { code: 'abc' },
	},
	{
		operation: 'deleteTemplate',
		parameters: { ...IN_GUILD, templateCode: 'abc' },
		call: { method: 'DELETE', route: `${G}/templates/abc` },
		reply: { code: 'abc' },
	},
];

describe('Guild resource (settings)', () => {
	it.each(CASES)('$operation → $call.method $call.route', async (entry) => {
		await expectCall(guildResource, entry);
	});

	it('refuses a prune period outside 1 to 30 days', async () => {
		for (const days of [0, 31]) {
			await expect(
				runOperation(guildResource, 'prune', { ...IN_GUILD, days }),
			).rejects.toThrow(/out of range/);
		}
	});

	it('refuses a welcome channel list that is not a JSON array and an empty update', async () => {
		await expect(
			runOperation(guildResource, 'updateWelcomeScreen', {
				...IN_GUILD,
				updateFields: { welcomeChannels: '{}' },
			}),
		).rejects.toThrow(/JSON array/);
		await expect(
			runOperation(guildResource, 'updateOnboarding', { ...IN_GUILD, updateFields: {} }),
		).rejects.toThrow(/Update Fields: add at least one field/);
	});

	it('refuses an empty template code', async () => {
		await expect(
			runOperation(guildResource, 'syncTemplate', { ...IN_GUILD, templateCode: '  ' }),
		).rejects.toThrow(/Template Code/);
	});
});
