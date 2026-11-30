import { SnowflakeUtil } from 'discord.js';
import { DiscordInputError } from './errors';

export interface ParsedEmoji {
	id?: string;
	name?: string;
	animated?: boolean;
}

export interface ParsedLink {
	guildId?: string;
	channelId: string;
	messageId?: string;
}

const SNOWFLAKE = /^\d{17,20}$/;
const WRAPPED_EMOJI = /^<(a)?:([\w~-]{2,32}):(\d{17,20})>$/;
const NAMED_EMOJI = /^([\w~-]{2,32}):(\d{17,20})$/;
const MENTION = /^<(?:@!?|#|@&)(\d{17,20})>$/;
const DISCORD_LINK =
	/^https?:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/channels\/(\d{17,20}|@me)\/(\d{17,20})(?:\/(\d{17,20}))?\/?(?:[?#].*)?$/;

/** Unicode emoji, `<:name:id>`, `<a:name:id>`, `name:id` or a bare custom emoji ID. */
export function parseEmoji(input: string): ParsedEmoji | undefined {
	const value = input.trim();
	if (value === '') {
		return undefined;
	}
	const wrapped = WRAPPED_EMOJI.exec(value);
	if (wrapped) {
		return { id: wrapped[3], name: wrapped[2], animated: wrapped[1] === 'a' };
	}
	const named = NAMED_EMOJI.exec(value);
	if (named) {
		return { id: named[2], name: named[1], animated: false };
	}
	if (SNOWFLAKE.test(value)) {
		return { id: value };
	}
	return { name: value };
}

/** Emoji as the reaction routes expect it: the unicode character or `name:id`. */
export function emojiRouteParam(input: string): string {
	const emoji = parseEmoji(input);
	if (emoji === undefined) {
		throw new DiscordInputError('An emoji is required');
	}
	if (emoji.id !== undefined && emoji.name === undefined) {
		throw new DiscordInputError(
			`Emoji ${emoji.id} needs its name for reactions`,
			'Use the <:name:id> or name:id format for custom emojis',
		);
	}
	return emoji.id === undefined ? (emoji.name ?? '') : `${emoji.name}:${emoji.id}`;
}

export function parseDiscordLink(input: string): ParsedLink | undefined {
	const match = DISCORD_LINK.exec(input.trim());
	if (!match) {
		return undefined;
	}
	const link: ParsedLink = { channelId: match[2] };
	if (match[1] !== '@me') {
		link.guildId = match[1];
	}
	if (match[3] !== undefined) {
		link.messageId = match[3];
	}
	return link;
}

/** A Discord ID typed as is or as a mention (`<@id>`, `<@!id>`, `<#id>`, `<@&id>`). */
export function parseSnowflake(input: string, what: string): string {
	const value = input.trim();
	if (SNOWFLAKE.test(value)) {
		return value;
	}
	const mention = MENTION.exec(value);
	if (mention) {
		return mention[1];
	}
	throw new DiscordInputError(
		`${what} must be a Discord ID, got "${value}"`,
		'Enable Developer Mode in Discord, then right-click → Copy ID',
	);
}

export function snowflakeDate(id: string): Date {
	return new Date(SnowflakeUtil.timestampFrom(id));
}

/** IDs from a comma, space or newline separated string, or from an array. */
export function parseIdList(value: unknown): string[] {
	if (typeof value === 'string') {
		return value.split(/[\s,]+/).filter((entry) => entry !== '');
	}
	if (Array.isArray(value)) {
		return value
			.filter((entry) => typeof entry === 'string' || typeof entry === 'number')
			.map((entry) => String(entry));
	}
	return [];
}
