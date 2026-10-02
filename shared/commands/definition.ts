import { ApplicationCommandOptionType as OptionType, ApplicationCommandType } from 'discord.js';
import { DiscordInputError } from '../api/errors';
import { isJsonObject, objects, withoutKeys, type JsonObject } from '../events/json';

export type CommandKind = 'slash' | 'user' | 'message';

export type FlatOptionKind =
	| 'string'
	| 'integer'
	| 'boolean'
	| 'user'
	| 'channel'
	| 'role'
	| 'mentionable'
	| 'number'
	| 'attachment';

export interface Choice {
	name: string;
	value: string | number;
}

export interface OptionInput {
	kind: FlatOptionKind;
	name: string;
	description: string;
	required: boolean;
	choices: Choice[];
	minValue?: number;
	maxValue?: number;
	minLength?: number;
	maxLength?: number;
	channelTypes: number[];
	autocomplete: boolean;
	/** Static autocomplete suggestions; empty means the workflow answers. */
	suggestions: Choice[];
}

export interface SubcommandInput {
	name: string;
	description: string;
	options: OptionInput[];
}

/** A top-level entry of the advanced editor: a subcommand, or a group of subcommands. */
export type EntryInput =
	| ({ type: 'subcommand' } & SubcommandInput)
	| { type: 'group'; name: string; description: string; subcommands: SubcommandInput[] };

export interface CommandInput {
	kind: CommandKind;
	name: string;
	description: string;
	options: OptionInput[];
	/** Subcommands and groups of the advanced editor; replaces `options` when set. */
	entries?: EntryInput[];
	/** Raw Discord options (subcommands, groups…); replaces `options` and `entries` when set. */
	optionsJson?: unknown;
	defaultMemberPermissions?: string;
	contexts: number[];
	integrationTypes: number[];
	nsfw: boolean;
	nameLocalizations?: JsonObject;
	descriptionLocalizations?: JsonObject;
}

export interface AutocompleteSource {
	/** Command path the option belongs to: `config set`. */
	path: string;
	option: string;
	/** Empty: the workflow answers through the Autocomplete output. */
	suggestions: Choice[];
}

export interface BuiltCommand {
	body: JsonObject;
	autocomplete: AutocompleteSource[];
}

const OPTION_TYPES: Readonly<Record<FlatOptionKind, OptionType>> = {
	string: OptionType.String,
	integer: OptionType.Integer,
	boolean: OptionType.Boolean,
	user: OptionType.User,
	channel: OptionType.Channel,
	role: OptionType.Role,
	mentionable: OptionType.Mentionable,
	number: OptionType.Number,
	attachment: OptionType.Attachment,
};

const COMMAND_TYPES: Readonly<Record<CommandKind, ApplicationCommandType>> = {
	slash: ApplicationCommandType.ChatInput,
	user: ApplicationCommandType.User,
	message: ApplicationCommandType.Message,
};

const FLAT_TYPES: ReadonlySet<number> = new Set(Object.values(OPTION_TYPES));
const CHOICE_TYPES: ReadonlySet<number> = new Set([
	OptionType.String,
	OptionType.Integer,
	OptionType.Number,
]);
const NUMERIC_TYPES: ReadonlySet<number> = new Set([OptionType.Integer, OptionType.Number]);

const SLASH_NAME = /^[-_\p{L}\p{N}]{1,32}$/u;
const MAX_OPTIONS = 25;
const MAX_CHOICES = 25;
const MAX_TEXT = 100;
/** Extension of an option: static autocomplete suggestions, removed before sending to Discord. */
const SUGGESTIONS = 'n8n_suggestions';

function fail(location: string, problem: string, hint?: string): never {
	throw new DiscordInputError(`${location}: ${problem}`, hint);
}

function checkSlashName(name: string, location: string): void {
	if (!SLASH_NAME.test(name)) {
		fail(
			location,
			`"${name}" is not a valid name`,
			'Use 1 to 32 letters, digits, "-" or "_", without spaces',
		);
	}
	if (name !== name.toLowerCase()) {
		fail(location, `"${name}" must be lowercase`, 'Slash command and option names are lowercase');
	}
}

function checkText(value: unknown, what: string, location: string, max = MAX_TEXT): void {
	if (typeof value !== 'string' || value.length < 1 || value.length > max) {
		fail(location, `the ${what} must be 1 to ${max} characters`);
	}
}

function checkChoices(choices: unknown, type: number, location: string): void {
	if (!Array.isArray(choices)) {
		return fail(location, 'choices must be an array');
	}
	if (choices.length > MAX_CHOICES) {
		fail(location, `at most ${MAX_CHOICES} choices (${choices.length} given)`);
	}
	choices.forEach((choice: unknown, index) => {
		const where = `${location} choice ${index + 1}`;
		if (!isJsonObject(choice)) {
			return fail(where, 'must be an object');
		}
		checkText(choice.name, 'name', where);
		if (type === OptionType.String) {
			checkText(choice.value, 'value', where);
		} else if (type === OptionType.Integer) {
			if (!Number.isInteger(choice.value)) {
				fail(where, 'the value must be an integer');
			}
		} else if (typeof choice.value !== 'number' || !Number.isFinite(choice.value)) {
			fail(where, 'the value must be a number');
		}
	});
}

function onlyFor(
	option: JsonObject,
	keys: readonly string[],
	allowed: ReadonlySet<number>,
	type: number,
	where: string,
): void {
	for (const key of keys) {
		if (option[key] !== undefined && !allowed.has(type)) {
			fail(where, `${key} does not apply to this option type`);
		}
	}
}

function validateFlatOption(option: JsonObject, where: string): void {
	const type = option.type;
	if (typeof type !== 'number' || !FLAT_TYPES.has(type)) {
		return fail(where, `unknown option type ${String(type)}`);
	}
	const hasChoices = Array.isArray(option.choices) && option.choices.length > 0;
	if (option.choices !== undefined && (hasChoices || !Array.isArray(option.choices))) {
		if (!CHOICE_TYPES.has(type)) {
			fail(where, 'only string, integer and number options have choices');
		}
		checkChoices(option.choices, type, where);
	}
	if (option.autocomplete === true) {
		if (!CHOICE_TYPES.has(type)) {
			fail(where, 'autocomplete only works on string, integer and number options');
		}
		if (hasChoices) {
			fail(where, 'an option cannot have both choices and autocomplete', 'Remove the choices');
		}
	}
	onlyFor(option, ['min_value', 'max_value'], NUMERIC_TYPES, type, where);
	onlyFor(option, ['min_length', 'max_length'], new Set([OptionType.String]), type, where);
	onlyFor(option, ['channel_types'], new Set([OptionType.Channel]), type, where);
	if (
		typeof option.min_value === 'number' &&
		typeof option.max_value === 'number' &&
		option.min_value > option.max_value
	) {
		fail(where, 'min_value is greater than max_value');
	}
	if (
		typeof option.min_length === 'number' &&
		typeof option.max_length === 'number' &&
		option.min_length > option.max_length
	) {
		fail(where, 'min_length is greater than max_length');
	}
}

type Container = 'command' | 'group' | 'subcommand';

function validateOptions(options: unknown, container: Container, location: string): void {
	if (!Array.isArray(options)) {
		return fail(location, 'options must be an array');
	}
	if (options.length > MAX_OPTIONS) {
		fail(location, `at most ${MAX_OPTIONS} options (${options.length} given)`);
	}
	const names = new Set<string>();
	let optionalSeen = false;
	let branches = 0;
	options.forEach((option: unknown, index) => {
		if (!isJsonObject(option)) {
			return fail(`${location} option ${index + 1}`, 'must be an object');
		}
		const name = typeof option.name === 'string' ? option.name : '';
		const where = `${location} option ${index + 1}${name === '' ? '' : ` ("${name}")`}`;
		checkSlashName(name, where);
		checkText(option.description, 'description', where);
		if (names.has(name)) {
			fail(where, 'the name is used twice at this level');
		}
		names.add(name);
		const type = option.type;
		if (type === OptionType.Subcommand || type === OptionType.SubcommandGroup) {
			branches += 1;
			if (container === 'subcommand') {
				fail(where, 'subcommands cannot be nested in a subcommand');
			}
			if (type === OptionType.SubcommandGroup && container !== 'command') {
				fail(where, 'a group can only be at the top level');
			}
			if (
				type === OptionType.SubcommandGroup &&
				(!Array.isArray(option.options) || option.options.length === 0)
			) {
				fail(where, 'a group needs at least one subcommand');
			}
			validateOptions(
				option.options ?? [],
				type === OptionType.Subcommand ? 'subcommand' : 'group',
				where,
			);
			return;
		}
		if (container === 'group') {
			fail(where, 'a group only contains subcommands');
		}
		validateFlatOption(option, where);
		if (option.required === true) {
			if (optionalSeen) {
				fail(where, 'required options must come before optional ones');
			}
		} else {
			optionalSeen = true;
		}
	});
	if (container === 'command' && branches > 0 && branches !== options.length) {
		fail(location, 'subcommands cannot be mixed with regular options');
	}
}

/** Checks a command body (built here or typed as raw JSON) against Discord's rules. */
export function validateCommandBody(body: JsonObject, location = 'Command'): void {
	const type = body.type === undefined ? ApplicationCommandType.ChatInput : body.type;
	if (type === ApplicationCommandType.ChatInput) {
		checkSlashName(typeof body.name === 'string' ? body.name : '', location);
		checkText(body.description, 'description', location);
		if (body.options !== undefined) {
			validateOptions(body.options, 'command', location);
		}
		return;
	}
	if (type !== ApplicationCommandType.User && type !== ApplicationCommandType.Message) {
		return fail(
			location,
			`unsupported command type ${String(type)}`,
			'Only slash (1), user (2) and message (3) commands are supported',
		);
	}
	checkText(body.name, 'name', location, 32);
	if (typeof body.description === 'string' && body.description !== '') {
		fail(location, 'context menu commands have no description');
	}
	if (Array.isArray(body.options) && body.options.length > 0) {
		fail(location, 'context menu commands have no options');
	}
}

/** Parses a JSON parameter: a string is parsed, an object or array is taken as is. */
export function parseJsonValue(raw: unknown, what: string): unknown {
	if (typeof raw !== 'string') {
		return raw;
	}
	let parsed: unknown;
	let failure: string | undefined;
	try {
		parsed = JSON.parse(raw);
	} catch (error) {
		failure = error instanceof Error ? error.message : String(error);
	}
	if (failure !== undefined) {
		return fail(what, failure);
	}
	return parsed;
}

function flatOptionBody(option: OptionInput): JsonObject {
	const body: JsonObject = {
		type: OPTION_TYPES[option.kind],
		name: option.name.trim(),
		description: option.description.trim(),
	};
	if (option.required) body.required = true;
	if (option.choices.length > 0) {
		body.choices = option.choices.map((choice) => ({ name: choice.name, value: choice.value }));
	}
	if (option.minValue !== undefined) body.min_value = option.minValue;
	if (option.maxValue !== undefined) body.max_value = option.maxValue;
	if (option.minLength !== undefined) body.min_length = option.minLength;
	if (option.maxLength !== undefined) body.max_length = option.maxLength;
	if (option.channelTypes.length > 0) body.channel_types = option.channelTypes;
	if (option.autocomplete) body.autocomplete = true;
	if (option.suggestions.length > 0) body[SUGGESTIONS] = option.suggestions;
	return body;
}

function subcommandBody(subcommand: SubcommandInput): JsonObject {
	const body: JsonObject = {
		type: OptionType.Subcommand,
		name: subcommand.name.trim(),
		description: subcommand.description.trim(),
	};
	if (subcommand.options.length > 0) body.options = subcommand.options.map(flatOptionBody);
	return body;
}

function entryBody(entry: EntryInput): JsonObject {
	if (entry.type === 'subcommand') {
		return subcommandBody(entry);
	}
	return {
		type: OptionType.SubcommandGroup,
		name: entry.name.trim(),
		description: entry.description.trim(),
		options: entry.subcommands.map(subcommandBody),
	};
}

function parseOptionsJson(raw: unknown): JsonObject[] {
	const parsed = parseJsonValue(raw, 'Options JSON');
	if (!Array.isArray(parsed)) {
		return fail('Options JSON', 'must be a JSON array of Discord options');
	}
	return parsed as JsonObject[];
}

export function autocompleteKey(path: string, option: string): string {
	return `${path}\n${option}`;
}

function normalizeSuggestion(raw: unknown, type: number, where: string): Choice {
	const entry = isJsonObject(raw) ? raw : { name: raw, value: raw };
	const name = typeof entry.name === 'string' || typeof entry.name === 'number' ? String(entry.name) : '';
	if (name === '') {
		return fail(where, 'a suggestion needs a name');
	}
	const value = entry.value ?? entry.name;
	if (type === OptionType.String) {
		return { name, value: String(value) };
	}
	const number = typeof value === 'string' && value.trim() === '' ? Number.NaN : Number(value);
	if (!Number.isFinite(number) || (type === OptionType.Integer && !Number.isInteger(number))) {
		return fail(where, `the suggestion "${name}" needs a numeric value`);
	}
	return { name, value: number };
}

/** Removes the suggestion extension from the options and lists the autocomplete sources. */
function extractSources(
	options: JsonObject[],
	path: string,
	sources: AutocompleteSource[],
): JsonObject[] {
	return options.map((option) => {
		const name = String(option.name);
		if (option.type === OptionType.Subcommand || option.type === OptionType.SubcommandGroup) {
			return option.options === undefined
				? option
				: {
						...option,
						options: extractSources(objects(option.options), `${path} ${name}`, sources),
					};
		}
		const raw = option[SUGGESTIONS];
		const where = `Option "${name}"`;
		if (option.autocomplete === true) {
			const suggestions = Array.isArray(raw)
				? raw.map((entry: unknown) => normalizeSuggestion(entry, Number(option.type), where))
				: [];
			sources.push({ path, option: name, suggestions });
		} else if (raw !== undefined) {
			fail(where, 'suggestions need Autocomplete to be on');
		}
		return withoutKeys(option, [SUGGESTIONS]);
	});
}

function localizations(value: JsonObject | undefined): JsonObject | undefined {
	return value !== undefined && Object.keys(value).length > 0 ? value : undefined;
}

/** The body Discord receives for the command, plus where autocomplete answers come from. */
export function buildCommand(input: CommandInput): BuiltCommand {
	const name = input.name.trim();
	const body: JsonObject = { type: COMMAND_TYPES[input.kind], name };
	if (input.kind === 'slash') {
		body.description = input.description.trim();
		let options: JsonObject[];
		if (input.optionsJson !== undefined) {
			options = parseOptionsJson(input.optionsJson);
		} else if (input.entries !== undefined) {
			options = input.entries.map(entryBody);
		} else {
			options = input.options.map(flatOptionBody);
		}
		if (options.length > 0) {
			body.options = options;
		}
	}
	if (input.defaultMemberPermissions !== undefined && input.defaultMemberPermissions !== '') {
		if (!/^\d+$/.test(input.defaultMemberPermissions)) {
			fail('Default Member Permissions', 'must be a permission bit field made of digits only');
		}
		body.default_member_permissions = input.defaultMemberPermissions;
	}
	if (input.contexts.length > 0) body.contexts = input.contexts;
	if (input.integrationTypes.length > 0) body.integration_types = input.integrationTypes;
	if (input.nsfw) body.nsfw = true;
	const nameLocalizations = localizations(input.nameLocalizations);
	if (nameLocalizations) body.name_localizations = nameLocalizations;
	const descriptionLocalizations = localizations(input.descriptionLocalizations);
	if (descriptionLocalizations) body.description_localizations = descriptionLocalizations;

	validateCommandBody(body);
	const sources: AutocompleteSource[] = [];
	if (Array.isArray(body.options)) {
		body.options = extractSources(objects(body.options), name, sources);
	}
	return { body, autocomplete: sources };
}

const ADDED_BY_DISCORD = [
	'id',
	'application_id',
	'guild_id',
	'version',
	'default_permission',
	'dm_permission',
	'handler',
	'name_localized',
	'description_localized',
];
/** When the definition does not set them, Discord's own defaults must not count as a change. */
const UNSET_MEANS_DEFAULT = [
	'default_member_permissions',
	'contexts',
	'integration_types',
	'name_localizations',
	'description_localizations',
];
const NUMERIC_SETS = new Set(['contexts', 'integration_types', 'channel_types']);

/** Drops what Discord treats as "not set" (null, false, '', empty) so two forms compare equal. */
function canonical(value: unknown, key?: string): unknown {
	if (Array.isArray(value)) {
		const items = value.map((item: unknown) => canonical(item)).filter((item) => item !== undefined);
		if (key !== undefined && NUMERIC_SETS.has(key)) {
			items.sort((a, b) => Number(a) - Number(b));
		}
		return items.length === 0 ? undefined : items;
	}
	if (isJsonObject(value)) {
		const result: JsonObject = {};
		for (const [name, entry] of Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) {
			const cleaned = canonical(entry, name);
			if (cleaned !== undefined) {
				result[name] = cleaned;
			}
		}
		return Object.keys(result).length === 0 ? undefined : result;
	}
	return value === null || value === undefined || value === false || value === '' ? undefined : value;
}

/** Whether the command registered on Discord already matches the definition we would send. */
export function sameDefinition(desired: JsonObject, live: JsonObject): boolean {
	const wanted = (canonical(desired) ?? {}) as JsonObject;
	const actual = (canonical(withoutKeys(live, ADDED_BY_DISCORD)) ?? {}) as JsonObject;
	for (const key of UNSET_MEANS_DEFAULT) {
		if (!(key in wanted)) {
			delete actual[key];
		}
	}
	return JSON.stringify(wanted) === JSON.stringify(actual);
}
