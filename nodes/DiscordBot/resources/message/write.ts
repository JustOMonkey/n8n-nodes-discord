import { MessageReferenceType, Routes } from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { DiscordInputError } from '../../../../shared/api/errors';
import { parseSnowflake, snowflakeDate } from '../../../../shared/api/resolvers';
import { buildMessage } from '../../../../shared/builders/message/build';
import { messageProperties } from '../../../../shared/builders/message/description';
import { readMessageInput } from '../../../../shared/builders/message/read';
import { parseIdList } from '../../../../shared/events/filters';
import { isJsonObject, objects } from '../../../../shared/events/json';
import { channelLocator, messageLocator, readChannelId, readMessageRef } from '../../locators';
import type { OperationDefinition } from '../../types';
import { messageJson, openDmChannel, patchBuilt, sendBuilt } from './common';

const BULK_DELETE_MAX = 100;
const BULK_DELETE_MAX_AGE_MS = 14 * 24 * 3600 * 1000;

const BUILDER = messageProperties({});
const MESSAGE_REF: INodeProperties[] = [
	channelLocator('channel', 'Channel', false),
	messageLocator(),
];

export const send: OperationDefinition = {
	value: 'send',
	name: 'Send',
	action: 'Send a message',
	description: 'Send a message to a channel, thread or user',
	needsCredentials: true,
	properties: [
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
		...BUILDER,
	],
	execute: async (context, itemIndex) => {
		const built = buildMessage(await readMessageInput(context, itemIndex));
		const target = context.getNodeParameter('target', itemIndex, 'channel');
		return await context.withRest(async (rest) => {
			const channelId =
				target === 'user'
					? await openDmChannel(rest, String(context.getNodeParameter('userId', itemIndex, '')))
					: readChannelId(context, itemIndex);
			return { json: await sendBuilt(rest, channelId, built) };
		});
	},
};

export const reply: OperationDefinition = {
	value: 'reply',
	name: 'Reply',
	action: 'Reply to a message',
	description: 'Send a message that quotes another message',
	needsCredentials: true,
	properties: [
		...MESSAGE_REF,
		{
			displayName: 'Fail If Message Is Gone',
			name: 'failIfNotExists',
			type: 'boolean',
			default: true,
			description:
				'Whether to fail when the replied message was deleted, instead of sending a plain message',
		},
		...BUILDER,
	],
	execute: async (context, itemIndex) => {
		const { channelId, messageId } = readMessageRef(context, itemIndex);
		const built = buildMessage(await readMessageInput(context, itemIndex));
		const reference = {
			message_id: messageId,
			channel_id: channelId,
			fail_if_not_exists: context.getNodeParameter('failIfNotExists', itemIndex, true) !== false,
		};
		return await context.withRest(async (rest) => ({
			json: await sendBuilt(rest, channelId, built, { message_reference: reference }),
		}));
	},
};

export const forward: OperationDefinition = {
	value: 'forward',
	name: 'Forward',
	action: 'Forward a message',
	description: 'Forward a message to another channel',
	needsCredentials: true,
	properties: [...MESSAGE_REF, channelLocator('targetChannel', 'Forward To')],
	execute: async (context, itemIndex) => {
		const { channelId, messageId } = readMessageRef(context, itemIndex);
		const target = readChannelId(context, itemIndex, 'targetChannel');
		return await context.withRest(async (rest) => ({
			json: messageJson(
				await rest.post(Routes.channelMessages(target), {
					body: {
						message_reference: {
							type: MessageReferenceType.Forward,
							message_id: messageId,
							channel_id: channelId,
						},
					},
				}),
			),
		}));
	},
};

export const edit: OperationDefinition = {
	value: 'edit',
	name: 'Edit',
	action: 'Edit a message',
	description: 'Change a message sent by the bot',
	needsCredentials: true,
	properties: [
		...MESSAGE_REF,
		{
			displayName: 'Keep Existing Attachments',
			name: 'keepAttachments',
			type: 'boolean',
			default: true,
			description: 'Whether files already on the message stay when new files are added',
		},
		...BUILDER,
	],
	execute: async (context, itemIndex) => {
		const { channelId, messageId } = readMessageRef(context, itemIndex);
		const built = buildMessage(await readMessageInput(context, itemIndex));
		return await context.withRest(async (rest) => {
			if (
				built.files.length > 0 &&
				context.getNodeParameter('keepAttachments', itemIndex, true) !== false
			) {
				const current = messageJson(await rest.get(Routes.channelMessage(channelId, messageId)));
				const kept = objects(current.attachments).map((attachment) => ({ id: attachment.id }));
				const added = Array.isArray(built.body.attachments)
					? built.body.attachments.filter(isJsonObject)
					: [];
				built.body.attachments = [...kept, ...added];
			}
			return { json: await patchBuilt(rest, channelId, messageId, built) };
		});
	},
};

export const remove: OperationDefinition = {
	value: 'delete',
	name: 'Delete',
	action: 'Delete a message',
	description: 'Delete one message',
	needsCredentials: true,
	properties: MESSAGE_REF,
	execute: async (context, itemIndex) => {
		const { channelId, messageId } = readMessageRef(context, itemIndex);
		await context.withRest(
			async (rest) => await rest.delete(Routes.channelMessage(channelId, messageId)),
		);
		return { json: { success: true, id: messageId } };
	},
};

export const deleteMany: OperationDefinition = {
	value: 'deleteMany',
	name: 'Delete Many',
	action: 'Delete many messages',
	description: 'Delete up to 100 messages younger than 14 days at once',
	needsCredentials: true,
	properties: [
		channelLocator(),
		{
			displayName: 'Message IDs',
			name: 'messageIds',
			type: 'string',
			default: '',
			required: true,
			description: 'Comma-separated message IDs, or an array from an expression',
		},
	],
	execute: async (context, itemIndex) => {
		const channelId = readChannelId(context, itemIndex);
		const ids = parseIdList(context.getNodeParameter('messageIds', itemIndex, '')).map((id) =>
			parseSnowflake(id, 'Message ID'),
		);
		if (ids.length === 0) {
			throw new DiscordInputError('Add at least one message ID');
		}
		if (ids.length > BULK_DELETE_MAX) {
			throw new DiscordInputError(
				`Delete Many accepts at most ${BULK_DELETE_MAX} message IDs, got ${ids.length}`,
			);
		}
		await context.withRest(async (rest) => {
			if (ids.length === 1) {
				return await rest.delete(Routes.channelMessage(channelId, ids[0]));
			}
			const oldest = Date.now() - BULK_DELETE_MAX_AGE_MS;
			const tooOld = ids.filter((id) => snowflakeDate(id).getTime() < oldest);
			if (tooOld.length > 0) {
				throw new DiscordInputError(
					`Messages older than 14 days cannot be bulk deleted: ${tooOld.join(', ')}`,
					'Delete them one by one with the Delete operation',
				);
			}
			return await rest.post(Routes.channelBulkDelete(channelId), { body: { messages: ids } });
		});
		return { json: { success: true, channel_id: channelId, deleted: ids } };
	},
};
