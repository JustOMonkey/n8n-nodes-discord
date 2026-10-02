import { ChannelType } from 'discord.js';
import type { IDisplayOptions, INodeProperties } from 'n8n-workflow';

type Show = IDisplayOptions['show'];

export interface CommandShow {
	/** The command name (every mode, every kind). */
	name: Show;
	/** The rest of the definition (not shown when an existing command is only routed). */
	definition: Show;
	/** The description and the options (slash commands only). */
	slash: Show;
}

const OPTION_KINDS = [
	{ name: 'Attachment', value: 'attachment' },
	{ name: 'Boolean', value: 'boolean' },
	{ name: 'Channel', value: 'channel' },
	{ name: 'Integer', value: 'integer' },
	{ name: 'Mentionable', value: 'mentionable' },
	{ name: 'Number', value: 'number' },
	{ name: 'Role', value: 'role' },
	{ name: 'String', value: 'string' },
	{ name: 'User', value: 'user' },
];

const CHANNEL_TYPE_OPTIONS = [
	{ name: 'Announcement', value: ChannelType.GuildAnnouncement },
	{ name: 'Category', value: ChannelType.GuildCategory },
	{ name: 'Forum', value: ChannelType.GuildForum },
	{ name: 'Media', value: ChannelType.GuildMedia },
	{ name: 'Stage', value: ChannelType.GuildStageVoice },
	{ name: 'Text', value: ChannelType.GuildText },
	{ name: 'Thread (Announcement)', value: ChannelType.AnnouncementThread },
	{ name: 'Thread (Private)', value: ChannelType.PrivateThread },
	{ name: 'Thread (Public)', value: ChannelType.PublicThread },
	{ name: 'Voice', value: ChannelType.GuildVoice },
];

const NAME_VALUE_PAIR: INodeProperties[] = [
	{ displayName: 'Name', name: 'name', type: 'string', default: '' },
	{ displayName: 'Value', name: 'value', type: 'string', default: '' },
];

const OPTION_VALUES: INodeProperties[] = [
	{ displayName: 'Type', name: 'kind', type: 'options', options: OPTION_KINDS, default: 'string' },
	{
		displayName: 'Name',
		name: 'name',
		type: 'string',
		default: '',
		description: 'Lowercase letters, digits, "-" and "_" only',
	},
	{ displayName: 'Description', name: 'description', type: 'string', default: '' },
	{
		displayName: 'Required',
		name: 'required',
		type: 'boolean',
		default: false,
		description: 'Whether the user must fill the option; required options come first',
	},
	{
		displayName: 'Limits',
		name: 'limits',
		type: 'collection',
		placeholder: 'Add Limit',
		default: {},
		displayOptions: { show: { kind: ['string', 'integer', 'number'] } },
		options: [
			{ displayName: 'Max Length', name: 'maxLength', type: 'number', default: 100 },
			{ displayName: 'Max Value', name: 'maxValue', type: 'number', default: 100 },
			{ displayName: 'Min Length', name: 'minLength', type: 'number', default: 0 },
			{ displayName: 'Min Value', name: 'minValue', type: 'number', default: 0 },
		],
	},
	{
		displayName: 'Channel Types',
		name: 'channelTypes',
		type: 'multiOptions',
		options: CHANNEL_TYPE_OPTIONS,
		default: [],
		displayOptions: { show: { kind: ['channel'] } },
	},
	{
		displayName: 'Choices',
		name: 'choices',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		placeholder: 'Add Choice',
		default: {},
		description: 'Fixed list the user picks from; not with Autocomplete',
		displayOptions: { show: { kind: ['string', 'integer', 'number'], autocomplete: [false] } },
		options: [{ displayName: 'Choice', name: 'choice', values: NAME_VALUE_PAIR }],
	},
	{
		displayName: 'Autocomplete',
		name: 'autocomplete',
		type: 'boolean',
		default: false,
		description: 'Whether suggestions appear while the user types',
		displayOptions: { show: { kind: ['string', 'integer', 'number'] } },
	},
	{
		displayName: 'Suggestions',
		name: 'suggestions',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		placeholder: 'Add Suggestion',
		default: {},
		description:
			'Filtered by the bot as the user types; leave empty to let the workflow answer through the Autocomplete output',
		displayOptions: { show: { kind: ['string', 'integer', 'number'], autocomplete: [true] } },
		options: [{ displayName: 'Suggestion', name: 'suggestion', values: NAME_VALUE_PAIR }],
	},
];

const OPTIONS_COLLECTION: INodeProperties = {
	displayName: 'Options',
	name: 'options',
	type: 'fixedCollection',
	typeOptions: { multipleValues: true, sortable: true },
	placeholder: 'Add Option',
	default: {},
	options: [{ displayName: 'Option', name: 'option', values: OPTION_VALUES }],
};

const NAME_AND_DESCRIPTION: INodeProperties[] = [
	{
		displayName: 'Name',
		name: 'name',
		type: 'string',
		default: '',
		description: 'Lowercase letters, digits, "-" and "_" only',
	},
	{ displayName: 'Description', name: 'description', type: 'string', default: '' },
];

const ENTRY_VALUES: INodeProperties[] = [
	{
		displayName: 'Type',
		name: 'entryType',
		type: 'options',
		options: [
			{ name: 'Subcommand', value: 'subcommand', description: '/command subcommand' },
			{
				name: 'Subcommand Group',
				value: 'group',
				description: '/command group subcommand',
			},
		],
		default: 'subcommand',
	},
	...NAME_AND_DESCRIPTION,
	{
		...OPTIONS_COLLECTION,
		displayOptions: { show: { entryType: ['subcommand'] } },
	},
	{
		displayName: 'Subcommands',
		name: 'subcommands',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true, sortable: true },
		placeholder: 'Add Subcommand',
		default: {},
		description: 'A group needs at least one subcommand',
		displayOptions: { show: { entryType: ['group'] } },
		options: [
			{
				displayName: 'Subcommand',
				name: 'subcommand',
				values: [...NAME_AND_DESCRIPTION, OPTIONS_COLLECTION],
			},
		],
	},
];

function showing(property: INodeProperties, show: Show, extra: Show = {}): INodeProperties {
	return { ...property, displayOptions: { show: { ...show, ...extra } } };
}

export function commandProperties(show: CommandShow): INodeProperties[] {
	return [
		showing(
			{
				displayName: 'Command Name',
				name: 'commandName',
				type: 'string',
				required: true,
				default: '',
				description:
					'Slash commands: lowercase letters, digits, "-" and "_" (max 32); context menu commands: any text (max 32)',
			},
			show.name,
		),
		showing(
			{
				displayName: 'Command Description',
				name: 'commandDescription',
				type: 'string',
				default: '',
				description: 'Shown in Discord under the command name (1 to 100 characters)',
			},
			show.slash,
		),
		showing(
			{
				displayName: 'Options Mode',
				name: 'commandOptionsMode',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Editor',
						value: 'ui',
						description: 'Flat options, or subcommands and groups with Advanced Mode',
					},
					{
						name: 'JSON',
						value: 'json',
						description: 'Raw Discord option objects, for anything the editor cannot express',
					},
				],
				default: 'ui',
			},
			show.slash,
		),
		showing(
			{
				displayName: 'Advanced Mode',
				name: 'commandAdvancedMode',
				type: 'boolean',
				default: false,
				description:
					'Whether to build the command from subcommands and subcommand groups instead of flat options',
			},
			show.slash,
			{ commandOptionsMode: ['ui'] },
		),
		showing(
			{
				displayName: 'Entries',
				name: 'commandEntries',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true, sortable: true },
				placeholder: 'Add Subcommand or Group',
				default: {},
				description: 'Subcommands and groups can be mixed at this level',
				options: [{ displayName: 'Entry', name: 'entry', values: ENTRY_VALUES }],
			},
			show.slash,
			{ commandOptionsMode: ['ui'], commandAdvancedMode: [true] },
		),
		showing(
			{
				displayName: 'Options',
				name: 'commandOptions',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true, sortable: true },
				placeholder: 'Add Option',
				default: {},
				options: [{ displayName: 'Option', name: 'option', values: OPTION_VALUES }],
			},
			show.slash,
			{ commandOptionsMode: ['ui'], commandAdvancedMode: [false] },
		),
		showing(
			{
				displayName: 'Options (JSON)',
				name: 'commandOptionsJson',
				type: 'json',
				default: '[\n  {\n    "type": 1,\n    "name": "get",\n    "description": "Read a value"\n  }\n]',
				description:
					'Array of Discord application command options; add "n8n_suggestions" to an autocomplete option for static suggestions',
			},
			show.slash,
			{ commandOptionsMode: ['json'] },
		),
		showing(
			{
				displayName: 'Advanced',
				name: 'commandAdvanced',
				type: 'collection',
				placeholder: 'Add Setting',
				default: {},
				options: [
					{
						displayName: 'Contexts',
						name: 'contexts',
						type: 'multiOptions',
						options: [
							{ name: 'Bot DM', value: 1 },
							{ name: 'Private Channel', value: 2 },
							{ name: 'Server', value: 0 },
						],
						default: [],
						description: 'Where the command can be used; empty keeps Discord’s default',
					},
					{
						displayName: 'Default Member Permissions',
						name: 'defaultMemberPermissions',
						type: 'string',
						default: '',
						description:
							'Permission bit field a member needs to see the command, e.g. 8192 for Manage Messages; empty means everyone',
					},
					{
						displayName: 'Description Localizations',
						name: 'descriptionLocalizations',
						type: 'json',
						default: '{}',
						description: 'Object of locale to description, e.g. {"fr": "…"}',
					},
					{
						displayName: 'Installation Types',
						name: 'integrationTypes',
						type: 'multiOptions',
						options: [
							{ name: 'Server Install', value: 0 },
							{ name: 'User Install', value: 1 },
						],
						default: [],
						description: 'How the app must be installed for the command to exist',
					},
					{
						displayName: 'Name Localizations',
						name: 'nameLocalizations',
						type: 'json',
						default: '{}',
						description: 'Object of locale to name, e.g. {"fr": "…"}',
					},
					{
						displayName: 'NSFW',
						name: 'nsfw',
						type: 'boolean',
						default: false,
						description: 'Whether the command is age-restricted',
					},
				],
			},
			show.definition,
		),
	];
}
