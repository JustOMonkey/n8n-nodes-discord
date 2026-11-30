import { Routes } from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { DiscordInputError } from '../../../../shared/api/errors';
import { collectPages } from '../../../../shared/api/paginate';
import { emojiRouteParam, parseSnowflake } from '../../../../shared/api/resolvers';
import { parseIdList } from '../../../../shared/events/filters';
import { getString, isJsonObject, objects, type JsonObject } from '../../../../shared/events/json';
import { DEFAULT_TYPING_MAX_MS, TYPING_MAX_LIMIT_MS } from '../../../../shared/typing/loops';
import type { OperationContext } from '../../context';
import { channelLocator, messageLocator, readChannelId, readMessageRef } from '../../locators';
import type { ItemOutput, OperationDefinition } from '../../types';
import { messageJson } from './common';
import { returnAllProperties } from './read';

const MESSAGE_REF: INodeProperties[] = [
	channelLocator('channel', 'Channel', false),
	messageLocator(),
];
const EMOJI: INodeProperties = {
	displayName: 'Emoji',
	name: 'emoji',
	type: 'string',
	default: '',
	required: true,
	description: 'Unicode emoji, &lt;:name:ID&gt; or name:ID',
};
const FLAG_SUPPRESS_EMBEDS = 1 << 2;
const FLAG_VOICE_MESSAGE = 1 << 13;
const PINS_PAGE = 50;
const USERS_PAGE = 100;
const FLAT_WAVEFORM = Buffer.alloc(64, 128).toString('base64');

function success(extra: JsonObject = {}): ItemOutput {
	return { json: { success: true, ...extra } };
}

/** An operation that only needs the message, its result being the API answer or a success flag. */
function messageAction(
	value: string,
	name: string,
	action: string,
	description: string,
	run: (
		context: OperationContext,
		channelId: string,
		messageId: string,
		itemIndex: number,
	) => Promise<unknown>,
	extra: INodeProperties[] = [],
): OperationDefinition {
	return {
		value,
		name,
		action,
		description,
		needsCredentials: true,
		properties: [...MESSAGE_REF, ...extra],
		execute: async (context, itemIndex) => {
			const { channelId, messageId } = readMessageRef(context, itemIndex);
			const result = await run(context, channelId, messageId, itemIndex);
			return isJsonObject(result) && Object.keys(result).length > 0
				? { json: result }
				: success({ channel_id: channelId, message_id: messageId });
		},
	};
}

export const crosspost = messageAction(
	'crosspost',
	'Crosspost',
	'Crosspost a message',
	'Publish an announcement channel message to the following servers',
	async (context, c, m) =>
		await context.withRest(async (rest) => await rest.post(Routes.channelMessageCrosspost(c, m))),
);

export const pin = messageAction(
	'pin',
	'Pin',
	'Pin a message',
	'Pin a message in its channel',
	async (context, c, m) =>
		await context.withRest(async (rest) => await rest.put(Routes.channelMessagesPin(c, m))),
);

export const unpin = messageAction(
	'unpin',
	'Unpin',
	'Unpin a message',
	'Unpin a message',
	async (context, c, m) =>
		await context.withRest(async (rest) => await rest.delete(Routes.channelMessagesPin(c, m))),
);

export const endPoll = messageAction(
	'endPoll',
	'End Poll',
	'End a poll',
	'Close the poll of a message now',
	async (context, c, m) =>
		await context.withRest(async (rest) => await rest.post(Routes.expirePoll(c, m))),
);

export const react = messageAction(
	'react',
	'React',
	'React to a message',
	'Add a reaction from the bot',
	async (context, c, m, itemIndex) => {
		const emoji = emojiRouteParam(String(context.getNodeParameter('emoji', itemIndex, '')));
		await context.withRest(
			async (rest) => await rest.put(Routes.channelMessageOwnReaction(c, m, emoji)),
		);
		return { success: true, channel_id: c, message_id: m, emoji };
	},
	[EMOJI],
);

export const removeReaction = messageAction(
	'removeReaction',
	'Remove Reaction',
	'Remove reactions from a message',
	'Remove the bot reaction, a user reaction, every reaction with one emoji, or all reactions',
	async (context, c, m, itemIndex) => {
		const mode = String(context.getNodeParameter('removeMode', itemIndex, 'own'));
		if (mode === 'all') {
			return await context.withRest(
				async (rest) => await rest.delete(Routes.channelMessageAllReactions(c, m)),
			);
		}
		const emoji = emojiRouteParam(String(context.getNodeParameter('emoji', itemIndex, '')));
		const route =
			mode === 'user'
				? Routes.channelMessageUserReaction(
						c,
						m,
						emoji,
						parseSnowflake(String(context.getNodeParameter('userId', itemIndex, '')), 'User'),
					)
				: mode === 'emoji'
					? Routes.channelMessageReaction(c, m, emoji)
					: Routes.channelMessageOwnReaction(c, m, emoji);
		return await context.withRest(async (rest) => await rest.delete(route));
	},
	[
		{
			displayName: 'Remove',
			name: 'removeMode',
			type: 'options',
			options: [
				{ name: 'All Reactions', value: 'all' },
				{ name: 'Every Reaction With This Emoji', value: 'emoji' },
				{ name: 'Reaction of a User', value: 'user' },
				{ name: 'Reaction of the Bot', value: 'own' },
			],
			default: 'own',
		},
		{ ...EMOJI, displayOptions: { hide: { removeMode: ['all'] } } },
		{
			displayName: 'User ID',
			name: 'userId',
			type: 'string',
			default: '',
			required: true,
			displayOptions: { show: { removeMode: ['user'] } },
		},
	],
);

export const suppressEmbeds = messageAction(
	'suppressEmbeds',
	'Suppress Embeds',
	'Hide link previews of a message',
	'Hide or show the link previews of a message',
	async (context, c, m, itemIndex) =>
		await context.withRest(async (rest) => {
			const current = messageJson(await rest.get(Routes.channelMessage(c, m)));
			const flags = typeof current.flags === 'number' ? current.flags : 0;
			const suppress = context.getNodeParameter('suppress', itemIndex, true) !== false;
			return messageJson(
				await rest.patch(Routes.channelMessage(c, m), {
					body: { flags: suppress ? flags | FLAG_SUPPRESS_EMBEDS : flags & ~FLAG_SUPPRESS_EMBEDS },
				}),
			);
		}),
	[
		{
			displayName: 'Suppress',
			name: 'suppress',
			type: 'boolean',
			default: true,
			description: 'Whether to hide the previews (off shows them again)',
		},
	],
);

export const removeAttachments = messageAction(
	'removeAttachments',
	'Remove Attachments',
	'Remove attachments from a message',
	'Remove the files of a message, optionally keeping some',
	async (context, c, m, itemIndex) =>
		await context.withRest(async (rest) => {
			const keep = new Set(parseIdList(context.getNodeParameter('keepIds', itemIndex, '')));
			const current = messageJson(await rest.get(Routes.channelMessage(c, m)));
			const attachments = objects(current.attachments)
				.map((attachment) => getString(attachment, 'id'))
				.filter((id): id is string => id !== undefined && keep.has(id))
				.map((id) => ({ id }));
			return messageJson(await rest.patch(Routes.channelMessage(c, m), { body: { attachments } }));
		}),
	[
		{
			displayName: 'Attachment IDs to Keep',
			name: 'keepIds',
			type: 'string',
			default: '',
			description: 'Comma-separated attachment IDs that stay on the message',
		},
	],
);

export const startThread = messageAction(
	'startThread',
	'Start Thread',
	'Start a thread from a message',
	'Create a thread attached to a message',
	async (context, c, m, itemIndex) => {
		const name = String(context.getNodeParameter('threadName', itemIndex, '')).trim();
		if (name === '') throw new DiscordInputError('The thread needs a name');
		const body: JsonObject = { name };
		const archive = Number(context.getNodeParameter('autoArchiveMinutes', itemIndex, 1440));
		if ([60, 1440, 4320, 10080].includes(archive)) body.auto_archive_duration = archive;
		const slowmode = Number(context.getNodeParameter('slowmodeSeconds', itemIndex, 0));
		if (slowmode > 0) body.rate_limit_per_user = slowmode;
		return messageJson(
			await context.withRest(async (rest) => await rest.post(Routes.threads(c, m), { body })),
		);
	},
	[
		{ displayName: 'Thread Name', name: 'threadName', type: 'string', default: '', required: true },
		{
			displayName: 'Auto Archive After',
			name: 'autoArchiveMinutes',
			type: 'options',
			options: [
				{ name: '1 Day', value: 1440 },
				{ name: '1 Hour', value: 60 },
				{ name: '1 Week', value: 10080 },
				{ name: '3 Days', value: 4320 },
			],
			default: 1440,
		},
		{
			displayName: 'Slowmode (Seconds)',
			name: 'slowmodeSeconds',
			type: 'number',
			typeOptions: { minValue: 0, maxValue: 21600 },
			default: 0,
		},
	],
);

export const getPins: OperationDefinition = {
	value: 'getPins',
	name: 'Get Pins',
	action: 'Get pinned messages',
	description: 'Get the pinned messages of a channel with their pin date',
	needsCredentials: true,
	properties: [channelLocator(), ...returnAllProperties(1000)],
	execute: async (context, itemIndex) => {
		const channelId = readChannelId(context, itemIndex);
		const pins = await context.withRest(
			async (rest) =>
				await collectPages(
					{
						returnAll: context.getNodeParameter('returnAll', itemIndex, false) === true,
						limit: Number(context.getNodeParameter('limit', itemIndex, 50)),
						pageSize: PINS_PAGE,
					},
					async (cursor, size) => {
						const query = new URLSearchParams({ limit: String(size) });
						if (cursor !== undefined) query.set('before', cursor);
						const body = await rest.get(Routes.channelMessagesPins(channelId), { query });
						return isJsonObject(body) ? objects(body.items) : [];
					},
					(page) => getString(page[page.length - 1], 'pinned_at'),
				),
		);
		return pins.map((pin) => ({
			json: { ...(isJsonObject(pin.message) ? pin.message : {}), pinned_at: pin.pinned_at ?? null },
		}));
	},
};

async function pagedUsers(
	context: OperationContext,
	itemIndex: number,
	route: `/${string}`,
	extraQuery: Record<string, string>,
	pick: (body: unknown) => JsonObject[],
): Promise<ItemOutput[]> {
	const users = await context.withRest(
		async (rest) =>
			await collectPages(
				{
					returnAll: context.getNodeParameter('returnAll', itemIndex, false) === true,
					limit: Number(context.getNodeParameter('limit', itemIndex, 50)),
					pageSize: USERS_PAGE,
				},
				async (cursor, size) => {
					const query = new URLSearchParams({ ...extraQuery, limit: String(size) });
					if (cursor !== undefined) query.set('after', cursor);
					return pick(await rest.get(route, { query }));
				},
				(page) => getString(page[page.length - 1], 'id'),
			),
	);
	return users.map((user) => ({ json: user }));
}

export const getReactionUsers: OperationDefinition = {
	value: 'getReactionUsers',
	name: 'Get Reaction Users',
	action: 'Get the users of a reaction',
	description: 'List the users who reacted with an emoji',
	needsCredentials: true,
	properties: [
		...MESSAGE_REF,
		EMOJI,
		{
			displayName: 'Super Reactions',
			name: 'burst',
			type: 'boolean',
			default: false,
			description: 'Whether to list super reactions instead of normal ones',
		},
		...returnAllProperties(1000),
	],
	execute: async (context, itemIndex) => {
		const { channelId, messageId } = readMessageRef(context, itemIndex);
		const emoji = emojiRouteParam(String(context.getNodeParameter('emoji', itemIndex, '')));
		const type = context.getNodeParameter('burst', itemIndex, false) === true ? '1' : '0';
		return await pagedUsers(
			context,
			itemIndex,
			Routes.channelMessageReaction(channelId, messageId, emoji),
			{ type },
			objects,
		);
	},
};

export const getPollVoters: OperationDefinition = {
	value: 'getPollVoters',
	name: 'Get Poll Voters',
	action: 'Get the voters of a poll answer',
	description: 'List the users who voted for one answer of a poll',
	needsCredentials: true,
	properties: [
		...MESSAGE_REF,
		{
			displayName: 'Answer ID',
			name: 'answerId',
			type: 'number',
			typeOptions: { minValue: 1 },
			default: 1,
			description: 'Position of the answer, starting at 1',
		},
		...returnAllProperties(1000),
	],
	execute: async (context, itemIndex) => {
		const { channelId, messageId } = readMessageRef(context, itemIndex);
		const answer = Number(context.getNodeParameter('answerId', itemIndex, 1));
		return await pagedUsers(
			context,
			itemIndex,
			Routes.pollAnswerVoters(channelId, messageId, answer),
			{},
			(body) => (isJsonObject(body) ? objects(body.users) : []),
		);
	},
};

export const sendTyping: OperationDefinition = {
	value: 'sendTyping',
	name: 'Send Typing',
	action: 'Show the bot as typing',
	description:
		'Show "is typing…" in a channel for about 10 seconds, or keep it on until the bot sends a message there',
	needsCredentials: true,
	properties: [
		channelLocator(),
		{
			displayName: 'Keep Typing',
			name: 'keepTyping',
			type: 'boolean',
			default: false,
			description:
				'Whether to keep the bot typing while the next nodes run: it stops when the bot sends a message in the channel, at a Stop Typing operation, or after the maximum duration',
		},
		{
			displayName: 'Maximum Duration (Seconds)',
			name: 'maxTypingSeconds',
			type: 'number',
			default: 120,
			typeOptions: { minValue: 10, maxValue: TYPING_MAX_LIMIT_MS / 1000 },
			description:
				'Stop typing after this long even if no message was sent, for example when the workflow failed',
			displayOptions: { show: { keepTyping: [true] } },
		},
	],
	execute: async (context, itemIndex) => {
		const channelId = readChannelId(context, itemIndex);
		if (context.getNodeParameter('keepTyping', itemIndex, false) !== true) {
			await context.withRest(async (rest) => await rest.post(Routes.channelTyping(channelId)));
			return success({ channel_id: channelId });
		}
		const fallback = DEFAULT_TYPING_MAX_MS / 1000;
		const seconds = Math.min(
			Math.max(
				Number(context.getNodeParameter('maxTypingSeconds', itemIndex, fallback)) || fallback,
				10,
			),
			TYPING_MAX_LIMIT_MS / 1000,
		);
		await context.typing.start(channelId, seconds * 1000);
		return success({ channel_id: channelId, keep_typing: true, max_seconds: seconds });
	},
};

export const stopTyping: OperationDefinition = {
	value: 'stopTyping',
	name: 'Stop Typing',
	action: 'Stop showing the bot as typing',
	description:
		'Stop a Keep Typing started by Send Typing; Discord hides the indicator within 10 seconds',
	needsCredentials: true,
	properties: [channelLocator()],
	execute: async (context, itemIndex) => {
		const channelId = readChannelId(context, itemIndex);
		const wasTyping = await context.typing.stop(channelId);
		return success({ channel_id: channelId, was_typing: wasTyping });
	},
};

export const sendVoiceMessage: OperationDefinition = {
	value: 'sendVoiceMessage',
	name: 'Send Voice Message',
	action: 'Send a voice message',
	description: 'Send an OGG/Opus audio file as a playable voice message',
	needsCredentials: true,
	properties: [
		channelLocator(),
		{
			displayName: 'Binary Property',
			name: 'binaryProperty',
			type: 'string',
			default: 'data',
			description: 'OGG file encoded with Opus',
		},
		{
			displayName: 'Duration (Seconds)',
			name: 'durationSeconds',
			type: 'number',
			typeOptions: { minValue: 0.1, numberPrecision: 2 },
			default: 1,
		},
		{
			displayName: 'Waveform',
			name: 'waveform',
			type: 'string',
			default: '',
			description: 'Base64 of up to 256 amplitude bytes; empty draws a flat line',
		},
	],
	execute: async (context, itemIndex) => {
		const channelId = readChannelId(context, itemIndex);
		const file = await context.binaryFile(
			itemIndex,
			String(context.getNodeParameter('binaryProperty', itemIndex, 'data')),
		);
		const waveform =
			String(context.getNodeParameter('waveform', itemIndex, '')).trim() || FLAT_WAVEFORM;
		const duration = Number(context.getNodeParameter('durationSeconds', itemIndex, 1));
		const name = 'voice-message.ogg';
		const message = await context.withRest(
			async (rest) =>
				await rest.post(Routes.channelMessages(channelId), {
					body: {
						flags: FLAG_VOICE_MESSAGE,
						attachments: [{ id: 0, filename: name, duration_secs: duration, waveform }],
					},
					files: [{ name, data: file.data, contentType: 'audio/ogg' }],
				}),
		);
		return { json: messageJson(message) };
	},
};
