import type { INodeProperties, INodePropertyOptions } from 'n8n-workflow';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { DiscordBotTrigger } from '../../nodes/DiscordBotTrigger/DiscordBotTrigger.node';
import { interactionOutputs, triggerProperties } from '../../nodes/DiscordBotTrigger/description';
import { CATEGORIES } from '../../shared/events/categories';
import { EVENT_CATALOG, type FilterKey } from '../../shared/events/catalog';
import { FILTER_FIELDS } from '../../shared/events/filters';

const property = (name: string) => triggerProperties.find((candidate) => candidate.name === name);
const eventOptions = () => (property('event')?.options ?? []) as INodePropertyOptions[];
const filterOptions = () => (property('filters')?.options ?? []) as INodeProperties[];

describe('Discord Bot Trigger description', () => {
	it('has a single event parameter, which is what the nodes panel lists triggers from', () => {
		expect(triggerProperties.filter((candidate) => candidate.name === 'event')).toHaveLength(1);
		expect(property('category')).toBeUndefined();
	});

	it('labels every event for the triggers list of the nodes panel', () => {
		const created = eventOptions().find((option) => option.value === 'messageCreate');
		expect(created?.action).toBe('On message created');
		for (const option of eventOptions()) {
			expect(option.action, String(option.value)).toMatch(/^On [a-z0-9]/);
			expect(option.action, String(option.value)).not.toContain('(derived)');
		}
	});

	it('offers every catalog event exactly once, sorted by "Category: Label"', () => {
		expect(eventOptions().map((option) => option.value).sort()).toEqual(
			EVENT_CATALOG.map((definition) => definition.name).sort(),
		);
		const names = eventOptions().map((option) => option.name);
		expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
	});

	it('prefixes each event with its category, so the categories group in the list', () => {
		const categoryNames = new Map<string, string>(
			CATEGORIES.map((category) => [category.value, category.name]),
		);
		for (const option of eventOptions()) {
			const definition = EVENT_CATALOG.find((entry) => entry.name === option.value);
			expect(option.name).toBe(
				`${categoryNames.get(definition?.category ?? '')}: ${definition?.displayName}`,
			);
		}
		expect(eventOptions().find((option) => option.value === 'guildMemberAdd')?.name).toBe(
			'Server: Member Joined',
		);
	});

	it('shows the derived label on computed events only', () => {
		for (const option of eventOptions()) {
			const definition = EVENT_CATALOG.find((entry) => entry.name === option.value);
			expect(option.name.endsWith(' (derived)'), String(option.value)).toBe(
				definition?.kind === 'derived',
			);
		}
	});

	it('defaults to an existing event', () => {
		expect(eventOptions().map((option) => option.value)).toContain(property('event')?.default);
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

const COMPONENT_EVENTS = ['buttonClick', 'selectMenu', 'modalSubmit'];
const INTERACTION_EVENTS = [...COMPONENT_EVENTS, 'slashCommand', 'userCommand', 'messageCommand'];
const optionValues = (properties: INodeProperties | undefined) =>
	((properties?.options ?? []) as INodePropertyOptions[]).map((option) => option.value);

describe('interaction parameters', () => {
	it('shows routing and acknowledgement only for interaction events', () => {
		expect(property('routing')?.displayOptions?.show?.event).toEqual(INTERACTION_EVENTS);
		expect(property('ack')?.displayOptions?.show?.event).toEqual(COMPONENT_EVENTS);
		expect(property('rules')?.displayOptions?.show).toMatchObject({
			event: INTERACTION_EVENTS,
			routing: ['rules'],
		});
		expect(property('fallback')?.displayOptions?.show).toMatchObject({ routing: ['rules'] });
	});

	it('shows the reply and modal builders for their acknowledgement', () => {
		expect(property('content')?.displayOptions?.show).toMatchObject({
			event: INTERACTION_EVENTS,
			ack: ['reply'],
		});
		expect(property('modalFields')?.displayOptions?.show).toMatchObject({
			event: ['buttonClick', 'selectMenu', 'slashCommand', 'userCommand', 'messageCommand'],
			ack: ['modal'],
		});
	});

	it('offers every acknowledgement and per-rule override', () => {
		expect(optionValues(property('ack'))).toEqual([
			'deferReply',
			'deferUpdate',
			'reply',
			'modal',
			'workflow',
		]);
		const ruleFields = ((property('rules')?.options ?? [])[0] as { values: INodeProperties[] })
			.values;
		expect(optionValues(ruleFields.find((field) => field.name === 'ack'))).toEqual([
			'deferReply',
			'deferReplyEphemeral',
			'deferUpdate',
			'default',
			'workflow',
		]);
	});
});

describe('interactionOutputs', () => {
	it('gives one output per rule plus the fallback', () => {
		expect(
			interactionOutputs({
				event: 'buttonClick',
				routing: 'rules',
				rules: { rule: [{ outputName: 'Yes' }, { outputName: '' }] },
				fallback: true,
			}),
		).toEqual([
			{ type: 'main', displayName: 'Yes' },
			{ type: 'main', displayName: 'Rule 2' },
			{ type: 'main', displayName: 'Fallback' },
		]);
	});

	it('keeps one output otherwise', () => {
		expect(
			interactionOutputs({
				event: 'messageCreate',
				routing: 'rules',
				rules: { rule: [{ outputName: 'Yes' }] },
			}),
		).toEqual([{ type: 'main' }]);
		expect(interactionOutputs({ event: 'buttonClick', routing: 'single' })).toEqual([
			{ type: 'main' },
		]);
		expect(interactionOutputs({ event: 'buttonClick', routing: 'rules', rules: {} })).toEqual([
			{ type: 'main' },
		]);
	});

	it('is evaluated by n8n from the node description', () => {
		const outputs = new DiscordBotTrigger().description.outputs;
		expect(typeof outputs).toBe('string');
		const body = String(outputs).slice(3, -2);
		// A fresh context proves the function uses nothing outside its own source.
		const evaluate = ($parameter: object): unknown => runInNewContext(body, { $parameter });
		expect(
			evaluate({
				event: 'buttonClick',
				routing: 'rules',
				rules: { rule: [{ outputName: 'No' }] },
				fallback: false,
			}),
		).toEqual([{ type: 'main', displayName: 'No' }]);
	});
});
