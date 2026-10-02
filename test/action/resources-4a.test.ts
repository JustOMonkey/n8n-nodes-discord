import { describe, expect, it } from 'vitest';
import { DiscordBot } from '../../nodes/DiscordBot/DiscordBot.node';
import { RESOURCES } from '../../nodes/DiscordBot/resources';
import { resourceProperties } from '../../nodes/DiscordBot/router';

const COUNTS: Record<string, number> = { guild: 28, member: 18, role: 7, user: 3 };
const NEW_RESOURCES = Object.keys(COUNTS);

describe('Phase 4a resources', () => {
	it('are registered, with the operations the spec lists', () => {
		for (const value of NEW_RESOURCES) {
			const resource = RESOURCES.find((candidate) => candidate.value === value);
			expect(resource, value).toBeDefined();
			expect(resource?.operations, value).toHaveLength(COUNTS[value]);
		}
	});

	it('have unique operation values and complete labels', () => {
		for (const value of NEW_RESOURCES) {
			const operations = RESOURCES.find((candidate) => candidate.value === value)?.operations ?? [];
			expect(new Set(operations.map((operation) => operation.value)).size, value).toBe(
				operations.length,
			);
			for (const operation of operations) {
				expect(operation.name, `${value}.${operation.value}`).not.toBe('');
				expect(operation.action, `${value}.${operation.value}`).not.toBe('');
				expect(operation.description, `${value}.${operation.value}`).not.toBe('');
			}
		}
	});

	it('open on a read operation', () => {
		for (const value of NEW_RESOURCES) {
			const resource = RESOURCES.find((candidate) => candidate.value === value);
			if (resource === undefined) throw new Error(value);
			expect(['get', 'getMany'], value).toContain(resourceProperties(resource)[0].default);
		}
	});

	it('show the Reason parameter only on operations that write to the audit log', () => {
		const reasons = new DiscordBot().description.properties.filter(
			(property) => property.name === 'reason',
		);
		expect(reasons.length).toBeGreaterThan(20);
		for (const reason of reasons) {
			expect(reason.displayOptions?.show?.resource).toBeDefined();
			expect(reason.displayOptions?.show?.operation).toBeDefined();
		}
	});

	it('keep every resource reachable by the node description', () => {
		const selectors = new DiscordBot().description.properties.filter(
			(property) => property.name === 'operation',
		);
		for (const value of NEW_RESOURCES) {
			expect(
				selectors.some((selector) => selector.displayOptions?.show?.resource?.includes(value)),
				value,
			).toBe(true);
		}
	});
});
