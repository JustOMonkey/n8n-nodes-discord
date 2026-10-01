import type { RawFile } from 'discord.js';
import { parseEmoji } from '../../api/resolvers';
import { isJsonObject, toJson, type JsonObject } from '../../events/json';
import { buildBlocks, FLAG_IS_COMPONENTS_V2 } from './blocks';
import { buildRow } from './components';
import { buildEmbed, embedLength } from './embeds';
import { MessageBuildError } from './errors';
import type {
	BuiltMessage,
	FileInput,
	MessageInput,
	MessageOptionsInput,
	PollInput,
} from './types';

const MAX_CONTENT = 2000;
const MAX_EMBEDS = 10;
const MAX_EMBED_CHARACTERS = 6000;
const MAX_ROWS = 5;
const MAX_STICKERS = 3;
const MAX_POLL_ANSWERS = 10;
const FLAG_SUPPRESS_EMBEDS = 1 << 2;
const FLAG_SUPPRESS_NOTIFICATIONS = 1 << 12;
const POLL_LAYOUT_DEFAULT = 1;

function buildPoll(poll: PollInput): JsonObject {
	if (poll.answers.length === 0 || poll.answers.length > MAX_POLL_ANSWERS) {
		throw new MessageBuildError(
			'Poll',
			`${poll.answers.length} answers, between 1 and ${MAX_POLL_ANSWERS} required`,
		);
	}
	return {
		question: { text: poll.question },
		answers: poll.answers.map((answer) => {
			const emoji = answer.emoji ? parseEmoji(answer.emoji) : undefined;
			return { poll_media: { text: answer.text, ...(emoji ? { emoji } : {}) } };
		}),
		duration: poll.durationHours,
		allow_multiselect: poll.allowMultiselect,
		layout_type: POLL_LAYOUT_DEFAULT,
	};
}

function buildClassic(input: Extract<MessageInput, { mode: 'classic' }>, body: JsonObject): void {
	if (input.content) {
		if (input.content.length > MAX_CONTENT) {
			throw new MessageBuildError(
				'Content',
				`${input.content.length} characters, maximum ${MAX_CONTENT}`,
			);
		}
		body.content = input.content;
	}
	if (input.embeds.length > MAX_EMBEDS) {
		throw new MessageBuildError('Embeds', `${input.embeds.length} embeds, maximum ${MAX_EMBEDS}`);
	}
	if (input.embeds.length > 0) {
		const embeds = input.embeds.map((embed, index) => buildEmbed(embed, `Embed ${index + 1}`));
		const characters = embeds.reduce((total, embed) => total + embedLength(embed), 0);
		if (characters > MAX_EMBED_CHARACTERS) {
			throw new MessageBuildError(
				'Embeds',
				`${characters} characters in total, maximum ${MAX_EMBED_CHARACTERS}`,
			);
		}
		body.embeds = embeds;
	}
	if (input.rows.length > MAX_ROWS) {
		throw new MessageBuildError('Rows', `${input.rows.length} rows, maximum ${MAX_ROWS}`);
	}
	if (input.rows.length > 0) {
		body.components = input.rows.map((row, index) => buildRow(row, `Row ${index + 1}`).toJSON());
	}
	if (input.poll) {
		body.poll = buildPoll(input.poll);
	}
}

export function applyOptions(body: JsonObject, options: MessageOptionsInput): void {
	let flags = typeof body.flags === 'number' ? body.flags : 0;
	if (options.suppressEmbeds) flags |= FLAG_SUPPRESS_EMBEDS;
	if (options.silent) flags |= FLAG_SUPPRESS_NOTIFICATIONS;
	if (flags !== 0) body.flags = flags;
	if (options.tts) body.tts = true;
	if (options.allowedMentions) {
		const mentions = options.allowedMentions;
		// Discord rejects a type both in "parse" and as an explicit list.
		const parse = mentions.parse.filter(
			(kind) =>
				!(kind === 'users' && mentions.users.length > 0) &&
				!(kind === 'roles' && mentions.roles.length > 0),
		);
		body.allowed_mentions = {
			parse,
			users: mentions.users,
			roles: mentions.roles,
			replied_user: mentions.repliedUser,
		};
	}
	if (options.stickerIds.length > MAX_STICKERS) {
		throw new MessageBuildError(
			'Stickers',
			`${options.stickerIds.length} stickers, maximum ${MAX_STICKERS}`,
		);
	}
	if (options.stickerIds.length > 0) body.sticker_ids = options.stickerIds;
	if (options.nonce) {
		body.nonce = options.nonce;
		body.enforce_nonce = true;
	}
}

function fileName(file: FileInput): string {
	return file.spoiler && !file.name.startsWith('SPOILER_') ? `SPOILER_${file.name}` : file.name;
}

/** Declares the uploaded files in `attachments` (id = index in the multipart request). */
export function attachFiles(body: JsonObject, files: FileInput[]): RawFile[] {
	if (files.length === 0) {
		return [];
	}
	const existing = Array.isArray(body.attachments) ? body.attachments.filter(isJsonObject) : [];
	body.attachments = [
		...existing,
		...files.map((file, index) => ({
			id: index,
			filename: fileName(file),
			...(file.description ? { description: file.description } : {}),
		})),
	];
	return files.map((file) => ({
		name: fileName(file),
		data: file.data,
		...(file.contentType ? { contentType: file.contentType } : {}),
	}));
}

export function buildMessage(input: MessageInput): BuiltMessage {
	const body: JsonObject = {};
	switch (input.mode) {
		case 'classic':
			buildClassic(input, body);
			break;
		case 'json':
			Object.assign(body, toJson(input.payload));
			break;
		case 'componentsV2':
			body.components = buildBlocks(input.blocks);
			body.flags = FLAG_IS_COMPONENTS_V2;
			break;
	}
	applyOptions(body, input.options);
	const files = attachFiles(body, input.files);
	return { body, files };
}
