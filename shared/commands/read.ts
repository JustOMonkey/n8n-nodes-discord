import { DiscordInputError } from '../api/errors';
import { flag, integer, record, records, text, type ParameterSource } from '../builders/params';
import { isJsonObject, type JsonObject } from '../events/json';
import {
	parseJsonValue,
	type Choice,
	type CommandInput,
	type CommandKind,
	type EntryInput,
	type FlatOptionKind,
	type SubcommandInput,
	type OptionInput,
} from './definition';

const KINDS: readonly FlatOptionKind[] = [
	'string',
	'integer',
	'boolean',
	'user',
	'channel',
	'role',
	'mentionable',
	'number',
	'attachment',
];

function numbers(value: unknown): number[] {
	return Array.isArray(value)
		? value.filter((item): item is number => typeof item === 'number')
		: [];
}

function pairs(value: unknown, key: string, numeric: boolean): Choice[] {
	return records(value, key).map((entry) => {
		const name = text(entry.name) ?? '';
		const raw = typeof entry.value === 'string' ? entry.value : '';
		return { name, value: numeric && raw.trim() !== '' && !Number.isNaN(Number(raw)) ? Number(raw) : raw };
	});
}

function finite(value: unknown): number | undefined {
	return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function readOption(entry: JsonObject): OptionInput {
	const kind = KINDS.find((candidate) => candidate === entry.kind) ?? 'string';
	const numeric = kind === 'integer' || kind === 'number';
	const limits = record(entry.limits);
	const option: OptionInput = {
		kind,
		name: text(entry.name) ?? '',
		description: text(entry.description) ?? '',
		required: flag(entry.required),
		choices: pairs(entry.choices, 'choice', numeric),
		channelTypes: numbers(entry.channelTypes),
		autocomplete: flag(entry.autocomplete),
		suggestions: pairs(entry.suggestions, 'suggestion', false),
	};
	const optional = {
		minValue: kind === 'integer' ? integer(limits.minValue) : finite(limits.minValue),
		maxValue: kind === 'integer' ? integer(limits.maxValue) : finite(limits.maxValue),
		minLength: integer(limits.minLength),
		maxLength: integer(limits.maxLength),
	};
	for (const [name, value] of Object.entries(optional)) {
		if (value !== undefined) Object.assign(option, { [name]: value });
	}
	return option;
}

function readOptions(value: unknown): OptionInput[] {
	return records(value, 'option').map(readOption);
}

function readSubcommand(entry: JsonObject): SubcommandInput {
	return {
		name: text(entry.name) ?? '',
		description: text(entry.description) ?? '',
		options: readOptions(entry.options),
	};
}

function readEntry(entry: JsonObject): EntryInput {
	if (entry.entryType === 'group') {
		return {
			type: 'group',
			name: text(entry.name) ?? '',
			description: text(entry.description) ?? '',
			subcommands: records(entry.subcommands, 'subcommand').map(readSubcommand),
		};
	}
	return { type: 'subcommand', ...readSubcommand(entry) };
}

function readLocalizations(raw: unknown, what: string): JsonObject | undefined {
	if (raw === undefined || raw === '') {
		return undefined;
	}
	const parsed = parseJsonValue(raw, what);
	if (!isJsonObject(parsed)) {
		throw new DiscordInputError(`${what} must be a JSON object such as {"fr": "…"}`);
	}
	return parsed;
}

/** The command typed in the node parameters, before validation (see buildCommand). */
export function readCommandInput(
	source: ParameterSource,
	itemIndex: number,
	kind: CommandKind,
): CommandInput {
	const get = (name: string, fallback: unknown): unknown =>
		source.getNodeParameter(name, itemIndex, fallback);
	const advanced = record(get('commandAdvanced', {}));
	const slash = kind === 'slash';
	const json = slash && get('commandOptionsMode', 'ui') === 'json';
	const structured = slash && !json && get('commandAdvancedMode', false) === true;
	const input: CommandInput = {
		kind,
		name: text(get('commandName', '')) ?? '',
		description: slash ? (text(get('commandDescription', '')) ?? '') : '',
		options:
			slash && !json && !structured ? readOptions(get('commandOptions', {})) : [],
		contexts: numbers(advanced.contexts),
		integrationTypes: numbers(advanced.integrationTypes),
		nsfw: flag(advanced.nsfw),
	};
	if (structured) {
		input.entries = records(get('commandEntries', {}), 'entry').map(readEntry);
	}
	if (json) {
		input.optionsJson = get('commandOptionsJson', '[]');
	}
	const permissions = text(advanced.defaultMemberPermissions)?.trim();
	if (permissions !== undefined) {
		input.defaultMemberPermissions = permissions;
	}
	const names = readLocalizations(advanced.nameLocalizations, 'Name Localizations');
	if (names !== undefined) input.nameLocalizations = names;
	const descriptions = readLocalizations(advanced.descriptionLocalizations, 'Description Localizations');
	if (descriptions !== undefined) input.descriptionLocalizations = descriptions;
	return input;
}
