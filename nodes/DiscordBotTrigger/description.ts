import { AuditLogEvent, ChannelType, GatewayDispatchEvents, GatewayIntentBits } from 'discord.js';
import type { IDisplayOptions, INodeProperties, INodePropertyOptions } from 'n8n-workflow';
import {
	EVENT_CATALOG,
	eventsRequiring,
	eventsWithFilter,
	type FilterKey,
} from '../../shared/events/catalog';

const MESSAGE_PAYLOAD_EVENTS = [
	'messageCreate',
	'messageUpdate',
	'messageMentionsBot',
	'dmReceived',
];

function showFor(key: FilterKey): IDisplayOptions {
	return { show: { '/event': eventsWithFilter(key) } };
}

function humanize(identifier: string): string {
	return identifier.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
}

/** Options of a numeric enum, keeping the first name of aliased values. */
function numericEnumOptions(enumObject: object): INodePropertyOptions[] {
	const seen = new Set<number>();
	const options: INodePropertyOptions[] = [];
	for (const [key, value] of Object.entries(enumObject)) {
		if (typeof value !== 'number' || seen.has(value)) {
			continue;
		}
		seen.add(value);
		options.push({ name: humanize(key), value });
	}
	return options.sort((a, b) => a.name.localeCompare(b.name));
}

/** "Message: Created" → "On message created", shown in the triggers list of the nodes panel. */
function actionLabel(displayName: string): string {
	return `On ${displayName.replace(':', '').toLowerCase()}`;
}

const EVENT_OPTIONS: INodePropertyOptions[] = [...EVENT_CATALOG]
	.sort((a, b) => a.displayName.localeCompare(b.displayName))
	.map((definition) => ({
		name: definition.displayName,
		value: definition.name,
		action: actionLabel(definition.displayName),
		description: definition.description,
	}));

const GATEWAY_TYPE_OPTIONS: INodePropertyOptions[] = Object.values(GatewayDispatchEvents)
	.sort()
	.map((type) => ({ name: type, value: type }));

const CONNECTION_STATUS_OPTIONS: INodePropertyOptions[] = [
	{ name: 'Disconnected', value: 'disconnected' },
	{ name: 'Error', value: 'error' },
	{ name: 'Invalidated', value: 'invalidated' },
	{ name: 'Ready', value: 'ready' },
	{ name: 'Reconnecting', value: 'reconnecting' },
	{ name: 'Resumed', value: 'resumed' },
	{ name: 'Warning', value: 'warning' },
];

const INTENT_NOTICE_SUFFIX =
	'(tick it in the credential and in the Discord Developer Portal → Bot → Privileged Gateway Intents)';

export const triggerProperties: INodeProperties[] = [
	{
		displayName: 'Event',
		name: 'event',
		type: 'options',
		noDataExpression: true,
		required: true,
		default: 'messageCreate',
		options: EVENT_OPTIONS,
	},
	{
		displayName: `This event needs the Server Members intent ${INTENT_NOTICE_SUFFIX}`,
		name: 'membersIntentNotice',
		type: 'notice',
		default: '',
		displayOptions: { show: { event: eventsRequiring(GatewayIntentBits.GuildMembers) } },
	},
	{
		displayName: `This event needs the Presence intent ${INTENT_NOTICE_SUFFIX}`,
		name: 'presenceIntentNotice',
		type: 'notice',
		default: '',
		displayOptions: { show: { event: eventsRequiring(GatewayIntentBits.GuildPresences) } },
	},
	{
		displayName:
			'Without the Message Content intent, content, embeds, attachments and components are empty in server messages that do not mention the bot',
		name: 'contentIntentNotice',
		type: 'notice',
		default: '',
		displayOptions: { show: { event: eventsWithFilter('content') } },
	},
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		options: [
			{
				displayName: 'Audit Log Action Types',
				name: 'auditActionTypes',
				type: 'multiOptions',
				options: numericEnumOptions(AuditLogEvent),
				default: [],
				displayOptions: showFor('auditAction'),
			},
			{
				displayName: 'Case Sensitive',
				name: 'contentCaseSensitive',
				type: 'boolean',
				default: false,
				description: 'Whether the content match is case sensitive',
				displayOptions: showFor('content'),
			},
			{
				displayName: 'Channel IDs',
				name: 'channelIds',
				type: 'string',
				default: '',
				description:
					'Comma-separated channel, thread or category IDs; threads and channels inside them match too',
				displayOptions: showFor('channel'),
			},
			{
				displayName: 'Channel Types',
				name: 'channelTypes',
				type: 'multiOptions',
				options: numericEnumOptions(ChannelType),
				default: [],
				displayOptions: showFor('channelType'),
			},
			{
				displayName: 'Connection Statuses',
				name: 'connectionStatuses',
				type: 'multiOptions',
				options: CONNECTION_STATUS_OPTIONS,
				default: [],
				displayOptions: showFor('connectionStatus'),
			},
			{
				displayName: 'Content',
				name: 'contentValue',
				type: 'string',
				default: '',
				description: 'Text or regular expression the message content must match',
				displayOptions: showFor('content'),
			},
			{
				displayName: 'Content Match',
				name: 'contentMode',
				type: 'options',
				options: [
					{ name: 'Contains', value: 'contains' },
					{ name: 'Equals', value: 'equals' },
					{ name: 'Regular Expression', value: 'regex' },
					{ name: 'Starts With', value: 'startsWith' },
				],
				default: 'contains',
				displayOptions: showFor('content'),
			},
			{
				displayName: 'Emojis',
				name: 'emojis',
				type: 'string',
				default: '',
				description: 'Comma-separated unicode emojis, custom emoji names or custom emoji IDs',
				displayOptions: showFor('emoji'),
			},
			{
				displayName: 'Exclude Role IDs',
				name: 'excludeRoleIds',
				type: 'string',
				default: '',
				description: 'Comma-separated role IDs whose members are ignored',
				displayOptions: showFor('role'),
			},
			{
				displayName: 'Exclude User IDs',
				name: 'excludeUserIds',
				type: 'string',
				default: '',
				description: 'Comma-separated user IDs to ignore',
				displayOptions: showFor('user'),
			},
			{
				displayName: 'Gateway Event Types',
				name: 'gatewayTypes',
				type: 'multiOptions',
				options: GATEWAY_TYPE_OPTIONS,
				default: [],
				displayOptions: showFor('gatewayType'),
			},
			{
				displayName: 'Ignore Bots',
				name: 'ignoreBots',
				type: 'boolean',
				default: false,
				description: 'Whether to skip events caused by other bots',
				displayOptions: showFor('ignoreBots'),
			},
			{
				displayName: 'Ignore System Messages',
				name: 'ignoreSystem',
				type: 'boolean',
				default: false,
				description: 'Whether to skip join, boost, pin and other system messages',
				displayOptions: showFor('ignoreSystem'),
			},
			{
				displayName: 'Ignore Webhooks',
				name: 'ignoreWebhooks',
				type: 'boolean',
				default: false,
				description: 'Whether to skip messages sent by webhooks',
				displayOptions: showFor('ignoreWebhooks'),
			},
			{
				displayName: 'Must Have Attachments',
				name: 'hasAttachments',
				type: 'boolean',
				default: false,
				description: 'Whether to keep only messages with at least one attachment',
				displayOptions: showFor('hasAttachments'),
			},
			{
				displayName: 'Must Mention Bot',
				name: 'mentionsBot',
				type: 'boolean',
				default: false,
				description: 'Whether to keep only messages mentioning the bot',
				displayOptions: showFor('mentionsBot'),
			},
			{
				displayName: 'Role IDs',
				name: 'roleIds',
				type: 'string',
				default: '',
				description: 'Comma-separated role IDs; the member must have at least one of them',
				displayOptions: showFor('role'),
			},
			{
				displayName: 'Server IDs',
				name: 'guildIds',
				type: 'string',
				default: '',
				description:
					'Comma-separated server IDs (Discord Developer Mode → right-click the server → Copy Server ID)',
				displayOptions: showFor('guild'),
			},
			{
				displayName: 'User IDs',
				name: 'userIds',
				type: 'string',
				default: '',
				description: 'Comma-separated user IDs to keep',
				displayOptions: showFor('user'),
			},
			{
				displayName: 'Where',
				name: 'scope',
				type: 'options',
				options: [
					{ name: 'Anywhere', value: 'any' },
					{ name: 'Direct Messages Only', value: 'dm' },
					{ name: 'Servers Only', value: 'guild' },
				],
				default: 'any',
				displayOptions: showFor('scope'),
			},
		],
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		options: [
			{
				displayName: 'Download Attachments',
				name: 'downloadAttachments',
				type: 'boolean',
				default: false,
				description: 'Whether to download message attachments as binary data',
				displayOptions: { show: { '/event': MESSAGE_PAYLOAD_EVENTS } },
			},
			{
				displayName: 'Ignore Own Events',
				name: 'ignoreSelf',
				type: 'boolean',
				default: true,
				description: 'Whether to skip events caused by this bot, which prevents reply loops',
			},
			{
				displayName: 'Include Raw Packet',
				name: 'includeRaw',
				type: 'boolean',
				default: false,
				description: 'Whether to add the unmodified gateway packet under "raw"',
			},
		],
	},
];
