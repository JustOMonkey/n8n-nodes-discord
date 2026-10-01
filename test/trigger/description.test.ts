import type { INodeProperties, INodePropertyOptions } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';
import { triggerProperties } from '../../nodes/DiscordBotTrigger/description';
import { EVENT_CATALOG, type FilterKey } from '../../shared/events/catalog';
import { FILTER_FIELDS } from '../../shared/events/filters';

const property = (name: string) => triggerProperties.find((candidate) => candidate.name === name);
const filterOptions = () => (property('filters')?.options ?? []) as INodeProperties[];

describe('Discord Bot Trigger description', () => {
	it('labels every event for the triggers list of the nodes panel', () => {
		const options = (property('event')?.options ?? []) as INodePropertyOptions[];
		const created = options.find((option) => option.value === 'messageCreate');
		expect(created?.action).toBe('On message created');
		for (const option of options) {
			expect(option.action, String(option.value)).toMatch(/^On [a-z0-9]/);
		}
	});

	it('offers every catalog event once, sorted by label', () => {
		const options = (property('event')?.options ?? []) as INodePropertyOptions[];
		expect(options.map((option) => option.value).sort()).toEqual(
			EVENT_CATALOG.map((definition) => definition.name).sort(),
		);
		const labels = options.map((option) => option.name);
		expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b)));
	});

	it('defaults to an existing event', () => {
		expect(EVENT_CATALOG.some((definition) => definition.name === property('event')?.default)).toBe(
			true,
		);
	});

	it('exposes exactly the filter fields the parser reads', () => {
		expect(
			filterOptions()
				.map((option) => option.name)
				.sort(),
		).toEqual(Object.values(FILTER_FIELDS).flat().sort());
	});

	it('shows each filter only for the events supporting it', () => {
		for (const [key, fields] of Object.entries(FILTER_FIELDS)) {
			const expected = EVENT_CATALOG.filter((definition) =>
				definition.filters.includes(key as FilterKey),
			).map((definition) => definition.name);
			for (const field of fields) {
				const option = filterOptions().find((candidate) => candidate.name === field);
				expect(option?.displayOptions?.show?.['/event']).toEqual(expected);
			}
		}
	});

	it('lists filter and option fields alphabetically', () => {
		const filterLabels = filterOptions().map((option) => option.displayName);
		expect(filterLabels).toEqual([...filterLabels].sort((a, b) => a.localeCompare(b)));
		const optionLabels = ((property('options')?.options ?? []) as INodeProperties[]).map(
			(option) => option.displayName,
		);
		expect(optionLabels).toEqual([...optionLabels].sort((a, b) => a.localeCompare(b)));
	});

	it('ignores the bot itself by default', () => {
		const options = (property('options')?.options ?? []) as INodeProperties[];
		expect(options.find((option) => option.name === 'ignoreSelf')?.default).toBe(true);
	});
});
