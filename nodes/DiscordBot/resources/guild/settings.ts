import { Routes } from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { DiscordInputError } from '../../../../shared/api/errors';
import { parseSnowflake } from '../../../../shared/api/resolvers';
import { parseIdList } from '../../../../shared/events/filters';
import type { OperationContext } from '../../context';
import { guildLocator, requireGuildId } from '../../locators';
import { fieldsSpec, idListField, jsonField, plain } from '../../rest/fields';
import { restOperation } from '../../rest/operation';
import type { OperationDefinition } from '../../types';

const IN_GUILD: INodeProperties[] = [guildLocator(true)];

const ONBOARDING = fieldsSpec('updateFields', 'Update Fields', [
	plain({ displayName: 'Enabled', name: 'enabled', type: 'boolean', default: true }, 'enabled'),
	{
		property: {
			displayName: 'Mode',
			name: 'mode',
			type: 'options',
			options: [
				{ name: 'Default (Channels Only)', value: 0 },
				{ name: 'Advanced (Channels and Questions)', value: 1 },
			],
			default: 0,
		},
		key: 'mode',
	},
	idListField(
		'defaultChannelIds',
		'Default Channel IDs',
		'default_channel_ids',
		'Comma-separated channels every new member sees',
	),
	jsonField(
		'prompts',
		'Prompts',
		'prompts',
		'array',
		'Array of Discord onboarding prompt objects',
	),
]);

const WELCOME = fieldsSpec('updateFields', 'Update Fields', [
	plain({ displayName: 'Enabled', name: 'enabled', type: 'boolean', default: true }, 'enabled'),
	plain(
		{
			displayName: 'Description',
			name: 'description',
			type: 'string',
			default: '',
			description: 'Empty removes the description',
		},
		'description',
		true,
	),
	jsonField(
		'welcomeChannels',
		'Welcome Channels',
		'welcome_channels',
		'array',
		'Array of { channel_id, description, emoji_id, emoji_name } (5 at most)',
	),
]);

const TEMPLATE = fieldsSpec('updateFields', 'Update Fields', [
	plain({ displayName: 'Name', name: 'name', type: 'string', default: '' }, 'name'),
	plain(
		{
			displayName: 'Description',
			name: 'description',
			type: 'string',
			default: '',
			description: 'Empty removes the description',
		},
		'description',
		true,
	),
]);

const TEMPLATE_CODE: INodeProperties = {
	displayName: 'Template Code',
	name: 'templateCode',
	type: 'string',
	required: true,
	default: '',
	description: 'The code of the template, the end of its discord.new link',
};

function templateCode(context: OperationContext, itemIndex: number): string {
	const code = String(context.getNodeParameter('templateCode', itemIndex, '')).trim();
	if (code === '') {
		throw new DiscordInputError('Template Code is required');
	}
	return code;
}

const PRUNE_DAYS: INodeProperties = {
	displayName: 'Days',
	name: 'days',
	type: 'number',
	typeOptions: { minValue: 1, maxValue: 30 },
	default: 7,
	description: 'Members inactive for this many days (1 to 30)',
};

const INCLUDE_ROLES: INodeProperties = {
	displayName: 'Include Roles',
	name: 'includeRoles',
	type: 'string',
	default: '',
	description:
		'Comma-separated role IDs; members with other roles are kept (members with no role are always counted)',
};

function pruneDays(context: OperationContext, itemIndex: number): number {
	const days = Math.trunc(Number(context.getNodeParameter('days', itemIndex, 7)));
	if (!Number.isFinite(days) || days < 1 || days > 30) {
		throw new DiscordInputError(`Days: ${days} is out of range`, 'Use a number between 1 and 30');
	}
	return days;
}

function roleIds(context: OperationContext, itemIndex: number): string[] {
	return parseIdList(context.getNodeParameter('includeRoles', itemIndex, '')).map((id) =>
		parseSnowflake(id, 'Include Roles'),
	);
}

const getOnboarding = restOperation({
	value: 'getOnboarding',
	name: 'Get Onboarding',
	action: 'Get the onboarding',
	description: 'Get the onboarding questions and default channels of a server',
	properties: IN_GUILD,
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildOnboarding(requireGuildId(context, itemIndex)),
	}),
});

const updateOnboarding = restOperation({
	value: 'updateOnboarding',
	name: 'Update Onboarding',
	action: 'Update the onboarding',
	description: 'Change the onboarding of a server (needs Manage Guild and Manage Roles)',
	audit: true,
	properties: [...IN_GUILD, ONBOARDING.property],
	request: async (context, itemIndex) => ({
		method: 'PUT',
		route: Routes.guildOnboarding(requireGuildId(context, itemIndex)),
		body: await ONBOARDING.read(context, itemIndex),
	}),
});

const getWelcomeScreen = restOperation({
	value: 'getWelcomeScreen',
	name: 'Get Welcome Screen',
	action: 'Get the welcome screen',
	description: 'Get the welcome screen of a community server',
	properties: IN_GUILD,
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildWelcomeScreen(requireGuildId(context, itemIndex)),
	}),
});

const updateWelcomeScreen = restOperation({
	value: 'updateWelcomeScreen',
	name: 'Update Welcome Screen',
	action: 'Update the welcome screen',
	description: 'Change the welcome screen of a community server',
	audit: true,
	properties: [...IN_GUILD, WELCOME.property],
	request: async (context, itemIndex) => ({
		method: 'PATCH',
		route: Routes.guildWelcomeScreen(requireGuildId(context, itemIndex)),
		body: await WELCOME.read(context, itemIndex),
	}),
});

const getPruneCount = restOperation({
	value: 'getPruneCount',
	name: 'Get Prune Count',
	action: 'Count the members a prune would remove',
	description: 'How many inactive members a prune would kick; nothing is removed',
	properties: [...IN_GUILD, PRUNE_DAYS, INCLUDE_ROLES],
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildPrune(requireGuildId(context, itemIndex)),
		query: {
			days: pruneDays(context, itemIndex),
			include_roles: roleIds(context, itemIndex).join(',') || undefined,
		},
	}),
});

const prune = restOperation({
	value: 'prune',
	name: 'Prune',
	action: 'Prune inactive members',
	description: 'Kick the members who were inactive for a number of days; this cannot be undone',
	audit: true,
	properties: [
		...IN_GUILD,
		PRUNE_DAYS,
		INCLUDE_ROLES,
		{
			displayName: 'Return the Count',
			name: 'computeCount',
			type: 'boolean',
			default: true,
			description:
				'Whether to compute how many members were kicked; turn it off on large servers',
		},
	],
	request: (context, itemIndex) => ({
		method: 'POST',
		route: Routes.guildPrune(requireGuildId(context, itemIndex)),
		body: {
			days: pruneDays(context, itemIndex),
			compute_prune_count: context.getNodeParameter('computeCount', itemIndex, true) !== false,
			include_roles: roleIds(context, itemIndex),
		},
	}),
});

const getManyTemplates = restOperation({
	value: 'getManyTemplates',
	name: 'Get Many Templates',
	action: 'Get many templates',
	description: 'List the templates of a server',
	properties: IN_GUILD,
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildTemplates(requireGuildId(context, itemIndex)),
	}),
});

const createTemplate = restOperation({
	value: 'createTemplate',
	name: 'Create Template',
	action: 'Create a template',
	description: 'Save the current server as a template',
	properties: [
		...IN_GUILD,
		{
			displayName: 'Template Name',
			name: 'templateName',
			type: 'string',
			required: true,
			default: '',
		},
		{ displayName: 'Template Description', name: 'templateDescription', type: 'string', default: '' },
	],
	request: (context, itemIndex) => {
		const description = String(context.getNodeParameter('templateDescription', itemIndex, '')).trim();
		return {
			method: 'POST',
			route: Routes.guildTemplates(requireGuildId(context, itemIndex)),
			body: {
				name: String(context.getNodeParameter('templateName', itemIndex, '')).trim(),
				description: description === '' ? null : description,
			},
		};
	},
});

const syncTemplate = restOperation({
	value: 'syncTemplate',
	name: 'Sync Template',
	action: 'Sync a template',
	description: 'Update a template with the current state of the server',
	properties: [...IN_GUILD, TEMPLATE_CODE],
	request: (context, itemIndex) => ({
		method: 'PUT',
		route: Routes.guildTemplate(
			requireGuildId(context, itemIndex),
			templateCode(context, itemIndex),
		),
	}),
});

const updateTemplate = restOperation({
	value: 'updateTemplate',
	name: 'Update Template',
	action: 'Update a template',
	description: 'Change the name or description of a template',
	properties: [...IN_GUILD, TEMPLATE_CODE, TEMPLATE.property],
	request: async (context, itemIndex) => ({
		method: 'PATCH',
		route: Routes.guildTemplate(
			requireGuildId(context, itemIndex),
			templateCode(context, itemIndex),
		),
		body: await TEMPLATE.read(context, itemIndex),
	}),
});

const deleteTemplate = restOperation({
	value: 'deleteTemplate',
	name: 'Delete Template',
	action: 'Delete a template',
	description: 'Delete a template of a server',
	properties: [...IN_GUILD, TEMPLATE_CODE],
	request: (context, itemIndex) => ({
		method: 'DELETE',
		route: Routes.guildTemplate(
			requireGuildId(context, itemIndex),
			templateCode(context, itemIndex),
		),
	}),
});

export const SETTINGS_OPERATIONS: OperationDefinition[] = [
	getOnboarding,
	updateOnboarding,
	getWelcomeScreen,
	updateWelcomeScreen,
	getPruneCount,
	prune,
	getManyTemplates,
	createTemplate,
	syncTemplate,
	updateTemplate,
	deleteTemplate,
];
