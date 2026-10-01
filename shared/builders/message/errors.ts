import { DiscordInputError } from '../../api/errors';
import { describeError } from '../../connection/errors';

const MAX_DETAIL_LENGTH = 300;

/** A message definition Discord would refuse, located (e.g. "Row 1 › Button 2"). */
export class MessageBuildError extends DiscordInputError {
	constructor(location: string, detail: string) {
		super(`${location}: ${detail}`);
		this.name = 'MessageBuildError';
	}
}

const UNION_MISMATCH = 'Expected values to be equals';

/**
 * discord.js validation errors (shapeshift) nest the real causes in `errors`, as errors or
 * `[property, error]` pairs; their own message is only "Received one or more errors".
 */
function validationLeaves(error: unknown, path: string[]): string[] {
	if (!(error instanceof Error)) {
		return [describeError(error)];
	}
	if ('errors' in error && Array.isArray(error.errors) && error.errors.length > 0) {
		return error.errors.flatMap((entry: unknown) =>
			Array.isArray(entry) && entry.length === 2
				? validationLeaves(entry[1], [...path, String(entry[0])])
				: validationLeaves(entry, path),
		);
	}
	const prefix = path.length > 0 ? `${path.join('.')}: ` : '';
	const expected =
		'expected' in error && typeof error.expected === 'string' ? ` (${error.expected})` : '';
	return [`${prefix}${error.message}${expected}`.replace(/\s+/g, ' ').trim()];
}

/** One readable line naming each invalid property and what Discord expects. */
function describeBuilderError(error: unknown): string {
	const leaves = [...new Set(validationLeaves(error, []))];
	// A failed union reports one mismatch per alternative; keep the informative ones.
	const useful = leaves.filter((leaf) => !leaf.endsWith(UNION_MISMATCH));
	const text = (useful.length > 0 ? useful : leaves).join('; ');
	return text.length > MAX_DETAIL_LENGTH ? `${text.slice(0, MAX_DETAIL_LENGTH)}…` : text;
}

/** Runs a builder step and reports any failure at `location`. */
export function attempt<T>(location: string, build: () => T): T {
	let failure: unknown;
	try {
		return build();
	} catch (error) {
		failure = error;
	}
	if (failure instanceof MessageBuildError) {
		throw failure;
	}
	throw new MessageBuildError(location, describeBuilderError(failure));
}
