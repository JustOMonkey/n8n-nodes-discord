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

/** discord.js validation errors are multi-line; keep one readable line. */
function describeBuilderError(error: unknown): string {
	const text = describeError(error).replace(/\s+/g, ' ').trim();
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
