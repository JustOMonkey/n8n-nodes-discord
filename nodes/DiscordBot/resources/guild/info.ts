import { RouteBases, Routes } from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { parseSnowflake } from '../../../../shared/api/resolvers';
import { record } from '../../../../shared/builders/params';
import { getString, isJsonObject, type JsonObject } from '../../../../shared/events/json';
import { guildLocator, requireGuildId } from '../../locators';
import { fieldsSpec, idField, plain } from '../../rest/fields';
import { listOperation, restOperation } from '../../rest/operation';
import type { OperationDefinition } from '../../types';

const AUDIT_PAGE = 100;
const IN_GUILD: INodeProperties[] = [guildLocator(true)];

const WIDGET = fieldsSpec('updateFields', 'Update Fields', [
	plain({ displayName: 'Enabled', name: 'enabled', type: 'boolean', default: true }, 'enabled'),
	idField(
		'channelId',
		'Invite Channel ID',
		'channel_id',
		'Channel the widget invites to; empty removes it',
	),
]);

const getAuditLog = listOperation({
	value: 'getAuditLog',
	name: 'Get Audit Log',
	action: 'Get the audit log',
	description: 'Read the audit log of a server, newest first',
	properties: [
		...IN_GUILD,
		{
			displayName: 'Filters',
			name: 'filters',
			type: 'collection',
			placeholder: 'Add Filter',
			default: {},
			options: [
				{
					displayName: 'Action Type',
					name: 'actionType',
					type: 'number',
					default: 22,
					description: 'Numeric audit log event, e.g. 22 for a member ban',
				},
				{
					displayName: 'User ID',
					name: 'userId',
					type: 'string',
					default: '',
					description: 'Only the entries made by this user',
				},
			],
		},
	],
	pageSize: AUDIT_PAGE,
	page: (context, itemIndex, cursor, size) => {
		const filters = record(context.getNodeParameter('filters', itemIndex, {}));
		const userId = String(filters.userId ?? '').trim();
		return {
			method: 'GET',
			route: Routes.guildAuditLog(requireGuildId(context, itemIndex)),
			query: {
				limit: size,
				before: cursor,
				user_id: userId === '' ? undefined : parseSnowflake(userId, 'User ID'),
				action_type: filters.actionType === undefined ? undefined : Number(filters.actionType),
			},
		};
	},
	pick: (response) => (isJsonObject(response) ? response.audit_log_entries : []),
	nextCursor: (page: JsonObject[]) => getString(page[page.length - 1], 'id'),
});

const getManyIntegrations = restOperation({
	value: 'getManyIntegrations',
	name: 'Get Many Integrations',
	action: 'Get many integrations',
	description: 'List the integrations of a server',
	properties: IN_GUILD,
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildIntegrations(requireGuildId(context, itemIndex)),
	}),
});

const deleteIntegration = restOperation({
	value: 'deleteIntegration',
	name: 'Delete Integration',
	action: 'Delete an integration',
	description: 'Remove an integration (and its bot or webhooks) from a server',
	audit: true,
	properties: [
		...IN_GUILD,
		{
			displayName: 'Integration ID',
			name: 'integrationId',
			type: 'string',
			required: true,
			default: '',
		},
	],
	request: (context, itemIndex) => {
		const id = parseSnowflake(
			String(context.getNodeParameter('integrationId', itemIndex, '')),
			'Integration ID',
		);
		return {
			method: 'DELETE',
			route: Routes.guildIntegration(requireGuildId(context, itemIndex), id),
			ids: { id },
		};
	},
});

const getVanityUrl = restOperation({
	value: 'getVanityUrl',
	name: 'Get Vanity URL',
	action: 'Get the vanity URL',
	description: 'Get the custom invite code of a server and its use count',
	properties: IN_GUILD,
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildVanityUrl(requireGuildId(context, itemIndex)),
	}),
});

const getVoiceRegions = restOperation({
	value: 'getVoiceRegions',
	name: 'Get Voice Regions',
	action: 'Get the voice regions',
	description: 'List the voice regions the server can use',
	properties: IN_GUILD,
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildVoiceRegions(requireGuildId(context, itemIndex)),
	}),
});

const getWidgetSettings = restOperation({
	value: 'getWidgetSettings',
	name: 'Get Widget Settings',
	action: 'Get the widget settings',
	description: 'Check whether the widget is enabled and which channel it invites to',
	properties: IN_GUILD,
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildWidgetSettings(requireGuildId(context, itemIndex)),
	}),
});

const updateWidget = restOperation({
	value: 'updateWidget',
	name: 'Update Widget',
	action: 'Update the widget',
	description: 'Enable or disable the widget and pick its invite channel',
	audit: true,
	properties: [...IN_GUILD, WIDGET.property],
	request: async (context, itemIndex) => ({
		method: 'PATCH',
		route: Routes.guildWidgetSettings(requireGuildId(context, itemIndex)),
		body: await WIDGET.read(context, itemIndex),
	}),
});

const getWidget = restOperation({
	value: 'getWidget',
	name: 'Get Widget',
	action: 'Get the widget',
	description: 'Get the public widget data of a server (it must be enabled)',
	properties: IN_GUILD,
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildWidgetJSON(requireGuildId(context, itemIndex)),
	}),
});

const getWidgetImage: OperationDefinition = {
	value: 'getWidgetImage',
	name: 'Get Widget Image',
	action: 'Get the widget image URL',
	description: 'Build the URL of the widget image; nothing is sent to Discord',
	needsCredentials: false,
	properties: [
		...IN_GUILD,
		{
			displayName: 'Style',
			name: 'style',
			type: 'options',
			options: [
				{ name: 'Banner 1', value: 'banner1' },
				{ name: 'Banner 2', value: 'banner2' },
				{ name: 'Banner 3', value: 'banner3' },
				{ name: 'Banner 4', value: 'banner4' },
				{ name: 'Shield', value: 'shield' },
			],
			default: 'shield',
		},
	],
	execute: (context, itemIndex) => {
		const style = String(context.getNodeParameter('style', itemIndex, 'shield'));
		const route = Routes.guildWidgetImage(requireGuildId(context, itemIndex));
		return Promise.resolve({ json: { url: `${RouteBases.api}${route}?style=${style}` } });
	},
};

export const INFO_OPERATIONS: OperationDefinition[] = [
	getAuditLog,
	getManyIntegrations,
	deleteIntegration,
	getVanityUrl,
	getVoiceRegions,
	getWidgetSettings,
	updateWidget,
	getWidget,
	getWidgetImage,
];
