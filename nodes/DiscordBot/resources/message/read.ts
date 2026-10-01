import { Routes } from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { DiscordInputError } from '../../../../shared/api/errors';
import { collectPages } from '../../../../shared/api/paginate';
import { parseIdList } from '../../../../shared/events/filters';
import { isJsonObject, objects, type JsonObject } from '../../../../shared/events/json';
import { downloadAttachments, type DownloadHelpers } from '../../../DiscordBotTrigger/output';
import type { OperationContext } from '../../context';
import {
	channelLocator,
	guildLocator,
	messageLocator,
	readChannelId,
	readGuildId,
	readMessageRef,
} from '../../locators';
import type { ItemOutput, OperationDefinition } from '../../types';
import { messageJson } from './common';

const MESSAGES_PAGE = 100;
const SEARCH_PAGE = 25;
const SEARCH_MAX_OFFSET = 9975;

const DOWNLOAD: INodeProperties = {
	displayName: 'Download Attachments',
	name: 'downloadAttachments',
	type: 'boolean',
	default: false,
	description: 'Whether to add the attachments of each message as binary data',
};

export function returnAllProperties(maximum: number): INodeProperties[] {
	return [
		{
			displayName: 'Return All',
			name: 'returnAll',
			type: 'boolean',
			default: false,
			description: 'Whether to return all results or only up to a given limit',
		},
		{
			displayName: 'Limit',
			name: 'limit',
			type: 'number',
			typeOptions: { minValue: 1, maxValue: maximum },
			default: 50,
			description: 'Max number of results to return',
			displayOptions: { show: { returnAll: [false] } },
		},
	];
}

function pageRequest(context: OperationContext, itemIndex: number, pageSize: number) {
	return {
		returnAll: context.getNodeParameter('returnAll', itemIndex, false) === true,
		limit: Number(context.getNodeParameter('limit', itemIndex, 50)),
		pageSize,
	};
}

export async function messageItem(
	context: OperationContext,
	itemIndex: number,
	message: JsonObject,
): Promise<ItemOutput> {
	if (context.getNodeParameter('downloadAttachments', itemIndex, false) !== true) {
		return { json: message };
	}
	const { binary, errors } = await downloadAttachments(
		context.functions.helpers as DownloadHelpers,
		message,
	);
	return {
		json: errors.length > 0 ? { ...message, attachment_errors: errors } : message,
		...(Object.keys(binary).length > 0 ? { binary } : {}),
	};
}

function edgeId(page: JsonObject[], edge: 'min' | 'max'): string | undefined {
	const ids = page.map((message) => BigInt(String(message.id)));
	if (ids.length === 0) return undefined;
	const pick = ids.reduce((best, id) =>
		edge === 'min' ? (id < best ? id : best) : id > best ? id : best,
	);
	return pick.toString();
}

export const get: OperationDefinition = {
	value: 'get',
	name: 'Get',
	action: 'Get a message',
	description: 'Get one message',
	needsCredentials: true,
	properties: [channelLocator('channel', 'Channel', false), messageLocator(), DOWNLOAD],
	execute: async (context, itemIndex) => {
		const { channelId, messageId } = readMessageRef(context, itemIndex);
		const message = await context.withRest(async (rest) =>
			messageJson(await rest.get(Routes.channelMessage(channelId, messageId))),
		);
		return await messageItem(context, itemIndex, message);
	},
};

export const getMany: OperationDefinition = {
	value: 'getMany',
	name: 'Get Many',
	action: 'Get many messages',
	description: 'Get the messages of a channel, newest first',
	needsCredentials: true,
	properties: [
		channelLocator(),
		{
			displayName: 'Position',
			name: 'position',
			type: 'options',
			options: [
				{ name: 'After a Message', value: 'after' },
				{
					name: 'Around a Message',
					value: 'around',
					description: 'Up to 100 messages around it, no paging',
				},
				{ name: 'Before a Message', value: 'before' },
				{ name: 'Latest', value: 'latest' },
			],
			default: 'latest',
		},
		{
			displayName: 'Message ID',
			name: 'referenceMessageId',
			type: 'string',
			default: '',
			displayOptions: { hide: { position: ['latest'] } },
		},
		...returnAllProperties(1000),
		DOWNLOAD,
	],
	execute: async (context, itemIndex) => {
		const channelId = readChannelId(context, itemIndex);
		const position = String(context.getNodeParameter('position', itemIndex, 'latest'));
		const reference = String(context.getNodeParameter('referenceMessageId', itemIndex, '')).trim();
		const request = pageRequest(context, itemIndex, MESSAGES_PAGE);
		const messages = await context.withRest(async (rest) => {
			const fetchPage = async (anchor: string | undefined, size: number): Promise<JsonObject[]> => {
				const query = new URLSearchParams({ limit: String(size) });
				if (anchor !== undefined) query.set(position === 'latest' ? 'before' : position, anchor);
				return objects(await rest.get(Routes.channelMessages(channelId), { query }));
			};
			if (position === 'around') {
				return await fetchPage(
					reference,
					Math.min(request.returnAll ? MESSAGES_PAGE : request.limit, MESSAGES_PAGE),
				);
			}
			const start = position === 'latest' || reference === '' ? undefined : reference;
			let first = true;
			return await collectPages(
				request,
				async (cursor, size) => {
					const anchor = first ? start : cursor;
					first = false;
					return await fetchPage(anchor, size);
				},
				(page) => edgeId(page, position === 'after' ? 'max' : 'min'),
			);
		});
		const items: ItemOutput[] = [];
		for (const message of messages) {
			items.push(await messageItem(context, itemIndex, message));
		}
		return items;
	},
};

export const search: OperationDefinition = {
	value: 'search',
	name: 'Search',
	action: 'Search messages',
	description: 'Search the messages of a server',
	needsCredentials: true,
	properties: [
		guildLocator(),
		{ displayName: 'Content', name: 'content', type: 'string', default: '' },
		{
			displayName: 'Author IDs',
			name: 'authorIds',
			type: 'string',
			default: '',
			description: 'Comma-separated user IDs',
		},
		{
			displayName: 'Channel IDs',
			name: 'channelIds',
			type: 'string',
			default: '',
			description: 'Comma-separated channel IDs',
		},
		{
			displayName: 'Has',
			name: 'has',
			type: 'multiOptions',
			options: [
				{ name: 'Embed', value: 'embed' },
				{ name: 'File', value: 'file' },
				{ name: 'Image', value: 'image' },
				{ name: 'Link', value: 'link' },
				{ name: 'Poll', value: 'poll' },
				{ name: 'Sound', value: 'sound' },
				{ name: 'Sticker', value: 'sticker' },
				{ name: 'Video', value: 'video' },
			],
			default: [],
		},
		...returnAllProperties(SEARCH_MAX_OFFSET + SEARCH_PAGE),
		DOWNLOAD,
	],
	execute: async (context, itemIndex) => {
		const guildId = readGuildId(context, itemIndex);
		if (guildId === undefined) {
			throw new DiscordInputError('Choose the server to search');
		}
		const content = String(context.getNodeParameter('content', itemIndex, '')).trim();
		const authors = parseIdList(context.getNodeParameter('authorIds', itemIndex, ''));
		const channels = parseIdList(context.getNodeParameter('channelIds', itemIndex, ''));
		const rawHas = context.getNodeParameter('has', itemIndex, []);
		const has = Array.isArray(rawHas) ? rawHas.map(String) : [];
		const request = pageRequest(context, itemIndex, SEARCH_PAGE);
		let offset = 0;
		const messages = await context.withRest(
			async (rest) =>
				await collectPages(
					request,
					async (_cursor, size) => {
						const query = new URLSearchParams();
						if (content !== '') query.set('content', content);
						authors.forEach((author) => query.append('author_id', author));
						channels.forEach((channel) => query.append('channel_id', channel));
						has.forEach((kind) => query.append('has', kind));
						query.set('limit', String(size));
						query.set('offset', String(offset));
						const body = await rest.get(Routes.guildMessagesSearch(guildId), { query });
						if (
							isJsonObject(body) &&
							!Array.isArray(body.messages) &&
							typeof body.retry_after === 'number'
						) {
							throw new DiscordInputError(
								`Discord is still indexing the messages of this server, retry in ${Math.ceil(body.retry_after)} seconds`,
							);
						}
						const groups = isJsonObject(body) && Array.isArray(body.messages) ? body.messages : [];
						return groups
							.map((group) => objects(group)[0])
							.filter((message): message is JsonObject => message !== undefined);
					},
					(page) => {
						offset += page.length;
						return offset <= SEARCH_MAX_OFFSET ? String(offset) : undefined;
					},
				),
		);
		const items: ItemOutput[] = [];
		for (const message of messages) {
			items.push(await messageItem(context, itemIndex, message));
		}
		return items;
	},
};
