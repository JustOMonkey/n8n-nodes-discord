import { mentionsUser } from './derived';
import { getObject, getString, strings, type JsonObject } from './json';
import type { EntityStore } from './store';
import type { NormalizedEvent } from './types';

/** Facts about an event that the trigger filters are evaluated against. */
export interface FilterContext {
	gatewayType: string;
	guildId?: string;
	/** The channel, then its parents (thread → channel → category), then the previous voice channel. */
	channelIds: string[];
	channelType?: number;
	userId?: string;
	roleIds: string[];
	isBot: boolean;
	isWebhook: boolean;
	isSystem: boolean;
	isSelf: boolean;
	isDm: boolean;
	content?: string;
	attachmentCount: number;
	mentionsBot: boolean;
	emoji?: { id?: string; name?: string };
	auditActionType?: number;
	connectionStatus?: string;
}

const GUILD_ENTITY_EVENTS = new Set([
	'guildCreate',
	'guildDelete',
	'guildUpdate',
	'guildAvailable',
	'guildUnavailable',
]);
const CHANNEL_ENTITY_EVENTS = new Set([
	'channelCreate',
	'channelUpdate',
	'channelDelete',
	'threadCreate',
	'threadUpdate',
	'threadDelete',
	'threadMemberUpdate',
	'threadMembersUpdate',
	'voiceChannelStatusUpdate',
	'voiceChannelStartTimeUpdate',
]);
const MESSAGE_EVENTS = new Set([
	'messageCreate',
	'messageUpdate',
	'messageMentionsBot',
	'dmReceived',
]);
const ROLE_EVENTS = new Set(['roleCreate', 'roleUpdate', 'roleDelete']);
const CHANGED_ROLE_EVENTS = new Set(['memberRoleAdded', 'memberRoleRemoved']);
/** Message types written by users: Default, Reply, ChatInputCommand, ContextMenuCommand. */
const USER_MESSAGE_TYPES = new Set([0, 19, 20, 23]);
const MAX_CHANNEL_DEPTH = 3;
/** Events whose user is always the bot itself; they describe the bot, they are not caused by it. */
const ABOUT_THE_BOT_EVENTS = new Set(['threadMemberUpdate']);

function findUser(data: JsonObject): JsonObject | undefined {
	return (
		getObject(data, 'author') ??
		getObject(data, 'user') ??
		getObject(getObject(data, 'member'), 'user') ??
		getObject(data, 'inviter')
	);
}

function roleIdsOf(event: NormalizedEvent): string[] {
	const data = event.data;
	if (ROLE_EVENTS.has(event.name)) {
		const roleId = getString(getObject(data, 'role'), 'id') ?? getString(data, 'role_id');
		return roleId === undefined ? [] : [roleId];
	}
	if (CHANGED_ROLE_EVENTS.has(event.name)) {
		const roleId = getString(data, 'role_id');
		return roleId === undefined ? [] : [roleId];
	}
	return strings(getObject(data, 'member')?.roles ?? data.roles);
}

function channelAncestry(event: NormalizedEvent, store: EntityStore): string[] {
	const data = event.data;
	const isChannelEntity = CHANNEL_ENTITY_EVENTS.has(event.name);
	const starts = [
		isChannelEntity ? getString(data, 'id') : getString(data, 'channel_id'),
		isChannelEntity ? getString(data, 'parent_id') : undefined,
		getString(data, 'previous_channel_id'),
	];
	const result: string[] = [];
	for (const start of starts) {
		let current = start;
		for (let depth = 0; current !== undefined && depth < MAX_CHANNEL_DEPTH; depth += 1) {
			if (!result.includes(current)) {
				result.push(current);
			}
			current = getString(store.channels.get(current), 'parent_id');
		}
	}
	return result;
}

function channelTypeOf(
	event: NormalizedEvent,
	store: EntityStore,
	channelId?: string,
): number | undefined {
	const data = event.data;
	if (CHANNEL_ENTITY_EVENTS.has(event.name) && typeof data.type === 'number') {
		return data.type;
	}
	if (typeof data.channel_type === 'number') {
		return data.channel_type;
	}
	const cachedType = channelId === undefined ? undefined : store.channels.get(channelId)?.type;
	return typeof cachedType === 'number' ? cachedType : undefined;
}

export function buildContext(event: NormalizedEvent, store: EntityStore): FilterContext {
	const data = event.data;
	const user = findUser(data);
	const userId = ABOUT_THE_BOT_EVENTS.has(event.name)
		? undefined
		: (getString(data, 'user_id') ?? getString(user, 'id'));
	const guildId = GUILD_ENTITY_EVENTS.has(event.name)
		? getString(data, 'id')
		: getString(data, 'guild_id');
	const channelIds = channelAncestry(event, store);
	const messageType = data.type;
	const emoji = getObject(data, 'emoji');
	const isMessage = MESSAGE_EVENTS.has(event.name);
	return {
		gatewayType: event.gatewayType,
		guildId,
		channelIds,
		channelType: channelTypeOf(event, store, channelIds[0]),
		userId,
		roleIds: roleIdsOf(event),
		isBot: user?.bot === true,
		isWebhook: typeof data.webhook_id === 'string',
		isSystem:
			isMessage &&
			(user?.system === true ||
				(typeof messageType === 'number' && !USER_MESSAGE_TYPES.has(messageType))),
		isSelf: userId !== undefined && userId === store.selfUserId,
		isDm: guildId === undefined && channelIds.length > 0,
		content: getString(data, 'content'),
		attachmentCount: Array.isArray(data.attachments) ? data.attachments.length : 0,
		mentionsBot: store.selfUserId !== null && mentionsUser(data, store.selfUserId),
		emoji: emoji ? { id: getString(emoji, 'id'), name: getString(emoji, 'name') } : undefined,
		auditActionType: typeof data.action_type === 'number' ? data.action_type : undefined,
		connectionStatus: event.name === 'connectionStatus' ? getString(data, 'status') : undefined,
	};
}
