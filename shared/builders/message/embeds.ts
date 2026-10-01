import { EmbedBuilder, type APIEmbed } from 'discord.js';
import { attempt, MessageBuildError } from './errors';
import type { EmbedInput } from './types';

const HEX_COLOR = /^#?([0-9a-f]{6})$/i;
const DECIMAL = /^\d{1,8}$/;

export function parseColor(value: string, location: string): number {
	const text = value.trim();
	const hex = HEX_COLOR.exec(text);
	if (hex) {
		return parseInt(hex[1], 16);
	}
	if (DECIMAL.test(text) && Number(text) <= 0xffffff) {
		return Number(text);
	}
	throw new MessageBuildError(location, `"${value}" is not a color`);
}

export function buildEmbed(input: EmbedInput, location: string): APIEmbed {
	return attempt(location, () => {
		const embed = new EmbedBuilder();
		if (input.title) embed.setTitle(input.title);
		if (input.description) embed.setDescription(input.description);
		if (input.url) embed.setURL(input.url);
		if (input.color) embed.setColor(parseColor(input.color, location));
		if (input.timestamp) {
			const date = new Date(input.timestamp);
			if (Number.isNaN(date.getTime())) {
				throw new MessageBuildError(location, `"${input.timestamp}" is not a valid date`);
			}
			embed.setTimestamp(date);
		}
		if (input.authorName || input.authorUrl || input.authorIconUrl) {
			if (!input.authorName) {
				throw new MessageBuildError(location, 'an author needs a name');
			}
			embed.setAuthor({
				name: input.authorName,
				...(input.authorUrl ? { url: input.authorUrl } : {}),
				...(input.authorIconUrl ? { iconURL: input.authorIconUrl } : {}),
			});
		}
		if (input.footerText) {
			embed.setFooter({
				text: input.footerText,
				...(input.footerIconUrl ? { iconURL: input.footerIconUrl } : {}),
			});
		}
		if (input.imageUrl) embed.setImage(input.imageUrl);
		if (input.thumbnailUrl) embed.setThumbnail(input.thumbnailUrl);
		if (input.fields.length > 0) embed.addFields(input.fields);
		const json = embed.toJSON();
		if (Object.keys(json).length === 0) {
			throw new MessageBuildError(location, 'the embed is empty');
		}
		return json;
	});
}

/** Characters Discord counts towards the 6000 per message limit. */
export function embedLength(embed: APIEmbed): number {
	const fields = (embed.fields ?? []).reduce(
		(total, field) => total + field.name.length + field.value.length,
		0,
	);
	return (
		(embed.title?.length ?? 0) +
		(embed.description?.length ?? 0) +
		(embed.author?.name.length ?? 0) +
		(embed.footer?.text.length ?? 0) +
		fields
	);
}
