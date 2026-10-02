import { Routes } from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { DiscordInputError } from '../../../../shared/api/errors';
import { parseSnowflake } from '../../../../shared/api/resolvers';
import { parseIdList } from '../../../../shared/events/filters';
import { getString, isJsonObject, type JsonObject } from '../../../../shared/events/json';
import type { OperationContext } from '../../context';
import { guildLocator, memberLocator, readId, requireGuildId } from '../../locators';
import { fieldsSpec, idListField, plain } from '../../rest/fields';
import { listOperation, restOperation } from '../../rest/operation';
import type { OperationDefinition } from '../../types';

const MAX_BULK_BAN = 200;
const MAX_DELETE_SECONDS = 604800;
const MAX_TIMEOUT_MINUTES = 28 * 24 * 60;
const BAN_PAGE = 1000;

const IN_MEMBER: INodeProperties[] = [guildLocator(true), memberLocator()];

const DELETE_SECONDS: INodeProperties = {
	displayName: 'Delete Message Seconds',
	name: 'deleteMessageSeconds',
	type: 'number',
	typeOptions: { minValue: 0, maxValue: MAX_DELETE_SECONDS },
	default: 0,
	description:
		'How far back the messages of the banned user are deleted, in seconds (7 days at most)',
};

function deleteSeconds(context: OperationContext, itemIndex: number): number {
	const seconds = Math.trunc(Number(context.getNodeParameter('deleteMessageSeconds', itemIndex, 0)));
	if (!Number.isFinite(seconds) || seconds < 0 || seconds > MAX_DELETE_SECONDS) {
		throw new DiscordInputError(
			`Delete Message Seconds: ${seconds} is out of range`,
			`Use 0 to ${MAX_DELETE_SECONDS} (7 days)`,
		);
	}
	return seconds;
}

function banUserId(ban: JsonObject): string | undefined {
	return isJsonObject(ban.user) ? getString(ban.user, 'id') : undefined;
}

const kick = restOperation({
	value: 'kick',
	name: 'Kick',
	action: 'Kick a member',
	description: 'Remove a member from the server; they can rejoin with an invite',
	audit: true,
	properties: IN_MEMBER,
	request: (context, itemIndex) => {
		const id = readId(context, itemIndex, 'member', 'Member');
		return {
			method: 'DELETE',
			route: Routes.guildMember(requireGuildId(context, itemIndex), id),
			ids: { id },
		};
	},
});

const ban = restOperation({
	value: 'ban',
	name: 'Ban',
	action: 'Ban a user',
	description: 'Ban a user from the server, whether or not they are a member',
	audit: true,
	properties: [...IN_MEMBER, DELETE_SECONDS],
	request: (context, itemIndex) => {
		const id = readId(context, itemIndex, 'member', 'Member');
		return {
			method: 'PUT',
			route: Routes.guildBan(requireGuildId(context, itemIndex), id),
			body: { delete_message_seconds: deleteSeconds(context, itemIndex) },
			ids: { id },
		};
	},
});

const bulkBan = restOperation({
	value: 'bulkBan',
	name: 'Bulk Ban',
	action: 'Ban many users',
	description: 'Ban up to 200 users at once; the answer lists who was banned and who failed',
	audit: true,
	properties: [
		guildLocator(true),
		{
			displayName: 'User IDs',
			name: 'userIds',
			type: 'string',
			required: true,
			default: '',
			description: 'Comma-separated user IDs, or an array from an expression (200 at most)',
		},
		DELETE_SECONDS,
	],
	request: (context, itemIndex) => {
		const ids = parseIdList(context.getNodeParameter('userIds', itemIndex, '')).map((id) =>
			parseSnowflake(id, 'User IDs'),
		);
		if (ids.length === 0) {
			throw new DiscordInputError('User IDs: give at least one user to ban');
		}
		if (ids.length > MAX_BULK_BAN) {
			throw new DiscordInputError(
				`User IDs: ${ids.length} users, the maximum is ${MAX_BULK_BAN}`,
			);
		}
		return {
			method: 'POST',
			route: Routes.guildBulkBan(requireGuildId(context, itemIndex)),
			body: { user_ids: ids, delete_message_seconds: deleteSeconds(context, itemIndex) },
		};
	},
});

const unban = restOperation({
	value: 'unban',
	name: 'Unban',
	action: 'Unban a user',
	description: 'Lift the ban of a user',
	audit: true,
	properties: IN_MEMBER,
	request: (context, itemIndex) => {
		const id = readId(context, itemIndex, 'member', 'Member');
		return {
			method: 'DELETE',
			route: Routes.guildBan(requireGuildId(context, itemIndex), id),
			ids: { id },
		};
	},
});

const getBan = restOperation({
	value: 'getBan',
	name: 'Get Ban',
	action: 'Get a ban',
	description: 'Get the ban of a user, with its reason',
	properties: IN_MEMBER,
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildBan(
			requireGuildId(context, itemIndex),
			readId(context, itemIndex, 'member', 'Member'),
		),
	}),
});

const getManyBans = listOperation({
	value: 'getManyBans',
	name: 'Get Many Bans',
	action: 'Get many bans',
	description: 'List the bans of a server',
	properties: [guildLocator(true)],
	pageSize: BAN_PAGE,
	page: (context, itemIndex, cursor, size) => ({
		method: 'GET',
		route: Routes.guildBans(requireGuildId(context, itemIndex)),
		query: { limit: size, after: cursor },
	}),
	nextCursor: (page) => banUserId(page[page.length - 1]),
});

const timeout = restOperation({
	value: 'timeout',
	name: 'Timeout',
	action: 'Time out a member',
	description: 'Stop a member from talking, reacting or joining voice for a while',
	audit: true,
	properties: [
		...IN_MEMBER,
		{
			displayName: 'Minutes',
			name: 'minutes',
			type: 'number',
			typeOptions: { minValue: 1, maxValue: MAX_TIMEOUT_MINUTES },
			default: 60,
			description: 'How long the timeout lasts, from now (28 days at most)',
		},
	],
	request: (context, itemIndex) => {
		const minutes = Number(context.getNodeParameter('minutes', itemIndex, 60));
		if (!Number.isFinite(minutes) || minutes < 1 || minutes > MAX_TIMEOUT_MINUTES) {
			throw new DiscordInputError(
				`Minutes: ${minutes} is out of range`,
				'A timeout lasts between 1 minute and 28 days',
			);
		}
		return {
			method: 'PATCH',
			route: Routes.guildMember(
				requireGuildId(context, itemIndex),
				readId(context, itemIndex, 'member', 'Member'),
			),
			body: {
				communication_disabled_until: new Date(Date.now() + minutes * 60_000).toISOString(),
			},
		};
	},
});

const removeTimeout = restOperation({
	value: 'removeTimeout',
	name: 'Remove Timeout',
	action: 'Remove the timeout of a member',
	description: 'End the timeout of a member right now',
	audit: true,
	properties: IN_MEMBER,
	request: (context, itemIndex) => ({
		method: 'PATCH',
		route: Routes.guildMember(
			requireGuildId(context, itemIndex),
			readId(context, itemIndex, 'member', 'Member'),
		),
		body: { communication_disabled_until: null },
	}),
});

const JOIN_FIELDS = fieldsSpec(
	'fields',
	'Fields',
	[
		plain({ displayName: 'Nickname', name: 'nick', type: 'string', default: '' }, 'nick'),
		idListField('roles', 'Roles', 'roles', 'Comma-separated role IDs the member starts with'),
		plain({ displayName: 'Muted', name: 'mute', type: 'boolean', default: false }, 'mute'),
		plain({ displayName: 'Deafened', name: 'deaf', type: 'boolean', default: false }, 'deaf'),
	],
	{ allowEmpty: true },
);

const addToServer = restOperation({
	value: 'addToServer',
	name: 'Add to Server',
	action: 'Add a user to the server',
	description: 'Add a user who authorized the app with the guilds.join OAuth2 scope',
	properties: [
		guildLocator(true),
		memberLocator('member', 'User'),
		{
			displayName: 'OAuth2 Access Token',
			name: 'accessToken',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description: 'The access token of the user, with the guilds.join scope',
		},
		JOIN_FIELDS.property,
	],
	request: async (context, itemIndex) => {
		const id = readId(context, itemIndex, 'member', 'User');
		return {
			method: 'PUT',
			route: Routes.guildMember(requireGuildId(context, itemIndex), id),
			body: {
				access_token: String(context.getNodeParameter('accessToken', itemIndex, '')),
				...(await JOIN_FIELDS.read(context, itemIndex)),
			},
			ids: { id, alreadyMember: true },
		};
	},
});

export const MODERATION_OPERATIONS: OperationDefinition[] = [
	kick,
	ban,
	bulkBan,
	unban,
	getBan,
	getManyBans,
	timeout,
	removeTimeout,
	addToServer,
];
