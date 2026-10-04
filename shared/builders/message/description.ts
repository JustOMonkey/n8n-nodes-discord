import { ChannelType } from 'discord.js';
import type { IDisplayOptions, INodeProperties, INodePropertyOptions } from 'n8n-workflow';
import { withShow } from '../params';

const BUTTON_STYLE_OPTIONS: INodePropertyOptions[] = [
	{ name: 'Danger (Red)', value: 'danger' },
	{ name: 'Link', value: 'link' },
	{ name: 'Premium', value: 'premium' },
	{ name: 'Primary (Blurple)', value: 'primary' },
	{ name: 'Secondary (Grey)', value: 'secondary' },
	{ name: 'Success (Green)', value: 'success' },
];

const CHANNEL_TYPE_OPTIONS: INodePropertyOptions[] = [
	{ name: 'Announcement', value: ChannelType.GuildAnnouncement },
	{ name: 'Announcement Thread', value: ChannelType.AnnouncementThread },
	{ name: 'Category', value: ChannelType.GuildCategory },
	{ name: 'Forum', value: ChannelType.GuildForum },
	{ name: 'Media', value: ChannelType.GuildMedia },
	{ name: 'Private Thread', value: ChannelType.PrivateThread },
	{ name: 'Public Thread', value: ChannelType.PublicThread },
	{ name: 'Stage', value: ChannelType.GuildStageVoice },
	{ name: 'Text', value: ChannelType.GuildText },
	{ name: 'Voice', value: ChannelType.GuildVoice },
];

/** Fields of one button; `prefix` keeps names unique when used beside other fields. */
export function buttonFields(prefix = ''): INodeProperties[] {
	const name = (field: string): string =>
		prefix === '' ? field : `${prefix}${field[0].toUpperCase()}${field.slice(1)}`;
	const style = name('style');
	return [
		{
			displayName: 'Style',
			name: style,
			type: 'options',
			options: BUTTON_STYLE_OPTIONS,
			default: 'primary',
		},
		{ displayName: 'Label', name: name('label'), type: 'string', default: '' },
		{
			displayName: 'Emoji',
			name: name('emoji'),
			type: 'string',
			default: '',
			description: 'Unicode emoji or custom emoji as &lt;:name:ID&gt;',
		},
		{
			displayName: 'Custom ID',
			name: name('customId'),
			type: 'string',
			default: '',
			description: 'Identifies the click in the Discord Bot Trigger, e.g. vote:yes:{{ $json.id }}',
			displayOptions: { hide: { [style]: ['link', 'premium'] } },
		},
		{
			displayName: 'URL',
			name: name('url'),
			type: 'string',
			default: '',
			displayOptions: { show: { [style]: ['link'] } },
		},
		{
			displayName: 'SKU ID',
			name: name('skuId'),
			type: 'string',
			default: '',
			displayOptions: { show: { [style]: ['premium'] } },
		},
		{
			displayName: 'Disabled',
			name: name('disabled'),
			type: 'boolean',
			default: false,
			description: 'Whether the button is greyed out',
		},
	];
}

export function selectFields(): INodeProperties[] {
	return [
		{
			displayName: 'Select Type',
			name: 'selectKind',
			type: 'options',
			options: [
				{ name: 'Channel', value: 'channel' },
				{ name: 'Mentionable (Users and Roles)', value: 'mentionable' },
				{ name: 'Role', value: 'role' },
				{ name: 'String (Custom Options)', value: 'string' },
				{ name: 'User', value: 'user' },
			],
			default: 'string',
		},
		{ displayName: 'Custom ID', name: 'selectCustomId', type: 'string', default: '' },
		{ displayName: 'Placeholder', name: 'placeholder', type: 'string', default: '' },
		{
			displayName: 'Min Values',
			name: 'minValues',
			type: 'number',
			typeOptions: { minValue: 0, maxValue: 25 },
			default: 1,
		},
		{
			displayName: 'Max Values',
			name: 'maxValues',
			type: 'number',
			typeOptions: { minValue: 1, maxValue: 25 },
			default: 1,
		},
		{
			displayName: 'Options',
			name: 'options',
			type: 'fixedCollection',
			typeOptions: { multipleValues: true },
			default: {},
			displayOptions: { show: { selectKind: ['string'] } },
			options: [
				{
					displayName: 'Option',
					name: 'option',
					values: [
						{ displayName: 'Label', name: 'label', type: 'string', default: '' },
						{ displayName: 'Value', name: 'value', type: 'string', default: '' },
						{ displayName: 'Description', name: 'description', type: 'string', default: '' },
						{ displayName: 'Emoji', name: 'emoji', type: 'string', default: '' },
						{
							displayName: 'Selected by Default',
							name: 'isDefault',
							type: 'boolean',
							default: false,
							description: 'Whether the option is preselected',
						},
					],
				},
			],
		},
		{
			displayName: 'Default Values',
			name: 'defaultValues',
			type: 'string',
			default: '',
			description: 'Comma-separated IDs selected by default',
			displayOptions: { show: { selectKind: ['user', 'role', 'channel'] } },
		},
		{
			displayName: 'Channel Types',
			name: 'channelTypes',
			type: 'multiOptions',
			options: CHANNEL_TYPE_OPTIONS,
			default: [],
			displayOptions: { show: { selectKind: ['channel'] } },
		},
		{
			displayName: 'Disabled',
			name: 'selectDisabled',
			type: 'boolean',
			default: false,
			description: 'Whether the select is greyed out',
		},
	];
}

const EMBED_FIELDS: INodeProperties[] = [
	{ displayName: 'Title', name: 'title', type: 'string', default: '' },
	{
		displayName: 'Description',
		name: 'description',
		type: 'string',
		typeOptions: { rows: 3 },
		default: '',
	},
	{ displayName: 'URL', name: 'url', type: 'string', default: '' },
	{ displayName: 'Color', name: 'color', type: 'color', default: '' },
	{ displayName: 'Timestamp', name: 'timestamp', type: 'dateTime', default: '' },
	{ displayName: 'Author Name', name: 'authorName', type: 'string', default: '' },
	{ displayName: 'Author URL', name: 'authorUrl', type: 'string', default: '' },
	{ displayName: 'Author Icon URL', name: 'authorIconUrl', type: 'string', default: '' },
	{ displayName: 'Footer Text', name: 'footerText', type: 'string', default: '' },
	{ displayName: 'Footer Icon URL', name: 'footerIconUrl', type: 'string', default: '' },
	{
		displayName: 'Image URL',
		name: 'imageUrl',
		type: 'string',
		default: '',
		description: 'URL or attachment://&lt;file name&gt; of a file sent with the message',
	},
	{ displayName: 'Thumbnail URL', name: 'thumbnailUrl', type: 'string', default: '' },
	{
		displayName: 'Fields',
		name: 'fields',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		default: {},
		options: [
			{
				displayName: 'Field',
				name: 'field',
				values: [
					{ displayName: 'Name', name: 'name', type: 'string', default: '' },
					{ displayName: 'Value', name: 'value', type: 'string', default: '' },
					{
						displayName: 'Inline',
						name: 'inline',
						type: 'boolean',
						default: false,
						description: 'Whether the field sits next to the previous inline field',
					},
				],
			},
		],
	},
];

const BLOCK_TYPE_OPTIONS: INodePropertyOptions[] = [
	{ name: 'Buttons', value: 'buttons', description: 'A row of up to 5 buttons' },
	{ name: 'Container', value: 'container', description: 'A box that holds other blocks' },
	{ name: 'File', value: 'file', description: 'A file sent with this message' },
	{ name: 'Media Gallery', value: 'mediaGallery', description: 'Up to 10 images or videos' },
	{
		name: 'Section',
		value: 'section',
		description: 'Up to 3 texts with a button or thumbnail on the side',
	},
	{ name: 'Select', value: 'select', description: 'A select menu' },
	{ name: 'Separator', value: 'separator', description: 'Space or a divider line' },
	{ name: 'Text', value: 'text', description: 'Markdown text' },
];

function onlyFor(types: string[], properties: INodeProperties[]): INodeProperties[] {
	return properties.map((property) => ({
		...property,
		displayOptions: {
			...property.displayOptions,
			show: { blockType: types, ...property.displayOptions?.show },
		},
	}));
}

const blockTypeField = (options: INodePropertyOptions[]): INodeProperties => ({
	displayName: 'Block Type',
	name: 'blockType',
	type: 'options',
	options,
	default: 'text',
});

/** Fields of every block but the container; they also serve the blocks inside a container. */
const CONTENT_FIELDS: INodeProperties[] = [
	...onlyFor(
		['text'],
		[
			{
				displayName: 'Text',
				name: 'textContent',
				type: 'string',
				typeOptions: { rows: 3 },
				default: '',
				description: 'Markdown, including # headings and -# subtext',
			},
		],
	),
	...onlyFor(
		['section'],
		[
			{
				displayName: 'Text 1',
				name: 'sectionText1',
				type: 'string',
				typeOptions: { rows: 2 },
				default: '',
			},
			{
				displayName: 'Text 2',
				name: 'sectionText2',
				type: 'string',
				typeOptions: { rows: 2 },
				default: '',
			},
			{
				displayName: 'Text 3',
				name: 'sectionText3',
				type: 'string',
				typeOptions: { rows: 2 },
				default: '',
			},
			{
				displayName: 'Accessory',
				name: 'accessoryType',
				type: 'options',
				options: [
					{ name: 'Button', value: 'button' },
					{ name: 'Thumbnail', value: 'thumbnail' },
				],
				default: 'thumbnail',
			},
			...buttonFields('accessory').map((property) => ({
				...property,
				displayOptions: {
					...property.displayOptions,
					show: { accessoryType: ['button'], ...property.displayOptions?.show },
				},
			})),
			{
				displayName: 'Thumbnail URL',
				name: 'thumbnailUrl',
				type: 'string',
				default: '',
				displayOptions: { show: { accessoryType: ['thumbnail'] } },
			},
			{
				displayName: 'Thumbnail Description',
				name: 'thumbnailDescription',
				type: 'string',
				default: '',
				displayOptions: { show: { accessoryType: ['thumbnail'] } },
			},
			{
				displayName: 'Thumbnail Spoiler',
				name: 'thumbnailSpoiler',
				type: 'boolean',
				default: false,
				description: 'Whether the thumbnail is blurred until clicked',
				displayOptions: { show: { accessoryType: ['thumbnail'] } },
			},
		],
	),
	...onlyFor(
		['mediaGallery'],
		[
			{
				displayName: 'Items',
				name: 'items',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
				default: {},
				options: [
					{
						displayName: 'Item',
						name: 'item',
						values: [
							{
								displayName: 'URL',
								name: 'url',
								type: 'string',
								default: '',
								description: 'URL or attachment://&lt;file name&gt;',
							},
							{ displayName: 'Description', name: 'description', type: 'string', default: '' },
							{
								displayName: 'Spoiler',
								name: 'spoiler',
								type: 'boolean',
								default: false,
								description: 'Whether the media is blurred until clicked',
							},
						],
					},
				],
			},
		],
	),
	...onlyFor(
		['separator'],
		[
			{
				displayName: 'Show Divider',
				name: 'divider',
				type: 'boolean',
				default: true,
				description: 'Whether a line is drawn',
			},
			{
				displayName: 'Spacing',
				name: 'spacing',
				type: 'options',
				options: [
					{ name: 'Large', value: 'large' },
					{ name: 'Small', value: 'small' },
				],
				default: 'small',
			},
		],
	),
	...onlyFor(
		['buttons'],
		[
			{
				displayName: 'Buttons',
				name: 'buttons',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
				default: {},
				options: [{ displayName: 'Button', name: 'button', values: buttonFields() }],
			},
		],
	),
	...onlyFor(['select'], selectFields()),
	...onlyFor(
		['file'],
		[
			{
				displayName: 'File Name',
				name: 'fileUrl',
				type: 'string',
				default: 'attachment://',
				description: 'attachment://&lt;file name&gt; of a file in Files',
			},
			{
				displayName: 'Spoiler',
				name: 'fileSpoiler',
				type: 'boolean',
				default: false,
				description: 'Whether the file is blurred until clicked',
			},
		],
	),
];

/** A container holds the other blocks; containers cannot nest (Discord refuses it). */
const CHILD_BLOCK_FIELDS: INodeProperties[] = [
	blockTypeField(BLOCK_TYPE_OPTIONS.filter((option) => option.value !== 'container')),
	...CONTENT_FIELDS,
];

const BLOCK_FIELDS: INodeProperties[] = [
	blockTypeField(BLOCK_TYPE_OPTIONS),
	...onlyFor(
		['container'],
		[
			{ displayName: 'Accent Color', name: 'accentColor', type: 'color', default: '' },
			{
				displayName: 'Spoiler',
				name: 'spoiler',
				type: 'boolean',
				default: false,
				description: 'Whether the container is blurred until clicked',
			},
			{
				displayName: 'Blocks in the Container',
				name: 'children',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true, sortable: true },
				placeholder: 'Add Block',
				default: {},
				options: [{ displayName: 'Block', name: 'block', values: CHILD_BLOCK_FIELDS }],
			},
		],
	),
	...CONTENT_FIELDS,
];

const ROW_FIELDS: INodeProperties[] = [
	{
		displayName: 'Row Type',
		name: 'rowType',
		type: 'options',
		options: [
			{ name: 'Buttons', value: 'buttons' },
			{ name: 'Select Menu', value: 'select' },
		],
		default: 'buttons',
	},
	{
		displayName: 'Buttons',
		name: 'buttons',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		default: {},
		displayOptions: { show: { rowType: ['buttons'] } },
		options: [{ displayName: 'Button', name: 'button', values: buttonFields() }],
	},
	...selectFields().map((property) => ({
		...property,
		displayOptions: {
			...property.displayOptions,
			show: { rowType: ['select'], ...property.displayOptions?.show },
		},
	})),
];

const OPTION_FIELDS: INodeProperties[] = [
	{
		displayName: 'Allowed Mention Types',
		name: 'mentionParse',
		type: 'multiOptions',
		options: [
			{ name: 'Everyone and Here', value: 'everyone' },
			{ name: 'Roles', value: 'roles' },
			{ name: 'Users', value: 'users' },
		],
		default: ['users', 'roles', 'everyone'],
		description: 'Mentions in the content that notify people',
	},
	{
		displayName: 'Allowed Role IDs',
		name: 'mentionRoles',
		type: 'string',
		default: '',
		description: 'Comma-separated roles that may be notified',
	},
	{
		displayName: 'Allowed User IDs',
		name: 'mentionUsers',
		type: 'string',
		default: '',
		description: 'Comma-separated users that may be notified',
	},
	{
		displayName: 'Nonce',
		name: 'nonce',
		type: 'string',
		default: '',
		description: 'Unique value that prevents sending the same message twice',
	},
	{
		displayName: 'Notify Replied User',
		name: 'mentionRepliedUser',
		type: 'boolean',
		default: true,
		description: 'Whether the author of the replied message is notified',
	},
	{
		displayName: 'Silent',
		name: 'silent',
		type: 'boolean',
		default: false,
		description: 'Whether to send without push and desktop notifications',
	},
	{
		displayName: 'Sticker IDs',
		name: 'stickerIds',
		type: 'string',
		default: '',
		description: 'Up to 3 comma-separated sticker IDs',
	},
	{
		displayName: 'Suppress Embeds',
		name: 'suppressEmbeds',
		type: 'boolean',
		default: false,
		description: 'Whether link previews are hidden',
	},
	{
		displayName: 'Text to Speech',
		name: 'tts',
		type: 'boolean',
		default: false,
		description: 'Whether the message is read aloud',
	},
];

const UI_CLASSIC = { messageMode: ['ui'], componentsV2: [false] };
const UI_V2 = { messageMode: ['ui'], componentsV2: [true] };

export function messageProperties(show: NonNullable<IDisplayOptions['show']>): INodeProperties[] {
	return withShow(
		[
			{
				displayName: 'Message Mode',
				name: 'messageMode',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Build in the Editor', value: 'ui' },
					{
						name: 'JSON',
						value: 'json',
						description: 'Raw Discord message payload (e.g. from discord.builders)',
					},
				],
				default: 'ui',
			},
			{
				displayName: 'Components V2',
				name: 'componentsV2',
				type: 'boolean',
				noDataExpression: true,
				default: false,
				description:
					'Whether to build the message from layout blocks (containers, sections, galleries) instead of content and embeds',
				displayOptions: { show: { messageMode: ['ui'] } },
			},
			{
				displayName: 'Content',
				name: 'content',
				type: 'string',
				typeOptions: { rows: 4 },
				default: '',
				displayOptions: { show: UI_CLASSIC },
			},
			{
				displayName: 'Embeds',
				name: 'embeds',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
				placeholder: 'Add Embed',
				default: {},
				displayOptions: { show: UI_CLASSIC },
				options: [{ displayName: 'Embed', name: 'embed', values: EMBED_FIELDS }],
			},
			{
				displayName: 'Rows',
				name: 'rows',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
				placeholder: 'Add Row',
				default: {},
				displayOptions: { show: UI_CLASSIC },
				options: [{ displayName: 'Row', name: 'row', values: ROW_FIELDS }],
			},
			{
				displayName: 'Poll',
				name: 'poll',
				type: 'fixedCollection',
				placeholder: 'Add Poll',
				default: {},
				displayOptions: { show: UI_CLASSIC },
				options: [
					{
						displayName: 'Settings',
						name: 'settings',
						values: [
							{ displayName: 'Question', name: 'question', type: 'string', default: '' },
							{
								displayName: 'Answers',
								name: 'answers',
								type: 'fixedCollection',
								typeOptions: { multipleValues: true },
								default: {},
								options: [
									{
										displayName: 'Answer',
										name: 'answer',
										values: [
											{ displayName: 'Text', name: 'text', type: 'string', default: '' },
											{ displayName: 'Emoji', name: 'emoji', type: 'string', default: '' },
										],
									},
								],
							},
							{
								displayName: 'Duration (Hours)',
								name: 'durationHours',
								type: 'number',
								typeOptions: { minValue: 1, maxValue: 768 },
								default: 24,
							},
							{
								displayName: 'Allow Multiple Answers',
								name: 'allowMultiselect',
								type: 'boolean',
								default: false,
								description: 'Whether voters may pick several answers',
							},
						],
					},
				],
			},
			{
				displayName: 'Blocks',
				name: 'blocks',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true, sortable: true },
				placeholder: 'Add Block',
				default: {},
				displayOptions: { show: UI_V2 },
				options: [{ displayName: 'Block', name: 'block', values: BLOCK_FIELDS }],
			},
			{
				displayName: 'Message JSON',
				name: 'messageJson',
				type: 'json',
				default: '{\n  "content": "Hello from n8n"\n}',
				displayOptions: { show: { messageMode: ['json'] } },
			},
			{
				displayName: 'Files',
				name: 'files',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
				placeholder: 'Add File',
				default: {},
				options: [
					{
						displayName: 'File',
						name: 'file',
						values: [
							{
								displayName: 'Source',
								name: 'source',
								type: 'options',
								options: [
									{ name: 'Binary Property', value: 'binary' },
									{ name: 'URL', value: 'url' },
								],
								default: 'binary',
							},
							{
								displayName: 'Binary Property',
								name: 'binaryProperty',
								type: 'string',
								default: 'data',
								displayOptions: { show: { source: ['binary'] } },
							},
							{
								displayName: 'URL',
								name: 'url',
								type: 'string',
								default: '',
								displayOptions: { show: { source: ['url'] } },
							},
							{
								displayName: 'File Name',
								name: 'fileName',
								type: 'string',
								default: '',
								description:
									'Name used for attachment://&lt;file name&gt;; defaults to the original name',
							},
							{
								displayName: 'Description',
								name: 'description',
								type: 'string',
								default: '',
								description: 'Alt text shown to screen readers',
							},
							{
								displayName: 'Spoiler',
								name: 'spoiler',
								type: 'boolean',
								default: false,
								description: 'Whether the file is blurred until clicked',
							},
						],
					},
				],
			},
			{
				displayName: 'Message Options',
				name: 'messageOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				options: OPTION_FIELDS,
			},
		],
		show,
	);
}
