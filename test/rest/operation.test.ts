import { describe, expect, it } from 'vitest';
import {
	defaultOutput,
	listOperation,
	perform,
	readReason,
	restOperation,
} from '../../nodes/DiscordBot/rest/operation';
import { fakeContext } from '../helpers/fakeContext';
import { FakeRest } from '../helpers/fakeRest';

const echo = restOperation({
	value: 'echo',
	name: 'Echo',
	action: 'Echo',
	description: 'Test',
	audit: true,
	request: () => ({ method: 'DELETE', route: '/things/1', ids: { id: '1' } }),
});

describe('restOperation', () => {
	it('adds the Reason parameter to audited operations only', () => {
		expect(echo.properties.map((property) => property.name)).toEqual(['reason']);
		const plain = restOperation({
			value: 'x',
			name: 'X',
			action: 'X',
			description: 'x',
			request: () => ({ method: 'GET', route: '/x' }),
		});
		expect(plain.properties).toEqual([]);
	});

	it('sends the reason as an option, not in the body', async () => {
		const rest = new FakeRest();
		await echo.execute(fakeContext({ reason: '  spam  ' }, { rest }), 0);
		expect(rest.calls).toEqual([{ method: 'DELETE', route: '/things/1', reason: 'spam' }]);
	});

	it('answers { success: true, ...ids } when Discord sends no content', async () => {
		const rest = new FakeRest().respond('DELETE', '/things/1', new ArrayBuffer(0));
		expect(await echo.execute(fakeContext({}, { rest }), 0)).toEqual([
			{ json: { success: true, id: '1' } },
		]);
	});

	it('returns one item per element of a list and the object of a single answer', () => {
		const request = { method: 'GET' as const, route: '/x' as const };
		expect(defaultOutput([{ id: '1' }, { id: '2' }], request)).toEqual([
			{ json: { id: '1' } },
			{ json: { id: '2' } },
		]);
		expect(defaultOutput({ id: '1' }, request)).toEqual([{ json: { id: '1' } }]);
	});

	it('sends the query without undefined values', async () => {
		const rest = new FakeRest();
		await perform(rest as never, {
			method: 'GET',
			route: '/x',
			query: { limit: 5, after: undefined, flag: true },
		});
		expect(rest.calls).toEqual([{ method: 'GET', route: '/x', query: { limit: '5', flag: 'true' } }]);
	});
});

describe('readReason', () => {
	it('is undefined when empty and refuses more than 512 characters', () => {
		expect(readReason(fakeContext({ reason: '  ' }), 0)).toBeUndefined();
		expect(() => readReason(fakeContext({ reason: 'x'.repeat(513) }), 0)).toThrow(/512/);
	});
});

describe('listOperation', () => {
	const people = listOperation({
		value: 'getMany',
		name: 'Get Many',
		action: 'Get many',
		description: 'Test',
		pageSize: 3,
		page: (_context, _itemIndex, cursor, size) => ({
			method: 'GET',
			route: '/people',
			query: { limit: size, after: cursor },
		}),
		nextCursor: (page) => String(page[page.length - 1].id),
	});

	it('offers Return All and Limit', () => {
		expect(people.properties.map((property) => property.name)).toEqual(['returnAll', 'limit']);
	});

	it('asks only for what the limit needs', async () => {
		const rest = new FakeRest().respond('GET', '/people', [{ id: '1' }, { id: '2' }]);
		const result = await people.execute(fakeContext({ returnAll: false, limit: 2 }, { rest }), 0);
		expect(rest.calls).toEqual([{ method: 'GET', route: '/people', query: { limit: '2' } }]);
		expect(result).toEqual([{ json: { id: '1' } }, { json: { id: '2' } }]);
	});

	it('follows the cursor with Return All until a short page', async () => {
		const rest = new FakeRest().respond('GET', '/people', (call) =>
			call.query?.after === undefined
				? [{ id: '1' }, { id: '2' }, { id: '3' }]
				: [{ id: '4' }],
		);
		const result = await people.execute(fakeContext({ returnAll: true }, { rest }), 0);
		expect(rest.calls.map((call) => call.query)).toEqual([
			{ limit: '3' },
			{ limit: '3', after: '3' },
		]);
		expect(result).toHaveLength(4);
	});
});
