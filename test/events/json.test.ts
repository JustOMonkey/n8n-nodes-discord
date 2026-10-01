import { describe, expect, it } from 'vitest';
import {
	getObject,
	getString,
	isJsonObject,
	objects,
	strings,
	withoutKeys,
} from '../../shared/events/json';

describe('json helpers', () => {
	it('recognises plain objects only', () => {
		expect(isJsonObject({})).toBe(true);
		expect(isJsonObject([])).toBe(false);
		expect(isJsonObject(null)).toBe(false);
		expect(isJsonObject('x')).toBe(false);
	});

	it('reads typed values safely', () => {
		const source = { name: 'a', count: 1, nested: { id: '1' } };
		expect(getString(source, 'name')).toBe('a');
		expect(getString(source, 'count')).toBeUndefined();
		expect(getString(undefined, 'name')).toBeUndefined();
		expect(getObject(source, 'nested')).toEqual({ id: '1' });
		expect(getObject(source, 'name')).toBeUndefined();
	});

	it('filters arrays by element type', () => {
		expect(objects([{ a: 1 }, 'x', null, [1]])).toEqual([{ a: 1 }]);
		expect(objects('nope')).toEqual([]);
		expect(strings(['a', 1, 'b'])).toEqual(['a', 'b']);
	});

	it('drops the given keys without mutating the source', () => {
		const source = { a: 1, b: 2, c: 3 };
		expect(withoutKeys(source, ['b'])).toEqual({ a: 1, c: 3 });
		expect(source).toEqual({ a: 1, b: 2, c: 3 });
	});
});
