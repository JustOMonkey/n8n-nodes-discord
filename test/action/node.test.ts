import type { INodeProperties, INodePropertyOptions } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';
import { DiscordBot } from '../../nodes/DiscordBot/DiscordBot.node';

const description = new DiscordBot().description;
const property = (name: string, resource?: string): INodeProperties | undefined =>
	description.properties.find(
		(candidate) =>
			candidate.name === name &&
			(resource === undefined ||
				candidate.displayOptions?.show?.resource?.includes(resource) === true),
	);

describe('Discord Bot node description', () => {
	it('is named so the trigger merges with it in the nodes panel', () => {
		expect(description.name).toBe('discordBot');
		expect(description.displayName).toBe('Discord Bot');
		expect(description.usableAsTool).toBe(true);
	});

	it('lists resources alphabetically', () => {
		const options = (property('resource')?.options ?? []) as INodePropertyOptions[];
		const names = options.map((option) => option.name);
		expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
	});

	it('gives every operation an action label', () => {
		const operations = description.properties.filter((candidate) => candidate.name === 'operation');
		for (const selector of operations) {
			for (const option of (selector.options ?? []) as INodePropertyOptions[]) {
				expect(option.action, String(option.value)).toMatch(/^[A-Z]/);
			}
		}
	});

	it('does not ask for a credential for utility operations', () => {
		expect(description.credentials?.[0].displayOptions).toEqual({
			hide: { resource: ['utility'] },
		});
	});
});
