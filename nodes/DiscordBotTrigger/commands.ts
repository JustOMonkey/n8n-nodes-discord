import { InteractionType } from 'discord.js';
import type { ITriggerFunctions } from 'n8n-workflow';
import { DiscordInputError } from '../../shared/api/errors';
import { parseSnowflake } from '../../shared/api/resolvers';
import type { ParameterSource } from '../../shared/builders/params';
import { filterSuggestions } from '../../shared/commands/autocomplete';
import {
	autocompleteKey,
	buildCommand,
	type BuiltCommand,
	type Choice,
	type CommandKind,
} from '../../shared/commands/definition';
import { parseCommand } from '../../shared/commands/payload';
import { readCommandInput } from '../../shared/commands/read';
import type { InteractionClaim } from '../../shared/interactions/router';
import { matchRoute, RANKS } from '../../shared/interactions/rules';
import { createClaim, overridePlan, type ClaimOptions } from './interactions';

const KIND_OF_EVENT: Readonly<Record<string, CommandKind>> = {
	slashCommand: 'slash',
	userCommand: 'user',
	messageCommand: 'message',
};

export interface CommandSettings {
	readonly mode: 'register' | 'existing';
	/** Name of the command the trigger claims. */
	readonly name: string;
	/** The definition to register; absent in "existing command" mode. */
	readonly built?: BuiltCommand;
	/** Empty: a global command. */
	readonly guildIds: string[];
	readonly deleteOnDeactivate: boolean;
	readonly autocompleteOutput: boolean;
	/** Static suggestions by autocompleteKey(path, option). */
	readonly sources: ReadonlyMap<string, readonly Choice[]>;
}

/** Trigger parameters seen by the shared readers: no input item, same value for any index. */
function parameterSource(trigger: ITriggerFunctions): ParameterSource {
	return { getNodeParameter: (name, _itemIndex, fallback) => trigger.getNodeParameter(name, fallback) };
}

function readGuildIds(trigger: ITriggerFunctions): string[] {
	if (trigger.getNodeParameter('commandScope', 'global') !== 'guilds') {
		return [];
	}
	const raw = String(trigger.getNodeParameter('commandGuildIds', ''));
	const ids = raw
		.split(',')
		.map((id) => id.trim())
		.filter((id) => id !== '')
		.map((id) => parseSnowflake(id, 'Server ID'));
	if (ids.length === 0) {
		throw new DiscordInputError(
			'Scope: add at least one server ID',
			'Or switch the scope to Global',
		);
	}
	return ids;
}

/** The command of a trigger, validated at activation (nothing is sent to Discord here). */
export function readCommandSettings(trigger: ITriggerFunctions, eventName: string): CommandSettings {
	const kind = KIND_OF_EVENT[eventName];
	if (kind === undefined) {
		throw new DiscordInputError(`"${eventName}" is not a command event`);
	}
	const mode = trigger.getNodeParameter('commandMode', 'register') === 'existing' ? 'existing' : 'register';
	const autocompleteOutput =
		kind === 'slash' && trigger.getNodeParameter('autocompleteOutput', false) === true;
	const sources = new Map<string, readonly Choice[]>();
	if (mode === 'existing') {
		const name = String(trigger.getNodeParameter('commandName', '')).trim();
		if (name === '') {
			throw new DiscordInputError('Command Name is required');
		}
		return {
			mode,
			name,
			guildIds: [],
			deleteOnDeactivate: false,
			autocompleteOutput,
			sources,
		};
	}
	if (String(trigger.getNodeParameter('commandName', '')).trim() === '') {
		throw new DiscordInputError('Command Name is required');
	}
	const built = buildCommand(readCommandInput(parameterSource(trigger), 0, kind));
	for (const source of built.autocomplete) {
		sources.set(autocompleteKey(source.path, source.option), source.suggestions);
	}
	if (!autocompleteOutput && built.autocomplete.some((source) => source.suggestions.length === 0)) {
		throw new DiscordInputError(
			'An autocomplete option has no suggestions and the Autocomplete Output is off',
			'Add suggestions to the option, or turn on Autocomplete Output and answer with Interaction → Autocomplete Choices',
		);
	}
	return {
		mode,
		name: String(built.body.name),
		built,
		guildIds: readGuildIds(trigger),
		deleteOnDeactivate: trigger.getNodeParameter('commandDeleteOnDeactivate', false) === true,
		autocompleteOutput,
		sources,
	};
}

export interface CommandClaimOptions extends ClaimOptions {
	readonly command: CommandSettings;
}

/** Claims the interactions of one command; autocomplete goes to the extra Autocomplete output. */
export function createCommandClaim(options: CommandClaimOptions): InteractionClaim {
	const base = createClaim(options);
	const { command, settings } = options;
	const autocompleteOutput = command.autocompleteOutput ? settings.routes.outputCount : undefined;
	return {
		...base,
		match: (key, kind) => {
			// Only slash commands have subcommand paths ("name group sub"); a context menu name may hold spaces.
			const slash = kind === 'command' || kind === 'autocomplete';
			if (key !== command.name && !(slash && key.startsWith(`${command.name} `))) {
				return undefined;
			}
			const match = matchRoute(settings.routes, key);
			if (kind !== 'autocomplete') {
				return match;
			}
			// Autocomplete does not depend on the output rules: it is always answered.
			return {
				output: autocompleteOutput ?? match?.output ?? 0,
				rank: match?.rank ?? RANKS.fallback,
				params: match?.params ?? {},
				ack: 'default',
			};
		},
		ackFor: (match, interaction) => {
			if (interaction.type !== InteractionType.ApplicationCommandAutocomplete) {
				return overridePlan(match.ack, settings);
			}
			const parsed = parseCommand(interaction);
			const suggestions =
				parsed?.focused === undefined
					? undefined
					: command.sources.get(autocompleteKey(parsed.path, parsed.focused.name));
			if (parsed?.focused !== undefined && suggestions !== undefined && suggestions.length > 0) {
				return { type: 'autocomplete', choices: filterSuggestions(suggestions, parsed.focused.value) };
			}
			return autocompleteOutput === undefined
				? { type: 'autocomplete', choices: [] }
				: { type: 'autocompleteWorkflow', afterMs: settings.autoDefer.afterMs };
		},
	};
}
