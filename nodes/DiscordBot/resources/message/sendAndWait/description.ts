import type { INodeProperties } from 'n8n-workflow';
import { messageProperties } from '../../../../../shared/builders/message/description';
import { modalProperties } from '../../../../../shared/builders/modal/description';
import { channelLocator } from '../../../locators';
import { DEFAULT_NOT_ALLOWED } from './config';

const BUTTON_STYLE_OPTIONS = [
	{ name: 'Danger (Red)', value: 'danger' },
	{ name: 'Primary (Blurple)', value: 'primary' },
	{ name: 'Secondary (Grey)', value: 'secondary' },
	{ name: 'Success (Green)', value: 'success' },
];

const showFor = (responseType: string[]) => ({ show: { responseType } });

export const sendAndWaitProperties: INodeProperties[] = [
	{
		displayName: 'Send To',
		name: 'target',
		type: 'options',
		options: [
			{ name: 'Channel or Thread', value: 'channel' },
			{ name: 'User (Direct Message)', value: 'user' },
		],
		default: 'channel',
	},
	{ ...channelLocator(), displayOptions: { show: { target: ['channel'] } } },
	{
		displayName: 'User ID',
		name: 'userId',
		type: 'string',
		default: '',
		required: true,
		description: 'User ID or mention',
		displayOptions: { show: { target: ['user'] } },
	},
	...messageProperties({}),
	{
		displayName: 'Response Type',
		name: 'responseType',
		type: 'options',
		noDataExpression: true,
		options: [
			{ name: 'Approval', value: 'approval', description: 'Approve and Decline buttons' },
			{
				name: 'Custom Buttons',
				value: 'customButtons',
				description: 'Up to 5 buttons, one output each',
			},
			{
				name: 'Form',
				value: 'form',
				description: 'A button opening a modal; its fields are returned',
			},
			{
				name: 'Message Components',
				value: 'messageComponents',
				description:
					'Every button and select menu of the message above, in rows or in Components V2 blocks and containers, one output each',
			},
			{
				name: 'Select Menu',
				value: 'select',
				description: 'One choice in a list, one output per option',
			},
		],
		default: 'approval',
	},
	{
		displayName: 'Approve Label',
		name: 'approveLabel',
		type: 'string',
		default: 'Approve',
		displayOptions: showFor(['approval']),
	},
	{
		displayName: 'Decline Label',
		name: 'declineLabel',
		type: 'string',
		default: 'Decline',
		displayOptions: showFor(['approval']),
	},
	{
		displayName: 'Buttons',
		name: 'choices',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true, sortable: true },
		placeholder: 'Add Button',
		default: {},
		displayOptions: showFor(['customButtons']),
		options: [
			{
				displayName: 'Button',
				name: 'choice',
				values: [
					{ displayName: 'Label', name: 'label', type: 'string', default: '' },
					{
						displayName: 'Value',
						name: 'value',
						type: 'string',
						default: '',
						description: 'Returned in the choice field of the answer; defaults to the label',
					},
					{
						displayName: 'Style',
						name: 'style',
						type: 'options',
						options: BUTTON_STYLE_OPTIONS,
						default: 'primary',
					},
					{ displayName: 'Emoji', name: 'emoji', type: 'string', default: '' },
				],
			},
		],
	},
	{
		displayName: 'Placeholder',
		name: 'selectPlaceholder',
		type: 'string',
		default: '',
		displayOptions: showFor(['select']),
	},
	{
		displayName: 'Options',
		name: 'selectChoices',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true, sortable: true },
		placeholder: 'Add Option',
		default: {},
		displayOptions: showFor(['select']),
		options: [
			{
				displayName: 'Option',
				name: 'choice',
				values: [
					{ displayName: 'Label', name: 'label', type: 'string', default: '' },
					{
						displayName: 'Value',
						name: 'value',
						type: 'string',
						default: '',
						description: 'Returned in the choice field of the answer; defaults to the label',
					},
					{ displayName: 'Description', name: 'description', type: 'string', default: '' },
					{ displayName: 'Emoji', name: 'emoji', type: 'string', default: '' },
				],
			},
		],
	},
	{
		displayName: 'Button Label',
		name: 'formButtonLabel',
		type: 'string',
		default: 'Respond',
		displayOptions: showFor(['form']),
	},
	...modalProperties({ responseType: ['form'] }).filter(
		(property) => property.name !== 'modalCustomId',
	),
	{
		displayName: 'Allowed User IDs',
		name: 'allowedUserIds',
		type: 'string',
		default: '',
		description: 'Comma-separated users who may answer; with no user nor role, everyone may',
	},
	{
		displayName: 'Allowed Role IDs',
		name: 'allowedRoleIds',
		type: 'string',
		default: '',
		description: 'Comma-separated roles whose members may answer',
	},
	{
		displayName: 'Not Allowed Message',
		name: 'notAllowedMessage',
		type: 'string',
		default: DEFAULT_NOT_ALLOWED,
		description: 'Private answer to anyone else who clicks',
	},
	{
		displayName: 'After Response',
		name: 'afterResponse',
		type: 'options',
		options: [
			{ name: 'Delete the Message', value: 'delete' },
			{ name: 'Disable the Buttons and Show the Answer', value: 'disable' },
			{ name: 'Do Nothing', value: 'nothing' },
		],
		default: 'disable',
	},
	{
		displayName: 'Limit Wait Time',
		name: 'limitWaitTime',
		type: 'boolean',
		default: false,
		description:
			'Whether the workflow continues on the Timeout output after a while without answer',
	},
	{
		displayName: 'Wait Amount',
		name: 'waitAmount',
		type: 'number',
		typeOptions: { minValue: 1 },
		default: 1,
		displayOptions: { show: { limitWaitTime: [true] } },
	},
	{
		displayName: 'Wait Unit',
		name: 'waitUnit',
		type: 'options',
		options: [
			{ name: 'Days', value: 'days' },
			{ name: 'Hours', value: 'hours' },
			{ name: 'Minutes', value: 'minutes' },
		],
		default: 'hours',
		displayOptions: { show: { limitWaitTime: [true] } },
	},
];

interface MessageButtonFields {
	[field: string]: unknown;
	buttons?: { button?: MessageButtonFields[] };
	children?: { block?: MessageButtonFields[] };
}

interface SendAndWaitOutputParameters {
	resource?: unknown;
	operation?: unknown;
	responseType?: unknown;
	messageMode?: unknown;
	componentsV2?: unknown;
	rows?: { row?: MessageButtonFields[] };
	blocks?: { block?: MessageButtonFields[] };
	approveLabel?: unknown;
	declineLabel?: unknown;
	choices?: { choice?: Array<{ label?: unknown }> };
	selectChoices?: { choice?: Array<{ label?: unknown }> };
}

/**
 * Outputs of the node: Timeout first, then one per answer for Message → Send and Wait.
 * n8n evaluates this function from its source text, so it must not use anything outside it.
 */
export function sendAndWaitOutputs(
	parameters: SendAndWaitOutputParameters,
): Array<{ type: 'main'; displayName?: string }> {
	if (parameters.resource !== 'message' || parameters.operation !== 'sendAndWait') {
		return [{ type: 'main' }];
	}
	const labelOf = (value: unknown, fallback: string): string =>
		typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback;
	let labels: string[];
	if (parameters.responseType === 'customButtons') {
		labels = ((parameters.choices && parameters.choices.choice) || []).map((entry, index) =>
			labelOf(entry.label, 'Button ' + (index + 1)),
		);
	} else if (parameters.responseType === 'select') {
		labels = ((parameters.selectChoices && parameters.selectChoices.choice) || []).map(
			(entry, index) => labelOf(entry.label, 'Option ' + (index + 1)),
		);
	} else if (parameters.responseType === 'messageComponents') {
		// Mirrors shared/sendAndWait/messageComponents.ts: buttons and select menus in the order of
		// the editor; a Link or Premium button never answers.
		labels = [];
		const addButton = (entry: MessageButtonFields, prefix: string): void => {
			const key = (field: string): string =>
				prefix === '' ? field : prefix + field.charAt(0).toUpperCase() + field.slice(1);
			const style = entry[key('style')];
			if (style !== 'link' && style !== 'premium') {
				labels.push(labelOf(entry[key('label')], 'Button ' + (labels.length + 1)));
			}
		};
		const addSelect = (entry: MessageButtonFields): void => {
			labels.push(labelOf(entry.placeholder, 'Select ' + (labels.length + 1)));
		};
		const addBlock = (block: MessageButtonFields): void => {
			if (block.blockType === 'select') {
				addSelect(block);
			} else if (block.blockType === 'buttons') {
				((block.buttons && block.buttons.button) || []).forEach((entry) => addButton(entry, ''));
			} else if (block.blockType === 'section' && block.accessoryType === 'button') {
				addButton(block, 'accessory');
			}
		};
		if (parameters.messageMode === 'json') {
			labels = [];
		} else if (parameters.componentsV2 === true) {
			((parameters.blocks && parameters.blocks.block) || []).forEach((block) => {
				if (block.blockType === 'container') {
					((block.children && block.children.block) || []).forEach(addBlock);
				} else {
					addBlock(block);
				}
			});
		} else {
			((parameters.rows && parameters.rows.row) || []).forEach((row) => {
				if (row.rowType === 'select') {
					addSelect(row);
				} else {
					((row.buttons && row.buttons.button) || []).forEach((entry) => addButton(entry, ''));
				}
			});
		}
	} else if (parameters.responseType === 'form') {
		labels = ['Submitted'];
	} else {
		labels = [
			labelOf(parameters.approveLabel, 'Approve'),
			labelOf(parameters.declineLabel, 'Decline'),
		];
	}
	const outputs: Array<{ type: 'main'; displayName: string }> = [
		{ type: 'main', displayName: 'Timeout' },
	];
	for (const name of labels) {
		outputs.push({ type: 'main', displayName: name });
	}
	return outputs;
}
