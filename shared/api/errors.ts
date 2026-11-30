import { DiscordAPIError, HTTPError } from 'discord.js';
import { isJsonObject } from '../events/json';

export function describeError(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** Invalid input from the workflow (bad ID, emoji, message definition…), shown as is. */
export class DiscordInputError extends Error {
	constructor(
		message: string,
		readonly hint?: string,
	) {
		super(message);
		this.name = 'DiscordInputError';
	}
}

const HINTS: Readonly<Partial<Record<number, string>>> = {
	10003: 'The channel does not exist or the bot cannot see it',
	10008: 'The message does not exist or was deleted',
	10014: 'Unknown emoji: use a unicode emoji or the name:id of a custom emoji the bot can use',
	10062:
		'The interaction expired: it must be acknowledged within 3 seconds and its token lasts 15 minutes',
	30003: 'The channel already has the maximum of 50 pinned messages',
	40060: 'The interaction was already acknowledged; use Edit Reply or a follow-up instead',
	50001: 'The bot cannot access this channel or server (not a member, or View Channel denied)',
	50006: 'The message is empty: add content, an embed, a component, a poll or a file',
	50007: 'The user does not accept direct messages from this bot',
	50013:
		'The bot is missing a permission in this channel, or its highest role is below the target role',
	50034: 'Bulk delete only works on messages younger than 14 days',
	50035: 'Discord rejected some fields:',
};

/** Turns Discord's nested `{ field: { _errors: [...] } }` validation tree into readable lines. */
export function flattenFormErrors(errors: unknown, path = ''): string[] {
	if (!isJsonObject(errors)) {
		return [];
	}
	const lines: string[] = [];
	const own = errors._errors;
	if (Array.isArray(own)) {
		for (const entry of own) {
			if (isJsonObject(entry) && typeof entry.message === 'string') {
				lines.push(`${path === '' ? 'body' : path}: ${entry.message}`);
			}
		}
	}
	for (const [key, value] of Object.entries(errors)) {
		if (key !== '_errors') {
			lines.push(...flattenFormErrors(value, path === '' ? key : `${path}.${key}`));
		}
	}
	return lines;
}

export interface DescribedError {
	message: string;
	description?: string;
}

/** A Discord REST error as a message and a hint, to travel from the bot process to the node. */
export function describeDiscordError(error: unknown): DescribedError {
	if (error instanceof DiscordAPIError) {
		const code = Number(error.code);
		const fieldErrors =
			isJsonObject(error.rawError) && 'errors' in error.rawError
				? flattenFormErrors(error.rawError.errors)
				: [];
		const description = [HINTS[code], ...fieldErrors]
			.filter((line) => line !== undefined)
			.join('\n');
		return {
			message: `Discord API error ${error.code}: ${error.message}`,
			...(description === '' ? {} : { description }),
		};
	}
	if (error instanceof HTTPError) {
		return { message: `Discord HTTP error ${error.status}: ${error.message}` };
	}
	if (error instanceof DiscordInputError) {
		return { message: error.message, ...(error.hint ? { description: error.hint } : {}) };
	}
	return { message: describeError(error) };
}
