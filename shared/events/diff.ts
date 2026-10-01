import { isDeepStrictEqual } from 'node:util';
import type { JsonObject } from './json';

/** Top-level keys of `next` whose value differs from `previous` (deep comparison), sorted. */
export function computeChanges(previous: JsonObject, next: JsonObject): string[] {
	return Object.keys(next)
		.filter((key) => !isDeepStrictEqual(previous[key], next[key]))
		.sort();
}
