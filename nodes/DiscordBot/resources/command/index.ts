import { Routes } from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { DiscordInputError } from '../../../../shared/api/errors';
import { parseSnowflake } from '../../../../shared/api/resolvers';
import { commandProperties } from '../../../../shared/commands/description';
import {
	buildCommand,
	parseJsonValue,
	validateCommandBody,
	type CommandKind,
} from '../../../../shared/commands/definition';
import { readCommandInput } from '../../../../shared/commands/read';
import { currentApplicationId } from '../../../../shared/commands/register';
import { isJsonObject, objects, withoutKeys, type JsonObject } from '../../../../shared/events/json';
import type { RestLike } from '../../../../shared/connection/client';
import type { OperationContext } from '../../context';
import { guildLocator, readGuildId } from '../../locators';
import type { ItemOutput, OperationDefinition, ResourceDefinition } from '../../types';

const SCOPE: INodeProperties[] = [
	{
		displayName: 'Scope',
		name: 'commandScope',
		type: 'options',
		noDataExpression: true,
		options: [
			{ name: 'Global', value: 'global', description: 'Every server, and DMs' },
			{ name: 'Server', value: 'guild', description: 'One server; changes are instant' },
		],
		default: 'global',
	},
	{
		...guildLocator(),
		displayOptions: { show: { commandScope: ['guild'] } },
	},
];

const COMMAND_ID: INodeProperties = {
	displayName: 'Command ID',
	name: 'commandId',
	type: 'string',
	required: true,
	default: '',
	description: 'ID of the command, from Get Many or the Create output',
};

const COMMAND_TYPE: INodeProperties = {
	displayName: 'Command Type',
	name: 'commandType',
	type: 'options',
	noDataExpression: true,
	options: [
		{ name: 'Message Context Menu', value: 'message', description: 'Right-click a message → Apps' },
		{ name: 'Slash', value: 'slash', description: 'Typed with / in the message box' },
		{ name: 'User Context Menu', value: 'user', description: 'Right-click a user → Apps' },
	],
	default: 'slash',
};

const DEFINITION = commandProperties({
	name: {},
	definition: {},
	slash: { commandType: ['slash'] },
});

async function route(
	context: OperationContext,
	itemIndex: number,
	rest: RestLike,
	commandId?: string,
): Promise<`/${string}`> {
	const applicationId = await currentApplicationId(rest);
	const guildId =
		context.getNodeParameter('commandScope', itemIndex, 'global') === 'guild'
			? readGuildId(context, itemIndex)
			: undefined;
	if (context.getNodeParameter('commandScope', itemIndex, 'global') === 'guild' && guildId === undefined) {
		throw new DiscordInputError('Pick a server, or switch the scope to Global');
	}
	if (guildId === undefined) {
		return commandId === undefined
			? Routes.applicationCommands(applicationId)
			: Routes.applicationCommand(applicationId, commandId);
	}
	return commandId === undefined
		? Routes.applicationGuildCommands(applicationId, guildId)
		: Routes.applicationGuildCommand(applicationId, guildId, commandId);
}

function commandId(context: OperationContext, itemIndex: number): string {
	return parseSnowflake(String(context.getNodeParameter('commandId', itemIndex, '')), 'Command ID');
}

function definitionBody(context: OperationContext, itemIndex: number): JsonObject {
	const kind = String(context.getNodeParameter('commandType', itemIndex, 'slash')) as CommandKind;
	return buildCommand(readCommandInput(context, itemIndex, kind)).body;
}

function operation(
	value: string,
	name: string,
	action: string,
	description: string,
	properties: INodeProperties[],
	run: (context: OperationContext, itemIndex: number) => Promise<ItemOutput | ItemOutput[]>,
): OperationDefinition {
	return { value, name, action, description, needsCredentials: true, properties, execute: run };
}

function listOutput(value: unknown): ItemOutput[] {
	return objects(value).map((json) => ({ json }));
}

const create = operation(
	'create',
	'Create',
	'Create a command',
	'Create a command, or replace the one with the same name and type',
	[COMMAND_TYPE, ...SCOPE, ...DEFINITION],
	async (context, itemIndex) => {
		const body = definitionBody(context, itemIndex);
		return await context.withRest(async (rest) => ({
			json: (await rest.post(await route(context, itemIndex, rest), { body })) as JsonObject,
		}));
	},
);

const edit = operation(
	'edit',
	'Edit',
	'Edit a command',
	'Change the definition of a command; its type cannot change',
	[COMMAND_ID, COMMAND_TYPE, ...SCOPE, ...DEFINITION],
	async (context, itemIndex) => {
		const id = commandId(context, itemIndex);
		const built = withoutKeys(definitionBody(context, itemIndex), ['type']);
		const slash = context.getNodeParameter('commandType', itemIndex, 'slash') === 'slash';
		// A PATCH keeps what it does not mention: say explicitly what the node left empty.
		const body: JsonObject = {
			default_member_permissions: null,
			nsfw: false,
			name_localizations: null,
			contexts: null,
			integration_types: null,
			...(slash ? { options: [], description_localizations: null } : {}),
			...built,
		};
		return await context.withRest(async (rest) => ({
			json: (await rest.patch(await route(context, itemIndex, rest, id), { body })) as JsonObject,
		}));
	},
);

const get = operation(
	'get',
	'Get',
	'Get a command',
	'Get the definition of a command',
	[COMMAND_ID, ...SCOPE],
	async (context, itemIndex) => {
		const id = commandId(context, itemIndex);
		return await context.withRest(async (rest) => ({
			json: (await rest.get(await route(context, itemIndex, rest, id))) as JsonObject,
		}));
	},
);

const getMany = operation(
	'getMany',
	'Get Many',
	'Get many commands',
	'List the commands of the app, global or of one server',
	[
		...SCOPE,
		{
			displayName: 'Include Localizations',
			name: 'withLocalizations',
			type: 'boolean',
			default: false,
			description: 'Whether to include every translation of the names and descriptions',
		},
	],
	async (context, itemIndex) => {
		const withLocalizations = context.getNodeParameter('withLocalizations', itemIndex, false) === true;
		return await context.withRest(async (rest) =>
			listOutput(
				await rest.get(await route(context, itemIndex, rest), {
					query: new URLSearchParams(withLocalizations ? { with_localizations: 'true' } : {}),
				}),
			),
		);
	},
);

const remove = operation(
	'delete',
	'Delete',
	'Delete a command',
	'Delete a command',
	[COMMAND_ID, ...SCOPE],
	async (context, itemIndex) => {
		const id = commandId(context, itemIndex);
		await context.withRest(async (rest) => {
			await rest.delete(await route(context, itemIndex, rest, id));
		});
		return { json: { success: true, id } };
	},
);

const overwriteAll = operation(
	'overwriteAll',
	'Overwrite All',
	'Overwrite all commands',
	'Replace every command of the scope with a list; commands that are not in it are deleted',
	[
		{
			displayName:
				'This replaces every command of the scope: commands that are not in the list are deleted',
			name: 'overwriteNotice',
			type: 'notice',
			default: '',
		},
		...SCOPE,
		{
			displayName: 'Commands (JSON)',
			name: 'commandsJson',
			type: 'json',
			default: '[\n  {\n    "name": "ping",\n    "description": "Ping"\n  }\n]',
			description: 'Array of Discord application command objects',
		},
		{
			displayName: 'I Understand Missing Commands Are Deleted',
			name: 'confirmOverwrite',
			type: 'boolean',
			default: false,
			description: 'Whether to confirm that commands missing from the list are deleted',
		},
	],
	async (context, itemIndex) => {
		if (context.getNodeParameter('confirmOverwrite', itemIndex, false) !== true) {
			throw new DiscordInputError(
				'Confirm the overwrite first',
				'Overwrite All deletes every command that is not in the list',
			);
		}
		const parsed = parseJsonValue(context.getNodeParameter('commandsJson', itemIndex, '[]'), 'Commands JSON');
		if (!Array.isArray(parsed)) {
			throw new DiscordInputError('Commands JSON must be an array of commands');
		}
		parsed.forEach((entry: unknown, index) => {
			if (!isJsonObject(entry)) {
				throw new DiscordInputError(`Command ${index + 1}: must be an object`);
			}
			validateCommandBody(entry, `Command ${index + 1}`);
		});
		return await context.withRest(async (rest) =>
			listOutput(await rest.put(await route(context, itemIndex, rest), { body: parsed })),
		);
	},
);

export const commandResource: ResourceDefinition = {
	value: 'command',
	name: 'Command',
	operations: [create, edit, get, getMany, remove, overwriteAll],
};

