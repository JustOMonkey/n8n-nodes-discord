import { parseIdList } from '../../events/filters';
import { isJsonObject, objects, type JsonObject } from '../../events/json';
import { flag, integer, record, records, text, type BuilderReadContext } from '../params';
import { MessageBuildError } from './errors';
import {
	type BlockInput,
	type ChildBlockInput,
	type ButtonInput,
	type ButtonStyleName,
	type EmbedInput,
	type FileInput,
	type MentionKind,
	type MessageInput,
	type MessageOptionsInput,
	type RowInput,
	type SelectInput,
	type SelectKind,
} from './types';

const BUTTON_STYLES: readonly ButtonStyleName[] = [
	'primary',
	'secondary',
	'success',
	'danger',
	'link',
	'premium',
];
const SELECT_KINDS: readonly SelectKind[] = ['string', 'user', 'role', 'mentionable', 'channel'];
const MENTION_KINDS: readonly MentionKind[] = ['users', 'roles', 'everyone'];

function pick<T extends string>(allowed: readonly T[], value: unknown, fallback: T): T {
	return allowed.find((candidate) => candidate === value) ?? fallback;
}

function numbers(value: unknown): number[] {
	return Array.isArray(value)
		? value.filter((entry): entry is number => typeof entry === 'number')
		: [];
}

/** Removes undefined values so results compare cleanly and serialize compactly. */
function compact<T extends object>(value: T): T {
	return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T;
}

export function readButton(entry: JsonObject, prefix = ''): ButtonInput {
	const key = (field: string): string =>
		prefix === '' ? field : `${prefix}${field[0].toUpperCase()}${field.slice(1)}`;
	return compact({
		style: pick(BUTTON_STYLES, entry[key('style')], 'primary'),
		label: text(entry[key('label')]),
		emoji: text(entry[key('emoji')]),
		customId: text(entry[key('customId')]),
		url: text(entry[key('url')]),
		skuId: text(entry[key('skuId')]),
		disabled: flag(entry[key('disabled')]),
	});
}

export function readSelect(entry: JsonObject): SelectInput {
	return compact({
		kind: pick(SELECT_KINDS, entry.selectKind, 'string'),
		customId: text(entry.selectCustomId) ?? '',
		placeholder: text(entry.placeholder),
		minValues: integer(entry.minValues),
		maxValues: integer(entry.maxValues),
		disabled: flag(entry.selectDisabled),
		options: records(entry.options, 'option').map((option) =>
			compact({
				label: text(option.label) ?? '',
				value: text(option.value) ?? '',
				description: text(option.description),
				emoji: text(option.emoji),
				isDefault: flag(option.isDefault) || undefined,
			}),
		),
		defaultValues: parseIdList(entry.defaultValues),
		channelTypes: numbers(entry.channelTypes),
	});
}

function readEmbed(entry: JsonObject): EmbedInput {
	return compact({
		title: text(entry.title),
		description: text(entry.description),
		url: text(entry.url),
		color: text(entry.color),
		timestamp: text(entry.timestamp),
		authorName: text(entry.authorName),
		authorUrl: text(entry.authorUrl),
		authorIconUrl: text(entry.authorIconUrl),
		footerText: text(entry.footerText),
		footerIconUrl: text(entry.footerIconUrl),
		imageUrl: text(entry.imageUrl),
		thumbnailUrl: text(entry.thumbnailUrl),
		fields: records(entry.fields, 'field').map((field) => ({
			name: text(field.name) ?? '',
			value: text(field.value) ?? '',
			inline: flag(field.inline),
		})),
	});
}

export function readRow(entry: JsonObject): RowInput {
	return entry.rowType === 'select'
		? { type: 'select', select: readSelect(entry) }
		: {
				type: 'buttons',
				buttons: records(entry.buttons, 'button').map((button) => readButton(button)),
			};
}

export function readBlock(entry: JsonObject): BlockInput {
	if (entry.blockType === 'container') {
		return compact({
			type: 'container' as const,
			accentColor: text(entry.accentColor),
			spoiler: flag(entry.spoiler),
			children: records(entry.children, 'block').map((child) => {
				if (child.blockType === 'container') {
					throw new MessageBuildError('Container', 'a container cannot hold another container');
				}
				return readChildBlock(child);
			}),
		});
	}
	return readChildBlock(entry);
}

/** A block that is not a container; a container among a container's blocks is refused when building. */
function readChildBlock(entry: JsonObject): ChildBlockInput {
	switch (entry.blockType) {
		case 'section': {
			const texts = [entry.sectionText1, entry.sectionText2, entry.sectionText3]
				.map((value) => text(value))
				.filter((value): value is string => value !== undefined);
			return {
				type: 'section',
				texts,
				accessory:
					entry.accessoryType === 'button'
						? { type: 'button', button: readButton(entry, 'accessory') }
						: compact({
								type: 'thumbnail' as const,
								url: text(entry.thumbnailUrl) ?? '',
								description: text(entry.thumbnailDescription),
								spoiler: flag(entry.thumbnailSpoiler),
							}),
			};
		}
		case 'mediaGallery':
			return {
				type: 'mediaGallery',
				items: records(entry.items, 'item').map((item) =>
					compact({
						url: text(item.url) ?? '',
						description: text(item.description),
						spoiler: flag(item.spoiler),
					}),
				),
			};
		case 'separator':
			return {
				type: 'separator',
				divider: entry.divider !== false,
				spacing: entry.spacing === 'large' ? 'large' : 'small',
			};
		case 'buttons':
			return {
				type: 'buttons',
				buttons: records(entry.buttons, 'button').map((button) => readButton(button)),
			};
		case 'select':
			return { type: 'select', select: readSelect(entry) };
		case 'file':
			return { type: 'file', url: text(entry.fileUrl) ?? '', spoiler: flag(entry.fileSpoiler) };
		default:
			return { type: 'text', content: text(entry.textContent) ?? '' };
	}
}

function readOptions(raw: JsonObject): MessageOptionsInput {
	const options: MessageOptionsInput = {
		tts: flag(raw.tts),
		silent: flag(raw.silent),
		suppressEmbeds: flag(raw.suppressEmbeds),
		stickerIds: parseIdList(raw.stickerIds),
	};
	const nonce = text(raw.nonce);
	if (nonce) options.nonce = nonce;
	const mentionKeys = ['mentionParse', 'mentionUsers', 'mentionRoles', 'mentionRepliedUser'];
	if (mentionKeys.some((key) => key in raw)) {
		const parse = Array.isArray(raw.mentionParse)
			? raw.mentionParse
					.map((kind) => pick(MENTION_KINDS, kind, 'users'))
					.filter((kind, index, all) => all.indexOf(kind) === index)
			: [...MENTION_KINDS];
		options.allowedMentions = {
			parse,
			users: parseIdList(raw.mentionUsers),
			roles: parseIdList(raw.mentionRoles),
			repliedUser: raw.mentionRepliedUser !== false,
		};
	}
	return options;
}

function fileNameFromUrl(url: string): string | undefined {
	const last = url.split('?')[0].split('#')[0].split('/').pop();
	return last === undefined || last === '' ? undefined : decodeURIComponent(last);
}

export async function readFiles(
	context: BuilderReadContext,
	itemIndex: number,
	parameter = 'files',
): Promise<FileInput[]> {
	const entries = objects(context.getNodeParameter(`${parameter}.file`, itemIndex, []));
	const files: FileInput[] = [];
	for (const [index, entry] of entries.entries()) {
		const loaded =
			entry.source === 'url'
				? await context.downloadFile(text(entry.url) ?? '')
				: await context.binaryFile(itemIndex, text(entry.binaryProperty) ?? 'data');
		const fallbackName =
			entry.source === 'url' ? fileNameFromUrl(text(entry.url) ?? '') : loaded.fileName;
		files.push(
			compact({
				name: text(entry.fileName) ?? fallbackName ?? `file_${index + 1}`,
				data: loaded.data,
				contentType: loaded.mimeType,
				description: text(entry.description),
				spoiler: flag(entry.spoiler),
			}),
		);
	}
	return files;
}

function readJsonPayload(raw: unknown): JsonObject {
	if (isJsonObject(raw)) {
		return raw;
	}
	if (typeof raw === 'string') {
		let parsed: unknown;
		let failure: string | undefined;
		try {
			parsed = JSON.parse(raw);
		} catch (error) {
			failure = error instanceof Error ? error.message : String(error);
		}
		if (failure !== undefined) {
			throw new MessageBuildError('JSON', failure);
		}
		if (isJsonObject(parsed)) {
			return parsed;
		}
	}
	throw new MessageBuildError('JSON', 'the message must be a JSON object');
}

export async function readMessageInput(
	context: BuilderReadContext,
	itemIndex: number,
): Promise<MessageInput> {
	const get = (name: string, fallback: unknown): unknown =>
		context.getNodeParameter(name, itemIndex, fallback);
	const files = await readFiles(context, itemIndex);
	const options = readOptions(record(get('messageOptions', {})));
	if (get('messageMode', 'ui') === 'json') {
		return { mode: 'json', payload: readJsonPayload(get('messageJson', '{}')), files, options };
	}
	if (get('componentsV2', false) === true) {
		// Content / embeds / rows may still hold values from before the switch: Discord forbids them in V2.
		return {
			mode: 'componentsV2',
			blocks: objects(get('blocks.block', [])).map(readBlock),
			files,
			options,
		};
	}
	const pollSettings = record(get('poll.settings', {}));
	const question = text(pollSettings.question);
	return compact({
		mode: 'classic' as const,
		content: text(get('content', '')),
		embeds: objects(get('embeds.embed', [])).map(readEmbed),
		rows: objects(get('rows.row', [])).map(readRow),
		poll: question
			? {
					question,
					answers: records(pollSettings.answers, 'answer').map((answer) =>
						compact({ text: text(answer.text) ?? '', emoji: text(answer.emoji) }),
					),
					durationHours: integer(pollSettings.durationHours) ?? 24,
					allowMultiselect: flag(pollSettings.allowMultiselect),
				}
			: undefined,
		files,
		options,
	});
}
