import { ChannelType } from 'discord.js';
import type { IDisplayOptions, INodeProperties } from 'n8n-workflow';
import { withShow } from '../params';

const KIND_OPTIONS = [
	{ name: 'Channel Select', value: 'channelSelect' },
	{ name: 'Checkbox', value: 'checkbox' },
	{ name: 'Checkbox Group', value: 'checkboxGroup' },
	{ name: 'File Upload', value: 'fileUpload' },
	{ name: 'Mentionable Select', value: 'mentionableSelect' },
	{ name: 'Paragraph', value: 'paragraph' },
	{ name: 'Radio Group', value: 'radioGroup' },
	{ name: 'Role Select', value: 'roleSelect' },
	{ name: 'Short Text', value: 'shortText' },
	{ name: 'String Select', value: 'stringSelect' },
	{ name: 'Text Display', value: 'textDisplay' },
	{ name: 'User Select', value: 'userSelect' },
];

const INPUT_KINDS = KIND_OPTIONS.map((option) => option.value).filter(
	(kind) => kind !== 'textDisplay',
);
const TEXT_KINDS = ['shortText', 'paragraph'];
const CHOICE_KINDS = ['stringSelect', 'radioGroup', 'checkboxGroup'];
const MULTI_KINDS = ['stringSelect', 'checkboxGroup', 'fileUpload'];

const FIELD_VALUES: INodeProperties[] = [
	{
		displayName: 'Type',
		name: 'kind',
		type: 'options',
		options: KIND_OPTIONS,
		default: 'shortText',
	},
	{
		displayName: 'Text',
		name: 'content',
		type: 'string',
		typeOptions: { rows: 2 },
		default: '',
		displayOptions: { show: { kind: ['textDisplay'] } },
	},
	{
		displayName: 'Label',
		name: 'label',
		type: 'string',
		default: '',
		displayOptions: { show: { kind: INPUT_KINDS } },
	},
	{
		displayName: 'Description',
		name: 'description',
		type: 'string',
		default: '',
		displayOptions: { show: { kind: INPUT_KINDS } },
	},
	{
		displayName: 'Custom ID',
		name: 'customId',
		type: 'string',
		default: '',
		description: 'Key of the answer in the submitted fields',
		displayOptions: { show: { kind: INPUT_KINDS } },
	},
	{
		displayName: 'Required',
		name: 'required',
		type: 'boolean',
		default: true,
		description: 'Whether the field must be filled',
		displayOptions: { show: { kind: INPUT_KINDS.filter((kind) => kind !== 'checkbox') } },
	},
	{
		displayName: 'Placeholder',
		name: 'placeholder',
		type: 'string',
		default: '',
		displayOptions: { show: { kind: [...TEXT_KINDS, 'stringSelect'] } },
	},
	{
		displayName: 'Min Length',
		name: 'minLength',
		type: 'number',
		typeOptions: { minValue: 0, maxValue: 4000 },
		default: 0,
		displayOptions: { show: { kind: TEXT_KINDS } },
	},
	{
		displayName: 'Max Length',
		name: 'maxLength',
		type: 'number',
		typeOptions: { minValue: 1, maxValue: 4000 },
		default: 4000,
		displayOptions: { show: { kind: TEXT_KINDS } },
	},
	{
		displayName: 'Prefilled Value',
		name: 'value',
		type: 'string',
		default: '',
		displayOptions: { show: { kind: TEXT_KINDS } },
	},
	{
		displayName: 'Min Values',
		name: 'minValues',
		type: 'number',
		typeOptions: { minValue: 0, maxValue: 25 },
		default: 1,
		displayOptions: { show: { kind: MULTI_KINDS } },
	},
	{
		displayName: 'Max Values',
		name: 'maxValues',
		type: 'number',
		typeOptions: { minValue: 1, maxValue: 25 },
		default: 1,
		displayOptions: { show: { kind: MULTI_KINDS } },
	},
	{
		displayName: 'Choices',
		name: 'choices',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		default: {},
		displayOptions: { show: { kind: CHOICE_KINDS } },
		options: [
			{
				displayName: 'Choice',
				name: 'choice',
				values: [
					{ displayName: 'Label', name: 'label', type: 'string', default: '' },
					{ displayName: 'Value', name: 'value', type: 'string', default: '' },
					{ displayName: 'Description', name: 'description', type: 'string', default: '' },
					{
						displayName: 'Selected by Default',
						name: 'isDefault',
						type: 'boolean',
						default: false,
						description: 'Whether the choice is preselected',
					},
				],
			},
		],
	},
	{
		displayName: 'Channel Types',
		name: 'channelTypes',
		type: 'multiOptions',
		options: [
			{ name: 'Announcement', value: ChannelType.GuildAnnouncement },
			{ name: 'Category', value: ChannelType.GuildCategory },
			{ name: 'Forum', value: ChannelType.GuildForum },
			{ name: 'Text', value: ChannelType.GuildText },
			{ name: 'Voice', value: ChannelType.GuildVoice },
		],
		default: [],
		displayOptions: { show: { kind: ['channelSelect'] } },
	},
	{
		displayName: 'Checked by Default',
		name: 'checked',
		type: 'boolean',
		default: false,
		description: 'Whether the checkbox starts ticked',
		displayOptions: { show: { kind: ['checkbox'] } },
	},
];

export function modalProperties(show: NonNullable<IDisplayOptions['show']>): INodeProperties[] {
	return withShow(
		[
			{
				displayName: 'Modal Mode',
				name: 'modalMode',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Build in the Editor', value: 'ui' },
					{ name: 'JSON', value: 'json' },
				],
				default: 'ui',
			},
			{
				displayName: 'Modal Title',
				name: 'modalTitle',
				type: 'string',
				default: '',
				displayOptions: { show: { modalMode: ['ui'] } },
			},
			{
				displayName: 'Modal Custom ID',
				name: 'modalCustomId',
				type: 'string',
				default: '',
				displayOptions: { show: { modalMode: ['ui'] } },
			},
			{
				displayName: 'Fields',
				name: 'modalFields',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true, sortable: true },
				placeholder: 'Add Field',
				default: {},
				displayOptions: { show: { modalMode: ['ui'] } },
				options: [{ displayName: 'Field', name: 'field', values: FIELD_VALUES }],
			},
			{
				displayName: 'Modal JSON',
				name: 'modalJson',
				type: 'json',
				default: '{\n  "title": "Form",\n  "custom_id": "form",\n  "components": []\n}',
				displayOptions: { show: { modalMode: ['json'] } },
			},
		],
		show,
	);
}
