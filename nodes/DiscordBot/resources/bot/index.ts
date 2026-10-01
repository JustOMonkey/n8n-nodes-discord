import { Routes } from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { DiscordInputError } from '../../../../shared/api/errors';
import { text } from '../../../../shared/builders/params';
import { presenceFromSettings } from '../../../../shared/connection/options';
import { toJson, type JsonObject } from '../../../../shared/events/json';
import type { OperationContext } from '../../context';
import type { OperationDefinition, ResourceDefinition } from '../../types';
import { messageJson } from '../message/common';

function restRead(
	value: string,
	name: string,
	action: string,
	description: string,
	route: () => `/${string}`,
): OperationDefinition {
	return {
		value,
		name,
		action,
		description,
		needsCredentials: true,
		properties: [],
		execute: async (context) => ({
			json: messageJson(await context.withRest(async (rest) => await rest.get(route()))),
		}),
	};
}

const PRESENCE_FIELDS: INodeProperties[] = [
	{
		displayName: 'Status',
		name: 'presenceStatus',
		type: 'options',
		options: [
			{ name: 'Do Not Disturb', value: 'dnd' },
			{ name: 'Idle', value: 'idle' },
			{ name: 'Invisible', value: 'invisible' },
			{ name: 'Online', value: 'online' },
		],
		default: 'online',
	},
	{
		displayName: 'Activity Type',
		name: 'activityType',
		type: 'options',
		options: [
			{ name: 'Competing', value: 'competing' },
			{ name: 'Custom Status', value: 'custom' },
			{ name: 'Listening', value: 'listening' },
			{ name: 'None', value: 'none' },
			{ name: 'Playing', value: 'playing' },
			{ name: 'Streaming', value: 'streaming' },
			{ name: 'Watching', value: 'watching' },
		],
		default: 'none',
	},
	{
		displayName: 'Activity Text',
		name: 'activityName',
		type: 'string',
		default: '',
		displayOptions: { hide: { activityType: ['none'] } },
	},
	{
		displayName: 'Stream URL',
		name: 'activityUrl',
		type: 'string',
		default: '',
		displayOptions: { show: { activityType: ['streaming'] } },
	},
];

const setPresence: OperationDefinition = {
	value: 'setPresence',
	name: 'Set Presence',
	action: 'Set the bot presence',
	description:
		'Change the status and activity of the bot; it stays online only while a Discord Bot Trigger is active',
	needsCredentials: true,
	properties: PRESENCE_FIELDS,
	execute: async (context, itemIndex) => {
		const get = (name: string, fallback: string): string =>
			String(context.getNodeParameter(name, itemIndex, fallback));
		// No activity must be sent as an empty list: discord.js keeps the current one otherwise.
		const presence = {
			activities: [],
			...presenceFromSettings({
				presenceStatus: get('presenceStatus', 'online'),
				activityType: get('activityType', 'none'),
				activityName: get('activityName', ''),
				activityUrl: get('activityUrl', ''),
			}),
		};
		await context.withGateway((connection) => connection.setPresence(presence));
		// Without a trigger the gateway closes after a minute of inactivity, and the presence with it.
		const keptOnline = context.connectionStatus().subscribers > 0;
		return { json: { success: true, presence: toJson(presence), kept_online: keptOnline } };
	},
};

async function imageDataUri(
	context: OperationContext,
	itemIndex: number,
	property: string,
): Promise<string> {
	const file = await context.binaryFile(itemIndex, property);
	return `data:${file.mimeType ?? 'image/png'};base64,${file.data.toString('base64')}`;
}

const updateBotProfile: OperationDefinition = {
	value: 'updateBotProfile',
	name: 'Update Bot Profile',
	action: 'Update the bot profile',
	description: 'Change the username, avatar or banner of the bot',
	needsCredentials: true,
	properties: [
		{
			displayName: 'Username',
			name: 'username',
			type: 'string',
			default: '',
			description: 'Discord allows two username changes per hour',
		},
		{
			displayName: 'Avatar Binary Property',
			name: 'avatarProperty',
			type: 'string',
			default: '',
			description: 'Binary property holding the new avatar; empty keeps it',
		},
		{
			displayName: 'Banner Binary Property',
			name: 'bannerProperty',
			type: 'string',
			default: '',
			description: 'Binary property holding the new banner; empty keeps it',
		},
	],
	execute: async (context, itemIndex) => {
		const body: JsonObject = {};
		const username = text(context.getNodeParameter('username', itemIndex, ''));
		if (username) body.username = username.trim();
		const avatar = text(context.getNodeParameter('avatarProperty', itemIndex, ''));
		if (avatar) body.avatar = await imageDataUri(context, itemIndex, avatar.trim());
		const banner = text(context.getNodeParameter('bannerProperty', itemIndex, ''));
		if (banner) body.banner = await imageDataUri(context, itemIndex, banner.trim());
		if (Object.keys(body).length === 0) {
			throw new DiscordInputError('Set a username, an avatar or a banner to update');
		}
		return {
			json: messageJson(
				await context.withRest(async (rest) => await rest.patch(Routes.user(), { body })),
			),
		};
	},
};

const getConnectionStatus: OperationDefinition = {
	value: 'getConnectionStatus',
	name: 'Get Connection Status',
	action: 'Get the connection status',
	description: 'State of the gateway connection of this bot in this n8n instance',
	needsCredentials: true,
	properties: [],
	execute: async (context) => ({ json: toJson(context.connectionStatus()) }),
};

export const botResource: ResourceDefinition = {
	value: 'bot',
	name: 'Bot',
	operations: [
		setPresence,
		restRead(
			'getBotUser',
			'Get Bot User',
			'Get the bot user',
			'Get the Discord user of the bot',
			() => Routes.user(),
		),
		updateBotProfile,
		restRead(
			'getApplication',
			'Get Application',
			'Get the application',
			'Get the Discord application of the bot',
			() => Routes.currentApplication(),
		),
		restRead(
			'getGatewayInfo',
			'Get Gateway Info',
			'Get gateway info',
			'Get the recommended shard count and the session start limit',
			() => Routes.gatewayBot(),
		),
		getConnectionStatus,
	],
};
