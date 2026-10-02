import { Routes } from 'discord.js';
import { DiscordInputError } from '../../../../shared/api/errors';
import { parseSnowflake } from '../../../../shared/api/resolvers';
import { records } from '../../../../shared/builders/params';
import { isJsonObject, type JsonObject } from '../../../../shared/events/json';
import { guildLocator, readId, requireGuildId, roleLocator } from '../../locators';
import { fieldsSpec, imageField, plain, type BodyField } from '../../rest/fields';
import { restOperation } from '../../rest/operation';
import { PERMISSION_OPTIONS, permissionsBitfield } from '../../rest/permissions';
import type { ResourceDefinition } from '../../types';

const HOLOGRAPHIC = {
	primary_color: 11127295,
	secondary_color: 16759788,
	tertiary_color: 16761760,
};

function colorValue(value: unknown): number {
	const raw = String(value ?? '').trim();
	if (!/^#[0-9a-f]{6}$/i.test(raw)) {
		throw new DiscordInputError(
			`Color: "${raw}" is not a color`,
			'Use the #rrggbb form, e.g. #ff0000',
		);
	}
	return parseInt(raw.slice(1), 16);
}

function colorField(
	name: string,
	displayName: string,
	key: string,
	description: string,
): BodyField {
	return {
		property: { displayName, name, type: 'color', default: '#000000', description },
		write: (body, value) => {
			const colors = isJsonObject(body.colors) ? body.colors : {};
			body.colors = { ...colors, [key]: colorValue(value) };
		},
	};
}

const ROLE_FIELDS: BodyField[] = [
	plain({ displayName: 'Name', name: 'name', type: 'string', default: '' }),
	{
		property: {
			displayName: 'Permissions',
			name: 'permissions',
			type: 'multiOptions',
			options: PERMISSION_OPTIONS,
			default: [],
		},
		write: (body, value) => {
			body.permissions = permissionsBitfield(value);
		},
	},
	colorField('color', 'Color', 'primary_color', 'The main color of the role'),
	colorField(
		'secondaryColor',
		'Secondary Color',
		'secondary_color',
		'Makes a gradient with the color',
	),
	colorField(
		'tertiaryColor',
		'Tertiary Color',
		'tertiary_color',
		'Third color of a holographic role',
	),
	{
		property: {
			displayName: 'Holographic',
			name: 'holographic',
			type: 'boolean',
			default: false,
			description: 'Whether the role has the holographic style; replaces the colors above',
		},
		write: (body, value) => {
			if (value !== true) return;
			if (body.colors !== undefined) {
				throw new DiscordInputError(
					'Holographic replaces the colors you set',
					'Remove Color, Secondary Color and Tertiary Color, or turn Holographic off',
				);
			}
			body.colors = { ...HOLOGRAPHIC };
		},
	},
	plain(
		{
			displayName: 'Show Separately',
			name: 'hoist',
			type: 'boolean',
			default: false,
			description: 'Whether members with the role are listed apart',
		},
		'hoist',
	),
	imageField(
		'icon',
		'Icon',
		'icon',
		'Binary property, image URL or data URI; empty removes the icon (needs a boosted server)',
	),
	plain(
		{
			displayName: 'Unicode Emoji',
			name: 'unicodeEmoji',
			type: 'string',
			default: '',
			description: 'An emoji used as the role icon; empty removes it',
		},
		'unicode_emoji',
		true,
	),
	plain({
		displayName: 'Mentionable',
		name: 'mentionable',
		type: 'boolean',
		default: false,
		description: 'Whether anyone can mention the role',
	}),
];

/** Discord needs the main color whenever colors are sent. */
function withMainColor(body: JsonObject): JsonObject {
	if (isJsonObject(body.colors) && body.colors.primary_color === undefined) {
		throw new DiscordInputError(
			'Secondary and Tertiary Color need a Color',
			'Add the Color field as well',
		);
	}
	return body;
}

const CREATE = fieldsSpec('fields', 'Fields', ROLE_FIELDS, { allowEmpty: true });
const UPDATE = fieldsSpec('updateFields', 'Update Fields', ROLE_FIELDS);

const create = restOperation({
	value: 'create',
	name: 'Create',
	action: 'Create a role',
	description: 'Create a role in a server',
	audit: true,
	properties: [guildLocator(true), CREATE.property],
	request: async (context, itemIndex) => ({
		method: 'POST',
		route: Routes.guildRoles(requireGuildId(context, itemIndex)),
		body: withMainColor(await CREATE.read(context, itemIndex)),
	}),
});

const get = restOperation({
	value: 'get',
	name: 'Get',
	action: 'Get a role',
	description: 'Get one role of a server',
	properties: [guildLocator(true), roleLocator()],
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildRole(
			requireGuildId(context, itemIndex),
			readId(context, itemIndex, 'role', 'Role'),
		),
	}),
});

const getMany = restOperation({
	value: 'getMany',
	name: 'Get Many',
	action: 'Get many roles',
	description: 'Get every role of a server',
	properties: [guildLocator(true)],
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildRoles(requireGuildId(context, itemIndex)),
	}),
});

const update = restOperation({
	value: 'update',
	name: 'Update',
	action: 'Update a role',
	description: 'Change the name, color, permissions or icon of a role',
	audit: true,
	properties: [guildLocator(true), roleLocator(), UPDATE.property],
	request: async (context, itemIndex) => ({
		method: 'PATCH',
		route: Routes.guildRole(
			requireGuildId(context, itemIndex),
			readId(context, itemIndex, 'role', 'Role'),
		),
		body: withMainColor(await UPDATE.read(context, itemIndex)),
	}),
});

const remove = restOperation({
	value: 'delete',
	name: 'Delete',
	action: 'Delete a role',
	description: 'Delete a role; members lose it',
	audit: true,
	properties: [guildLocator(true), roleLocator()],
	request: (context, itemIndex) => {
		const id = readId(context, itemIndex, 'role', 'Role');
		return {
			method: 'DELETE',
			route: Routes.guildRole(requireGuildId(context, itemIndex), id),
			ids: { id },
		};
	},
});

const reposition = restOperation({
	value: 'reposition',
	name: 'Reposition',
	action: 'Reposition roles',
	description: 'Move one or several roles to new positions in the role list',
	audit: true,
	properties: [
		guildLocator(true),
		{
			displayName: 'Roles',
			name: 'roles',
			type: 'fixedCollection',
			typeOptions: { multipleValues: true },
			placeholder: 'Add Role',
			default: {},
			options: [
				{
					displayName: 'Role',
					name: 'role',
					values: [
						{ displayName: 'Role ID', name: 'roleId', type: 'string', default: '' },
						{
							displayName: 'Position',
							name: 'position',
							type: 'number',
							typeOptions: { minValue: 0 },
							default: 1,
							description: 'Higher means higher in the list; 0 is @everyone',
						},
					],
				},
			],
		},
	],
	request: (context, itemIndex) => {
		const entries = records(context.getNodeParameter('roles', itemIndex, {}), 'role');
		if (entries.length === 0) {
			throw new DiscordInputError('Roles: add at least one role to move');
		}
		const body: JsonObject[] = entries.map((entry) => ({
			id: parseSnowflake(String(entry.roleId ?? ''), 'Role ID'),
			position: Number(entry.position ?? 0),
		}));
		return {
			method: 'PATCH',
			route: Routes.guildRoles(requireGuildId(context, itemIndex)),
			body,
		};
	},
});

const getMemberCounts = restOperation({
	value: 'getMemberCounts',
	name: 'Get Member Counts',
	action: 'Get the member count of each role',
	description: 'Get how many members hold each role, as an object of role ID to count',
	properties: [guildLocator(true)],
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildRoleMemberCounts(requireGuildId(context, itemIndex)),
	}),
});

export const roleResource: ResourceDefinition = {
	value: 'role',
	name: 'Role',
	defaultOperation: 'get',
	operations: [create, get, getMany, update, remove, reposition, getMemberCounts],
};
