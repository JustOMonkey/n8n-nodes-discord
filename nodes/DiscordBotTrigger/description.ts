import { AuditLogEvent, ChannelType, GatewayDispatchEvents, GatewayIntentBits } from 'discord.js';
import type { IDisplayOptions, INodeProperties, INodePropertyOptions } from 'n8n-workflow';
import {
	EVENT_CATALOG,
	eventsRequiring,
	eventsWithFilter,
	type FilterKey,
} from '../../shared/events/catalog';
import { messageProperties } from '../../shared/builders/message/description';
import { modalProperties } from '../../shared/builders/modal/description';
import { INTERACTION_EVENTS } from '../../shared/interactions/payload';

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

const INTERACTION_EVENT_NAMES: string[] = [...INTERACTION_EVENTS];
const ON_INTERACTION = { event: INTERACTION_EVENT_NAMES };

const ACK_OPTIONS: INodePropertyOptions[] = [
	{
		name: 'Defer Reply',
		value: 'deferReply',
		description: 'Shows "is thinking…"; answer later with Interaction → Edit Reply',
	},
	{
		name: 'Defer Update',
		value: 'deferUpdate',
		description: 'Silent; the clicked message can be edited later',
	},
	{ name: 'Reply', value: 'reply', description: 'Sends the message defined below' },
	{
		name: 'Show Modal',
		value: 'modal',
		description: 'Opens the modal defined below (buttons and select menus only)',
	},
	{
		name: 'Workflow Responds',
		value: 'workflow',
		description:
			'The workflow answers with the Interaction actions; deferred automatically after the delay set in Options',
	},
];

const ACK_OVERRIDE_OPTIONS: INodePropertyOptions[] = [
	{ name: 'Defer Reply', value: 'deferReply' },
	{ name: 'Defer Reply (Ephemeral)', value: 'deferReplyEphemeral' },
	{ name: 'Defer Update', value: 'deferUpdate' },
	{ name: 'Same as Acknowledge Below', value: 'default' },
	{ name: 'Workflow Responds', value: 'workflow' },
];

const INTERACTION_PROPERTIES: INodeProperties[] = [
	{
		displayName: 'Routing',
		name: 'routing',
		type: 'options',
		noDataExpression: true,
		options: [
			{
				name: 'Rules',
				value: 'rules',
				description: 'One output per custom ID rule, e.g. Yes and No',
			},
			{
				name: 'Single Output',
				value: 'single',
				description: 'Every interaction of the event goes to one output',
			},
		],
		default: 'single',
		displayOptions: { show: ON_INTERACTION },
	},
	{
		displayName: 'Rules',
		name: 'rules',
		placeholder: 'Add Rule',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true, sortable: true },
		default: {},
		displayOptions: { show: { ...ON_INTERACTION, routing: ['rules'] } },
		options: [
			{
				displayName: 'Rule',
				name: 'rule',
				values: [
					{
						displayName: 'Output Name',
						name: 'outputName',
						type: 'string',
						default: '',
						description: 'Name of the output, e.g. Yes',
					},
					{
						displayName: 'Custom ID',
						name: 'operator',
						type: 'options',
						options: [
							{ name: 'Equals', value: 'equals' },
							{
								name: 'Matches Regular Expression',
								value: 'regex',
								description: 'Named groups become parameters of the item',
							},
							{
								name: 'Matches Template',
								value: 'template',
								description:
									'Parts in braces, such as vote:{choice}, become parameters of the item',
							},
							{ name: 'Starts With', value: 'startsWith' },
						],
						default: 'equals',
					},
					{
						displayName: 'Value',
						name: 'value',
						type: 'string',
						default: '',
						placeholder: 'vote:yes',
					},
					{
						displayName: 'Acknowledge',
						name: 'ack',
						type: 'options',
						options: ACK_OVERRIDE_OPTIONS,
						default: 'default',
					},
				],
			},
		],
	},
	{
		displayName: 'Fallback Output',
		name: 'fallback',
		type: 'boolean',
		default: false,
		description: 'Whether interactions matching no rule go to an extra "Fallback" output',
		displayOptions: { show: { ...ON_INTERACTION, routing: ['rules'] } },
	},
	{
		displayName: 'Acknowledge',
		name: 'ack',
		type: 'options',
		noDataExpression: true,
		options: ACK_OPTIONS,
		default: 'deferUpdate',
		description: 'How the bot answers Discord within 3 seconds, before the workflow runs',
		displayOptions: { show: ON_INTERACTION },
	},
	{
		displayName: 'Ephemeral',
		name: 'ackEphemeral',
		type: 'boolean',
		default: true,
		description: 'Whether only the user who clicked sees the answer',
		displayOptions: { show: { ...ON_INTERACTION, ack: ['deferReply', 'reply'] } },
	},
	...messageProperties({ ...ON_INTERACTION, ack: ['reply'] }),
	...modalProperties({ event: ['buttonClick', 'selectMenu'], ack: ['modal'] }),
];

interface InteractionOutputParameters {
	event?: unknown;
	routing?: unknown;
	fallback?: unknown;
	rules?: { rule?: Array<{ outputName?: unknown }> };
}

/**
 * Outputs of the trigger: one per rule (plus Fallback) for routed interaction events.
 * n8n evaluates this function from its source text, so it must not use anything outside it.
 */
export function interactionOutputs(
	parameters: InteractionOutputParameters,
): Array<{ type: 'main'; displayName?: string }> {
	const interactionEvents = ['buttonClick', 'selectMenu', 'modalSubmit'];
	if (
		interactionEvents.indexOf(String(parameters.event)) === -1 ||
		parameters.routing !== 'rules'
	) {
		return [{ type: 'main' }];
	}
	const rules = (parameters.rules && parameters.rules.rule) || [];
	const outputs: Array<{ type: 'main'; displayName: string }> = rules.map((rule, index) => ({
		type: 'main',
		displayName:
			typeof rule.outputName === 'string' && rule.outputName.trim() !== ''
				? rule.outputName.trim()
				: 'Rule ' + (index + 1),
	}));
	if (parameters.fallback === true) {
		outputs.push({ type: 'main', displayName: 'Fallback' });
	}
	return outputs.length > 0 ? outputs : [{ type: 'main' }];
}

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
	...INTERACTION_PROPERTIES,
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
				displayName: 'Auto Defer After (Ms)',
				name: 'autoDeferMs',
				type: 'number',
				typeOptions: { minValue: 500, maxValue: 2900 },
				default: 2500,
				description:
					'With Workflow Responds, delay after which the bot defers if the workflow has not answered (Discord allows 3 seconds)',
				displayOptions: { show: { '/event': INTERACTION_EVENT_NAMES } },
			},
			{
				displayName: 'Auto Defer Type',
				name: 'autoDeferType',
				type: 'options',
				options: [
					{ name: 'Defer Reply', value: 'deferReply' },
					{ name: 'Defer Reply (Ephemeral)', value: 'deferReplyEphemeral' },
					{ name: 'Defer Update', value: 'deferUpdate' },
				],
				default: 'deferUpdate',
				displayOptions: { show: { '/event': INTERACTION_EVENT_NAMES } },
			},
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
			{
				displayName: 'Not Allowed Reply',
				name: 'notAllowedReply',
				type: 'string',
				default: '',
				description:
					'Private answer to users excluded by the user or role filters; empty sends nothing',
				displayOptions: { show: { '/event': INTERACTION_EVENT_NAMES } },
			},
		],
	},
];
