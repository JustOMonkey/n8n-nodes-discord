import { AuditLogEvent, ChannelType, GatewayDispatchEvents, GatewayIntentBits } from 'discord.js';
import type { IDisplayOptions, INodeProperties, INodePropertyOptions } from 'n8n-workflow';
import { CATEGORIES, type EventCategory } from '../../shared/events/categories';
import {
	eventsInCategory,
	eventsRequiring,
	eventsWithFilter,
	type EventDefinition,
	type FilterKey,
} from '../../shared/events/catalog';
import { messageProperties } from '../../shared/builders/message/description';
import { modalProperties } from '../../shared/builders/modal/description';
import { commandProperties } from '../../shared/commands/description';
import {
	COMMAND_EVENTS,
	COMPONENT_EVENTS,
	INTERACTION_EVENTS,
} from '../../shared/interactions/payload';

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

/** Message › Created → "On message created", shown in the triggers list of the nodes panel. */
function actionLabel(categoryName: string, definition: EventDefinition): string {
	const label = definition.displayName.replace(' (derived)', '');
	return `On ${categoryName.toLowerCase()} ${label.toLowerCase()}`;
}

const CATEGORY_OPTIONS: INodePropertyOptions[] = CATEGORIES.map((category) => ({
	name: category.name,
	value: category.value,
	description: category.description,
}))
	.sort((a, b) => a.name.localeCompare(b.name));

function eventOptions(category: EventCategory, categoryName: string): INodePropertyOptions[] {
	return eventsInCategory(category)
		.map((definition) => ({
			name: definition.displayName,
			value: definition.name,
			action: actionLabel(categoryName, definition),
			description: definition.description,
		}))
		.sort((a, b) => a.name.localeCompare(b.name));
}

/** One `event` parameter per category, like the operations of each resource in the action node. */
const EVENT_PROPERTIES: INodeProperties[] = CATEGORIES.map((category) => {
	const options = eventOptions(category.value, category.name);
	// The default is the first event of the category, which the linter cannot read from a call.
	// eslint-disable-next-line n8n-nodes-base/node-param-default-missing
	return {
		displayName: 'Event',
		name: 'event',
		type: 'options',
		noDataExpression: true,
		required: true,
		default: category.value === 'message' ? 'messageCreate' : String(options[0].value),
		options,
		displayOptions: { show: { category: [category.value] } },
	};
});

const GATEWAY_TYPE_OPTIONS: INodePropertyOptions[] = Object.values(GatewayDispatchEvents)
	.sort()
	.map((type) => ({ name: type, value: type }));

const INTENT_NOTICE_SUFFIX =
	'(tick it in the credential and in the Discord Developer Portal → Bot → Privileged Gateway Intents)';

const INTERACTION_EVENT_NAMES: string[] = [...INTERACTION_EVENTS];
const ON_INTERACTION = { event: INTERACTION_EVENT_NAMES };
const ON_COMPONENT = { event: [...COMPONENT_EVENTS] as string[] };
const ON_COMMAND = { event: [...COMMAND_EVENTS] as string[] };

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
		description: 'Opens the modal defined below (buttons, select menus and commands)',
	},
	{
		name: 'Workflow Responds',
		value: 'workflow',
		description:
			'The workflow answers with the Interaction actions; deferred automatically after the delay set in Options',
	},
];

const COMMAND_ACK_OPTIONS: INodePropertyOptions[] = ACK_OPTIONS.filter(
	(option) => option.value !== 'deferUpdate',
);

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
		displayOptions: { show: ON_COMPONENT },
	},
	{
		displayName: 'Acknowledge',
		name: 'ack',
		type: 'options',
		noDataExpression: true,
		options: COMMAND_ACK_OPTIONS,
		default: 'deferReply',
		description: 'How the bot answers Discord within 3 seconds, before the workflow runs',
		displayOptions: { show: ON_COMMAND },
	},
	{
		displayName: 'Ephemeral',
		name: 'ackEphemeral',
		type: 'boolean',
		default: true,
		description: 'Whether only the user who clicked sees the answer',
		displayOptions: { show: { ...ON_COMPONENT, ack: ['deferReply', 'reply'] } },
	},
	{
		displayName: 'Ephemeral',
		name: 'ackEphemeral',
		type: 'boolean',
		default: false,
		description: 'Whether only the user of the command sees the answer',
		displayOptions: { show: { ...ON_COMMAND, ack: ['deferReply', 'reply'] } },
	},
	...messageProperties({ ...ON_INTERACTION, ack: ['reply'] }),
	...modalProperties({ event: ['buttonClick', 'selectMenu', ...COMMAND_EVENTS], ack: ['modal'] }),
	{
		displayName: 'Command Mode',
		name: 'commandMode',
		type: 'options',
		noDataExpression: true,
		options: [
			{
				name: 'Existing Command',
				value: 'existing',
				description: 'Only route a command registered elsewhere, by name',
			},
			{
				name: 'Register Command',
				value: 'register',
				description: 'Create or update the command when the workflow is activated',
			},
		],
		default: 'register',
		displayOptions: { show: ON_COMMAND },
	},
	...commandProperties({
		name: ON_COMMAND,
		definition: { ...ON_COMMAND, commandMode: ['register'] },
		slash: { event: ['slashCommand'], commandMode: ['register'] },
	}),
	{
		displayName: 'Scope',
		name: 'commandScope',
		type: 'options',
		noDataExpression: true,
		options: [
			{ name: 'Global', value: 'global', description: 'Every server, and DMs; takes a moment to appear' },
			{ name: 'Servers', value: 'guilds', description: 'Only the servers listed below; instant' },
		],
		default: 'global',
		displayOptions: { show: { ...ON_COMMAND, commandMode: ['register'] } },
	},
	{
		displayName: 'Server IDs',
		name: 'commandGuildIds',
		type: 'string',
		default: '',
		description: 'Comma-separated server IDs where the command is registered',
		displayOptions: { show: { ...ON_COMMAND, commandMode: ['register'], commandScope: ['guilds'] } },
	},
	{
		displayName: 'Delete on Deactivation',
		name: 'commandDeleteOnDeactivate',
		type: 'boolean',
		default: false,
		description:
			'Whether to delete the command from Discord when the workflow is deactivated; saving a workflow also deactivates it',
		displayOptions: { show: { ...ON_COMMAND, commandMode: ['register'] } },
	},
	{
		displayName: 'Autocomplete Output',
		name: 'autocompleteOutput',
		type: 'boolean',
		default: false,
		description:
			'Whether autocomplete options without static suggestions are sent to an extra Autocomplete output; answer them with Interaction → Autocomplete Choices',
		displayOptions: { show: { event: ['slashCommand'] } },
	},
];

interface InteractionOutputParameters {
	event?: unknown;
	routing?: unknown;
	fallback?: unknown;
	autocompleteOutput?: unknown;
	rules?: { rule?: Array<{ outputName?: unknown }> };
}

/**
 * Outputs of the trigger: one per rule (plus Fallback) for routed interaction events, and an
 * Autocomplete output for slash commands that ask for one.
 * n8n evaluates this function from its source text, so it must not use anything outside it.
 */
export function interactionOutputs(
	parameters: InteractionOutputParameters,
): Array<{ type: 'main'; displayName?: string }> {
	const components = ['buttonClick', 'selectMenu', 'modalSubmit'];
	const commands = ['slashCommand', 'userCommand', 'messageCommand'];
	const event = String(parameters.event);
	if (components.indexOf(event) === -1 && commands.indexOf(event) === -1) {
		return [{ type: 'main' }];
	}
	const autocomplete = event === 'slashCommand' && parameters.autocompleteOutput === true;
	const outputs: Array<{ type: 'main'; displayName?: string }> = [];
	if (parameters.routing === 'rules') {
		const rules = (parameters.rules && parameters.rules.rule) || [];
		rules.forEach((rule, index) => {
			outputs.push({
				type: 'main',
				displayName:
					typeof rule.outputName === 'string' && rule.outputName.trim() !== ''
						? rule.outputName.trim()
						: 'Rule ' + (index + 1),
			});
		});
		if (parameters.fallback === true) {
			outputs.push({ type: 'main', displayName: 'Fallback' });
		}
	}
	if (outputs.length === 0) {
		outputs.push(autocomplete ? { type: 'main', displayName: 'Command' } : { type: 'main' });
	}
	if (autocomplete) {
		outputs.push({ type: 'main', displayName: 'Autocomplete' });
	}
	return outputs;
}

export const triggerProperties: INodeProperties[] = [
	{
		displayName: 'Category',
		name: 'category',
		type: 'options',
		noDataExpression: true,
		options: CATEGORY_OPTIONS,
		default: 'message',
		description: 'Kind of Discord event; the events of Discord gateway are grouped as in its documentation',
	},
	...EVENT_PROPERTIES,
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
