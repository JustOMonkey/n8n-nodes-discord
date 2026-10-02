import { describe, expect, it } from 'vitest';
import { filterSuggestions, normalizeChoices } from '../../shared/commands/autocomplete';
import { autocompleteResponse } from '../../shared/interactions/respond';

const THEMES = [
	{ name: 'Dark', value: 'dark' },
	{ name: 'Light', value: 'light' },
	{ name: 'Midnight dark', value: 'midnight' },
];

describe('filterSuggestions', () => {
	it('lists everything for an empty input', () => {
		expect(filterSuggestions(THEMES, '')).toEqual(THEMES);
	});

	it('puts names starting with the input first, then names containing it, ignoring case', () => {
		expect(filterSuggestions(THEMES, 'DARK')).toEqual([
			{ name: 'Dark', value: 'dark' },
			{ name: 'Midnight dark', value: 'midnight' },
		]);
	});

	it('returns nothing when nothing matches and caps the list at 25', () => {
		expect(filterSuggestions(THEMES, 'zzz')).toEqual([]);
		const many = Array.from({ length: 40 }, (_, index) => ({ name: `n${index}`, value: `v${index}` }));
		expect(filterSuggestions(many, 'n')).toHaveLength(25);
	});

	it('cuts names and string values to 100 characters', () => {
		const [choice] = filterSuggestions([{ name: 'x'.repeat(150), value: 'y'.repeat(150) }], '');
		expect(choice.name).toHaveLength(100);
		expect(String(choice.value)).toHaveLength(100);
	});
});

describe('normalizeChoices', () => {
	it('accepts strings, numbers and name/value pairs, from an array or a JSON string', () => {
		expect(normalizeChoices(['a', 2, { name: 'B', value: 'b' }])).toEqual([
			{ name: 'a', value: 'a' },
			{ name: '2', value: 2 },
			{ name: 'B', value: 'b' },
		]);
		expect(normalizeChoices('["x"]')).toEqual([{ name: 'x', value: 'x' }]);
	});

	it('cuts names and string values of an answer to 100 characters', () => {
		const long = 'x'.repeat(150);
		expect(normalizeChoices([{ name: long, value: long }])).toEqual([
			{ name: 'x'.repeat(100), value: 'x'.repeat(100) },
		]);
	});

	it('uses the value as name when the name is missing and keeps at most 25', () => {
		expect(normalizeChoices([{ value: 'k' }])).toEqual([{ name: 'k', value: 'k' }]);
		expect(normalizeChoices(Array.from({ length: 30 }, (_, index) => `c${index}`))).toHaveLength(25);
	});

	it('rejects anything else with a clear message', () => {
		expect(() => normalizeChoices('{}')).toThrow(/array/);
		expect(() => normalizeChoices([{ name: 'a', value: {} }])).toThrow(/string or a number/);
		expect(() => normalizeChoices('{oops')).toThrow(/Choices/);
	});
});

describe('autocompleteResponse', () => {
	it('is an autocomplete result (type 8)', () => {
		expect(autocompleteResponse([{ name: 'A', value: 'a' }])).toEqual({
			type: 8,
			data: { choices: [{ name: 'A', value: 'a' }] },
		});
	});
});
