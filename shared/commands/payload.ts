import { ApplicationCommandOptionType } from 'discord.js';
import { getObject, getString, objects, type JsonObject } from '../events/json';

export interface ParsedCommand {
	/** Command name followed by its group and subcommand: `config admin set`. */
	path: string;
	/** Option values by name; subcommand and group names only appear in the path. */
	options: JsonObject;
	focused?: { name: string; value: string; type: number };
}

export function parseCommand(interaction: JsonObject): ParsedCommand | undefined {
	const data = getObject(interaction, 'data');
	const name = getString(data, 'name');
	if (data === undefined || name === undefined) {
		return undefined;
	}
	const segments = [name];
	const options: JsonObject = {};
	let focused: ParsedCommand['focused'];
	const visit = (list: unknown): void => {
		for (const option of objects(list)) {
			const optionName = getString(option, 'name');
			if (optionName === undefined) {
				continue;
			}
			if (
				option.type === ApplicationCommandOptionType.Subcommand ||
				option.type === ApplicationCommandOptionType.SubcommandGroup
			) {
				segments.push(optionName);
				visit(option.options);
				continue;
			}
			options[optionName] = option.value;
			if (option.focused === true) {
				focused = {
					name: optionName,
					value: option.value === undefined ? '' : String(option.value),
					type: Number(option.type),
				};
			}
		}
	};
	visit(data.options);
	return { path: segments.join(' '), options, ...(focused ? { focused } : {}) };
}

export function commandPath(interaction: JsonObject): string | undefined {
	return parseCommand(interaction)?.path;
}

/** The user, member or message a context menu command was used on; null for slash commands. */
export function commandTarget(interaction: JsonObject): JsonObject | null {
	const data = getObject(interaction, 'data');
	const id = getString(data, 'target_id');
	if (id === undefined) {
		return null;
	}
	const resolved = getObject(data, 'resolved');
	return {
		id,
		user: getObject(getObject(resolved, 'users'), id) ?? null,
		member: getObject(getObject(resolved, 'members'), id) ?? null,
		message: getObject(getObject(resolved, 'messages'), id) ?? null,
	};
}
