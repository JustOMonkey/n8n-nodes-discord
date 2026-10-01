import { describe, expect, it, vi } from 'vitest';
import { collectPages } from '../../shared/api/paginate';

/** 250 numbered items served newest first, with `before` cursors like Discord messages. */
function fakeSource() {
	const all = Array.from({ length: 250 }, (_, index) => ({ id: String(250 - index) }));
	const fetchPage = vi.fn(async (cursor: string | undefined, size: number) => {
		const start = cursor === undefined ? 0 : all.findIndex((item) => item.id === cursor) + 1;
		return all.slice(start, start + size);
	});
	return { all, fetchPage };
}

const lastId = (page: Array<{ id: string }>) => page[page.length - 1]?.id;

describe('collectPages', () => {
	it('fetches every page when returning all', async () => {
		const { all, fetchPage } = fakeSource();
		const result = await collectPages(
			{ returnAll: true, limit: 0, pageSize: 100 },
			fetchPage,
			lastId,
		);
		expect(result).toEqual(all);
		expect(fetchPage).toHaveBeenCalledTimes(3);
		expect(fetchPage.mock.calls.map((call) => call[0])).toEqual([undefined, '151', '51']);
	});

	it('stops at the limit and only asks for what is missing', async () => {
		const { fetchPage } = fakeSource();
		const result = await collectPages(
			{ returnAll: false, limit: 130, pageSize: 100 },
			fetchPage,
			lastId,
		);
		expect(result).toHaveLength(130);
		expect(fetchPage.mock.calls.map((call) => call[1])).toEqual([100, 30]);
	});

	it('stops when a page comes back short or without cursor', async () => {
		const fetchPage = vi.fn(async () => [{ id: '1' }]);
		expect(
			await collectPages({ returnAll: true, limit: 0, pageSize: 100 }, fetchPage, lastId),
		).toEqual([{ id: '1' }]);
		expect(fetchPage).toHaveBeenCalledTimes(1);
	});
});
