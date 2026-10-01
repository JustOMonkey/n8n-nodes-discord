import { DiscordAPIError, HTTPError } from 'discord.js';
import { NodeApiError, NodeOperationError, type INode } from 'n8n-workflow';
import { DiscordConnectionError, describeError } from '../connection/errors';
import { isJsonObject, toErrorBody } from '../events/json';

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

export function toNodeError(
	node: INode,
	error: unknown,
	itemIndex: number,
): NodeApiError | NodeOperationError {
	if (error instanceof DiscordAPIError) {
		const code = Number(error.code);
		const fieldErrors =
			isJsonObject(error.rawError) && 'errors' in error.rawError
				? flattenFormErrors(error.rawError.errors)
				: [];
		const description = [HINTS[code], ...fieldErrors]
			.filter((line) => line !== undefined)
			.join('\n');
		return new NodeApiError(node, toErrorBody(error.rawError), {
			message: `Discord API error ${error.code}: ${error.message}`,
			description,
			httpCode: String(error.status),
			itemIndex,
		});
	}
	if (error instanceof HTTPError) {
		return new NodeApiError(node, toErrorBody({ status: error.status, message: error.message }), {
			message: `Discord HTTP error ${error.status}: ${error.message}`,
			httpCode: String(error.status),
			itemIndex,
		});
	}
	if (error instanceof DiscordInputError) {
		return new NodeOperationError(node, error.message, { description: error.hint, itemIndex });
	}
	if (error instanceof DiscordConnectionError) {
		return new NodeOperationError(node, error.message, { description: error.hint, itemIndex });
	}
	return new NodeOperationError(node, describeError(error), { itemIndex });
}
