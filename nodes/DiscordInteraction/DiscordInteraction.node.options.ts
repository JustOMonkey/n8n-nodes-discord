/*
 * Based on n8n-nodes-discord-trigger by katerlol (MIT), https://github.com/katerlol/n8n-discord-trigger.
 * Messages and confirmations use this package's message builder (classic, Components V2 or JSON).
 */
import type { INodeProperties } from 'n8n-workflow';
import { messageProperties } from '../../shared/builders/message/description';

const MESSAGE_TYPES = ['message', 'confirm'];

export const options: INodeProperties[] = [
	{
		displayName: 'Type',
		name: 'type',
		type: 'options',
		noDataExpression: true,
		options: [
			{
				name: 'Action',
				value: 'action',
				description: 'Instead of sending a message, it will perform an action defined in the next field',
			},
			{
				name: 'Confirmation',
				value: 'confirm',
				description: 'Sends a message with Yes / No buttons and continues on the answer',
			},
			{
				name: 'Message',
				value: 'message',
				description: 'Sends a message (classic or Components V2), or a reply to a message',
			},
			{
				name: 'Typing',
				value: 'typing',
				description: 'Shows the bot as typing until it answers, or stops it',
			},
		],
		default: 'message',
		description: 'Let you choose the type of interaction you want to perform',
	},
	{
		displayName: 'Action',
		name: 'actionType',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { type: ['action'] } },
		options: [
			{
				name: 'Remove Messages',
				value: 'removeMessages',
				description: 'Remove last messages from the "send to" channel',
			},
			{
				name: 'Add Role to User',
				value: 'addRole',
				description: 'Add a role to a user',
			},
			{
				name: 'Remove Role From User',
				value: 'removeRole',
				description: 'Remove a role from a user',
			},
		],
		default: 'removeMessages',
		description: 'Let you choose the type of action you want to perform',
	},
	{
		displayName: 'Typing',
		name: 'typingAction',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { type: ['typing'] } },
		options: [
			{
				name: 'Start Typing',
				value: 'start',
				description:
					'Keeps "is typing…" on in the channel until the bot sends a message there, a Stop Typing, or the maximum duration',
			},
			{
				name: 'Stop Typing',
				value: 'stop',
				description: 'Stops a Start Typing without sending a message (e.g. on an error branch)',
			},
		],
		default: 'start',
	},
	{
		displayName: 'Server Name or ID',
		name: 'guildIds',
		type: 'options',
		typeOptions: {
			loadOptionsMethod: 'getGuilds',
		},
		default: '',
		description:
			'Server whose channels and roles are listed below. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	},
	{
		displayName: 'Channel Name or ID',
		name: 'channelId',
		type: 'options',
		typeOptions: {
			loadOptionsDependsOn: ['guildIds'],
			loadOptionsMethod: 'getChannels',
		},
		default: '',
		description:
			'Channel (or DM channel) to use. To answer a message of the Discord Trigger, drag its channelId field here.Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	},
	{
		displayName: 'Maximum Duration (Seconds)',
		name: 'maxTypingSeconds',
		type: 'number',
		default: 120,
		typeOptions: { minValue: 10, maxValue: 900 },
		displayOptions: { show: { type: ['typing'], typingAction: ['start'] } },
		description: 'Stop typing after this long even if no message was sent, for example when the workflow failed',
	},
	{
		displayName: 'Reply To Message ID',
		name: 'replyToMessageId',
		type: 'string',
		default: '',
		displayOptions: { show: { type: MESSAGE_TYPES } },
		description:
			'Send the message as a reply to this message of the channel. To answer a message of the Discord Trigger, drag its ID field here.Empty sends a normal message.',
	},
	{
		displayName: 'How Many?',
		name: 'removeMessagesNumber',
		type: 'number',
		required: true,
		displayOptions: {
			show: {
				type: ['action'],
				actionType: ['removeMessages'],
			},
		},
		typeOptions: {
			minValue: 1,
			maxValue: 100,
		},
		default: 1,
		description: 'Number of last messages to remove (at most 100, and only messages younger than 14 days)',
	},
	{
		displayName: 'User ID',
		name: 'userId',
		type: 'string',
		required: true,
		displayOptions: {
			show: {
				type: ['action'],
				actionType: ['addRole', 'removeRole'],
			},
		},
		default: '',
		description: 'The ID of the user you want to add or remove the role from',
	},
	{
		displayName: 'Which Role Names or IDs',
		name: 'roleUpdateIds',
		required: true,
		type: 'multiOptions',
		displayOptions: {
			show: {
				type: ['action'],
				actionType: ['addRole', 'removeRole'],
			},
		},
		typeOptions: {
			loadOptionsDependsOn: ['guildIds'],
			loadOptionsMethod: 'getRoles',
		},
		default: [],
		description:
			'Let you specify the roles you want to add or remove from the user. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	},
	...messageProperties({ type: MESSAGE_TYPES }),
	{
		displayName: 'Confirmation Options',
		name: 'additionalConfirmationFields',
		type: 'collection',
		default: {},
		placeholder: 'Add Field',
		displayOptions: { show: { type: ['confirm'] } },
		options: [
			{
				displayName: 'Confirmation Timeout (in Seconds)',
				name: 'timeout',
				type: 'number',
				default: 60,
				typeOptions: { minValue: 1 },
				description:
					'If nobody answers within this time, the item goes to the No Response output',
			},
			{
				displayName: 'Yes Button Label',
				name: 'yesLabel',
				type: 'string',
				default: '',
				description: 'Optional custom label for the "Yes" button',
			},
			{
				displayName: 'No Button Label',
				name: 'noLabel',
				type: 'string',
				default: '',
				description: 'Optional custom label for the "No" button',
			},
		],
	},
];
