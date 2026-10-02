import { Routes } from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { parseSnowflake } from '../../../../shared/api/resolvers';
import { parseIdList } from '../../../../shared/events/filters';
import { getString, isJsonObject, type JsonObject } from '../../../../shared/events/json';
import type { OperationContext } from '../../context';
import { guildLocator, memberLocator, readId, requireGuildId, roleLocator } from '../../locators';
import {
	dateTimeField,
	fieldsSpec,
	idField,
	idListField,
	imageField,
	plain,
	type BodyField,
} from '../../rest/fields';
import { listOperation, restOperation, type RestRequest } from '../../rest/operation';
import type { ResourceDefinition } from '../../types';
import { MODERATION_OPERATIONS } from './moderation';

const NICK = plain(
	{
		displayName: 'Nickname',
		name: 'nick',
		type: 'string',
		default: '',
		description: 'Empty removes the nickname',
	},
	'nick',
	true,
);

const MEMBER_FIELDS: BodyField[] = [
	NICK,
	idListField(
		'roles',
		'Roles',
		'roles',
		'Comma-separated role IDs; replaces all the roles of the member',
	),
	plain(
		{
			displayName: 'Muted',
			name: 'mute',
			type: 'boolean',
			default: false,
			description: 'Whether the member is muted in voice channels',
		},
		'mute',
	),
	plain(
		{
			displayName: 'Deafened',
			name: 'deaf',
			type: 'boolean',
			default: false,
			description: 'Whether the member is deafened in voice channels',
		},
		'deaf',
	),
	idField(
		'voiceChannelId',
		'Voice Channel ID',
		'channel_id',
		'Moves the member to this voice channel; empty disconnects them',
	),
	dateTimeField(
		'communicationDisabledUntil',
		'Timeout Until',
		'communication_disabled_until',
		'Empty removes the timeout',
	),
	plain(
		{
			displayName: 'Flags',
			name: 'flags',
			type: 'number',
			default: 0,
			description: 'Guild member flags bit field',
		},
		'flags',
	),
];

const BOT_PROFILE_FIELDS: BodyField[] = [
	NICK,
	imageField('avatar', 'Avatar', 'avatar'),
	imageField('banner', 'Banner', 'banner'),
	plain(
		{
			displayName: 'Bio',
			name: 'bio',
			type: 'string',
			default: '',
			description: 'Empty removes the bio',
		},
		'bio',
		true,
	),
];

const UPDATE = fieldsSpec('updateFields', 'Update Fields', MEMBER_FIELDS);
const BOT_PROFILE = fieldsSpec('updateFields', 'Update Fields', BOT_PROFILE_FIELDS);

const IN_MEMBER: INodeProperties[] = [guildLocator(true), memberLocator()];

function memberRoute(context: OperationContext, itemIndex: number): `/${string}` {
	return Routes.guildMember(
		requireGuildId(context, itemIndex),
		readId(context, itemIndex, 'member', 'Member'),
	);
}

const MEMBER_PAGE = 1000;

function memberUserId(member: JsonObject): string | undefined {
	return isJsonObject(member.user) ? getString(member.user, 'id') : undefined;
}

const get = restOperation({
	value: 'get',
	name: 'Get',
	action: 'Get a member',
	description: 'Get one member of a server',
	properties: IN_MEMBER,
	request: (context, itemIndex) => ({ method: 'GET', route: memberRoute(context, itemIndex) }),
});

const getMany = listOperation({
	value: 'getMany',
	name: 'Get Many',
	action: 'Get many members',
	description: 'List the members of a server (needs the Server Members intent)',
	properties: [guildLocator(true)],
	pageSize: MEMBER_PAGE,
	page: (context, itemIndex, cursor, size) => ({
		method: 'GET',
		route: Routes.guildMembers(requireGuildId(context, itemIndex)),
		query: { limit: size, after: cursor },
	}),
	nextCursor: (page) => memberUserId(page[page.length - 1]),
});

const search = restOperation({
	value: 'search',
	name: 'Search',
	action: 'Search members by name',
	description: 'Find members whose username or nickname starts with a text',
	properties: [
		guildLocator(true),
		{ displayName: 'Query', name: 'query', type: 'string', required: true, default: '' },
		{
			displayName: 'Limit',
			name: 'limit',
			type: 'number',
			typeOptions: { minValue: 1, maxValue: 1000 },
			default: 50,
			description: 'Max number of results to return',
		},
	],
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildMembersSearch(requireGuildId(context, itemIndex)),
		query: {
			query: String(context.getNodeParameter('query', itemIndex, '')),
			limit: Number(context.getNodeParameter('limit', itemIndex, 50)),
		},
	}),
});

const update = restOperation({
	value: 'update',
	name: 'Update',
	action: 'Update a member',
	description: 'Change the nickname, roles, voice state or timeout of a member',
	audit: true,
	properties: [...IN_MEMBER, UPDATE.property],
	request: async (context, itemIndex) => ({
		method: 'PATCH',
		route: memberRoute(context, itemIndex),
		body: await UPDATE.read(context, itemIndex),
	}),
});

const updateBotProfile = restOperation({
	value: 'updateBotProfile',
	name: 'Update Bot Profile',
	action: 'Update the bot profile in a server',
	description: 'Change the nickname, avatar, banner or bio of the bot in one server',
	audit: true,
	properties: [guildLocator(true), BOT_PROFILE.property],
	request: async (context, itemIndex) => ({
		method: 'PATCH',
		// Written out: Routes.guildMember would percent-encode "@me".
		route: `/guilds/${requireGuildId(context, itemIndex)}/members/@me`,
		body: await BOT_PROFILE.read(context, itemIndex),
	}),
});

function roleRequest(method: 'PUT' | 'DELETE') {
	return (context: OperationContext, itemIndex: number): RestRequest => {
		const guildId = requireGuildId(context, itemIndex);
		const userId = readId(context, itemIndex, 'member', 'Member');
		const roleId = readId(context, itemIndex, 'role', 'Role');
		return {
			method,
			route: Routes.guildMemberRole(guildId, userId, roleId),
			ids: { userId, roleId },
		};
	};
}

const addRole = restOperation({
	value: 'addRole',
	name: 'Add Role',
	action: 'Add a role to a member',
	description: 'Give a role to a member',
	audit: true,
	properties: [...IN_MEMBER, roleLocator()],
	request: roleRequest('PUT'),
});

const removeRole = restOperation({
	value: 'removeRole',
	name: 'Remove Role',
	action: 'Remove a role from a member',
	description: 'Take a role away from a member',
	audit: true,
	properties: [...IN_MEMBER, roleLocator()],
	request: roleRequest('DELETE'),
});

const setRoles = restOperation({
	value: 'setRoles',
	name: 'Set Roles',
	action: 'Set the roles of a member',
	description: 'Replace all the roles of a member; leave empty to remove them all',
	audit: true,
	properties: [
		...IN_MEMBER,
		{
			displayName: 'Role IDs',
			name: 'roleIds',
			type: 'string',
			default: '',
			description: 'Comma-separated role IDs, or an array from an expression',
		},
	],
	request: (context, itemIndex) => ({
		method: 'PATCH',
		route: memberRoute(context, itemIndex),
		body: {
			roles: parseIdList(context.getNodeParameter('roleIds', itemIndex, '')).map((id) =>
				parseSnowflake(id, 'Role IDs'),
			),
		},
	}),
});

const disconnectFromVoice = restOperation({
	value: 'disconnectFromVoice',
	name: 'Disconnect From Voice',
	action: 'Disconnect a member from voice',
	description: 'Remove a member from the voice channel they are in',
	audit: true,
	properties: IN_MEMBER,
	request: (context, itemIndex) => ({
		method: 'PATCH',
		route: memberRoute(context, itemIndex),
		body: { channel_id: null },
	}),
});

export const memberResource: ResourceDefinition = {
	value: 'member',
	name: 'Member',
	defaultOperation: 'get',
	operations: [
		get,
		getMany,
		search,
		update,
		updateBotProfile,
		addRole,
		removeRole,
		setRoles,
		disconnectFromVoice,
		...MODERATION_OPERATIONS,
	],
};
