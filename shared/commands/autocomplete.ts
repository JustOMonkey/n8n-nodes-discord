import { DiscordInputError } from '../api/errors';
import { isJsonObject } from '../events/json';
import { parseJsonValue, type Choice } from './definition';

const MAX_CHOICES = 25;
const MAX_TEXT = 100;

function clip(choice: Choice): Choice {
	return {
		name: choice.name.slice(0, MAX_TEXT),
		value: typeof choice.value === 'string' ? choice.value.slice(0, MAX_TEXT) : choice.value,
	};
}

/** Static suggestions matching what the user typed: names starting with it first, then containing it. */
export function filterSuggestions(suggestions: readonly Choice[], typed: string): Choice[] {
	const needle = typed.trim().toLowerCase();
	if (needle === '') {
		return suggestions.slice(0, MAX_CHOICES).map(clip);
	}
	const starting: Choice[] = [];
	const containing: Choice[] = [];
	for (const suggestion of suggestions) {
		const name = suggestion.name.toLowerCase();
		if (name.startsWith(needle)) {
			starting.push(suggestion);
		} else if (name.includes(needle)) {
			containing.push(suggestion);
		}
	}
	return [...starting, ...containing].slice(0, MAX_CHOICES).map(clip);
}

function toChoice(entry: unknown, index: number): Choice {
	const where = `Choices: item ${index + 1}`;
	const source = isJsonObject(entry) ? entry : { value: entry };
	const value = source.value ?? source.name;
	if (typeof value !== 'string' && typeof value !== 'number') {
		throw new DiscordInputError(`${where} needs a value that is a string or a number`);
	}
	const name = source.name === undefined ? String(value) : String(source.name);
	if (name === '') {
		throw new DiscordInputError(`${where} has an empty name`);
	}
	return { name, value };
}

/** Choices given to an Autocomplete Choices answer; the first 25 are kept. */
export function normalizeChoices(raw: unknown): Choice[] {
	const parsed = parseJsonValue(raw, 'Choices');
	if (!Array.isArray(parsed)) {
		throw new DiscordInputError(
			'Choices must be an array',
			'Give strings, numbers or { "name": …, "value": … } pairs',
		);
	}
	return parsed.slice(0, MAX_CHOICES).map((entry, index) => clip(toChoice(entry, index)));
}
