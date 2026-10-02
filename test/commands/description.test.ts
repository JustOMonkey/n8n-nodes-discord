import { describe, expect, it } from 'vitest';
import { commandProperties } from '../../shared/commands/description';

describe('commandProperties', () => {
	const properties = commandProperties({
		name: { event: ['slashCommand'] },
		definition: { event: ['slashCommand'], commandMode: ['register'] },
		slash: { event: ['slashCommand'], commandMode: ['register'] },
	});
	const byName = (name: string) => properties.find((property) => property.name === name);

	it('shows the name in every mode and the definition only when registering', () => {
		expect(byName('commandName')?.displayOptions?.show).toEqual({ event: ['slashCommand'] });
		expect(byName('commandAdvanced')?.displayOptions?.show).toEqual({
			event: ['slashCommand'],
			commandMode: ['register'],
		});
	});

	it('shows the options editor only in editor mode and the JSON only in JSON mode', () => {
		expect(byName('commandOptions')?.displayOptions?.show).toMatchObject({
			commandOptionsMode: ['ui'],
		});
		expect(byName('commandOptionsJson')?.displayOptions?.show).toMatchObject({
			commandOptionsMode: ['json'],
		});
	});

	it('swaps the flat options for the entries editor with Advanced Mode', () => {
		expect(byName('commandOptions')?.displayOptions?.show).toMatchObject({
			commandAdvancedMode: [false],
		});
		expect(byName('commandEntries')?.displayOptions?.show).toMatchObject({
			commandOptionsMode: ['ui'],
			commandAdvancedMode: [true],
		});
		const entry = (byName('commandEntries')?.options?.[0] as { values: Array<{ name: string; options?: Array<{ value: string }> }> })
			.values;
		expect(entry.find((value) => value.name === 'entryType')?.options?.map((o) => o.value)).toEqual([
			'subcommand',
			'group',
		]);
		expect(entry.map((value) => value.name)).toEqual(
			expect.arrayContaining(['name', 'description', 'options', 'subcommands']),
		);
	});

	it('offers the nine flat option types', () => {
		const collection = byName('commandOptions');
		const values = (collection?.options?.[0] as { values: Array<{ name: string; options?: Array<{ value: string }> }> })
			.values;
		const kinds = values.find((value) => value.name === 'kind')?.options?.map((option) => option.value);
		expect(kinds).toEqual([
			'attachment',
			'boolean',
			'channel',
			'integer',
			'mentionable',
			'number',
			'role',
			'string',
			'user',
		]);
	});
});
