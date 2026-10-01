export interface PageRequest {
	returnAll: boolean;
	limit: number;
	/** Largest page the endpoint accepts. */
	pageSize: number;
}

/**
 * Collects cursor-paginated results. `fetchPage` receives the cursor of the previous page
 * (undefined for the first) and how many items to ask for; `nextCursor` reads the cursor of
 * the next page from the page just fetched.
 */
export async function collectPages<T>(
	request: PageRequest,
	fetchPage: (cursor: string | undefined, size: number) => Promise<T[]>,
	nextCursor: (page: T[]) => string | undefined,
): Promise<T[]> {
	const results: T[] = [];
	let cursor: string | undefined;
	for (;;) {
		const size = request.returnAll
			? request.pageSize
			: Math.min(request.pageSize, request.limit - results.length);
		if (size <= 0) {
			break;
		}
		const page = await fetchPage(cursor, size);
		results.push(...page);
		if (page.length < size) {
			break;
		}
		cursor = nextCursor(page);
		if (cursor === undefined) {
			break;
		}
	}
	return results;
}
