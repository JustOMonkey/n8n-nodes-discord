import { describe, expect, it } from 'vitest';
import { computeChanges } from '../../shared/events/diff';

describe('computeChanges', () => {
	it('lists the keys of the new payload whose value changed, sorted', () => {
		expect(
			computeChanges(
				{ id: '1', name: 'a', roles: ['r1'], topic: 'x' },
				{ id: '1', roles: ['r1', 'r2'], name: 'b' },
			),
		).toEqual(['name', 'roles']);
	});

	it('compares nested values deeply', () => {
		expect(computeChanges({ user: { id: '1' } }, { user: { id: '1' } })).toEqual([]);
		expect(computeChanges({ user: { id: '1' } }, { user: { id: '2' } })).toEqual(['user']);
	});

	it('reports keys that did not exist before', () => {
		expect(computeChanges({}, { nick: 'Bob' })).toEqual(['nick']);
	});
});
