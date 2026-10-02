import { Routes } from 'discord.js';
import { DiscordInputError } from '../api/errors';
import type { RestLike } from '../connection/client';
import { getString, isJsonObject, objects, type JsonObject } from '../events/json';
import { sameDefinition } from './definition';

export interface RegisteredCommand {
	applicationId: string;
	/** Absent for a global command. */
	guildId?: string;
	id: string;
	/** Whether a POST was needed (the command was missing or different). */
	created: boolean;
}

export async function currentApplicationId(rest: RestLike): Promise<string> {
	const application = await rest.get(Routes.currentApplication());
	const id = isJsonObject(application) ? getString(application, 'id') : undefined;
	if (id === undefined) {
		throw new DiscordInputError('Could not read the application ID of the bot');
	}
	return id;
}

function commandsRoute(applicationId: string, guildId?: string): `/${string}` {
	return guildId === undefined
		? Routes.applicationCommands(applicationId)
		: Routes.applicationGuildCommands(applicationId, guildId);
}

function typeOf(command: JsonObject): number {
	return typeof command.type === 'number' ? command.type : 1;
}

async function registerIn(
	rest: RestLike,
	applicationId: string,
	body: JsonObject,
	guildId?: string,
): Promise<RegisteredCommand> {
	const route = commandsRoute(applicationId, guildId);
	const existing = objects(await rest.get(route, { query: new URLSearchParams({ with_localizations: 'true' }) })).find(
		(command) => command.name === body.name && typeOf(command) === typeOf(body),
	);
	const scope = guildId === undefined ? {} : { guildId };
	const existingId = existing === undefined ? undefined : getString(existing, 'id');
	if (existing !== undefined && existingId !== undefined && sameDefinition(body, existing)) {
		return { applicationId, ...scope, id: existingId, created: false };
	}
	const saved = await rest.post(route, { body });
	const id = isJsonObject(saved) ? getString(saved, 'id') : undefined;
	if (id === undefined) {
		throw new DiscordInputError('Discord did not return the ID of the registered command');
	}
	return { applicationId, ...scope, id, created: true };
}

/** Makes the command exist with this definition: one POST per scope, only when it changed. */
export async function registerCommand(
	rest: RestLike,
	body: JsonObject,
	guildIds: readonly string[],
): Promise<RegisteredCommand[]> {
	const applicationId = await currentApplicationId(rest);
	if (guildIds.length === 0) {
		return [await registerIn(rest, applicationId, body)];
	}
	const registered: RegisteredCommand[] = [];
	for (const guildId of guildIds) {
		registered.push(await registerIn(rest, applicationId, body, guildId));
	}
	return registered;
}

export async function unregisterCommands(
	rest: RestLike,
	commands: readonly RegisteredCommand[],
): Promise<void> {
	for (const command of commands) {
		await rest.delete(
			command.guildId === undefined
				? Routes.applicationCommand(command.applicationId, command.id)
				: Routes.applicationGuildCommand(command.applicationId, command.guildId, command.id),
		);
	}
}

/** One key per scope and command type and name, to spot two triggers registering the same one. */
export function commandKeys(
	tokenKey: string,
	body: JsonObject,
	guildIds: readonly string[],
): string[] {
	const scopes = guildIds.length === 0 ? ['global'] : [...guildIds];
	return scopes.map((scope) => `${tokenKey}|${scope}|${typeOf(body)}|${String(body.name)}`);
}

const claimed = new Map<string, number>();

/** Counts the active triggers registering each command; `duplicate` when another one already does. */
export function claimCommand(keys: readonly string[]): { duplicate: boolean; release(): void } {
	const duplicate = keys.some((key) => (claimed.get(key) ?? 0) > 0);
	for (const key of keys) {
		claimed.set(key, (claimed.get(key) ?? 0) + 1);
	}
	let released = false;
	return {
		duplicate,
		release: () => {
			if (released) {
				return;
			}
			released = true;
			for (const key of keys) {
				const left = (claimed.get(key) ?? 1) - 1;
				if (left <= 0) {
					claimed.delete(key);
				} else {
					claimed.set(key, left);
				}
			}
		},
	};
}
