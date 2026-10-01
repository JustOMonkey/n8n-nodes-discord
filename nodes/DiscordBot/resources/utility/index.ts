import {
	CDN,
	chatInputApplicationCommandMention,
	escapeMarkdown,
	heading,
	HeadingLevel,
	hyperlink,
	PermissionFlagsBits,
	PermissionsBitField,
	SnowflakeUtil,
	blockQuote,
	bold,
	channelMention,
	codeBlock,
	inlineCode,
	italic,
	messageLink,
	quote,
	roleMention,
	spoiler,
	strikethrough,
	subtext,
	time,
	underline,
	userMention,
	type TimestampStylesString,
} from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { DiscordInputError } from '../../../../shared/api/errors';
import { parseDiscordLink, parseSnowflake } from '../../../../shared/api/resolvers';
import { integer, text } from '../../../../shared/builders/params';
import type { OperationContext } from '../../context';
import type { ItemOutput, OperationDefinition, ResourceDefinition } from '../../types';

const OUTPUT_FIELD: INodeProperties = {
	displayName: 'Put Output in Field',
	name: 'outputField',
	type: 'string',
	default: 'result',
	description: 'Field added to the input item with the result',
};

function param(context: OperationContext, itemIndex: number, name: string): string {
	return String(context.getNodeParameter(name, itemIndex, '') ?? '');
}

/** Utility results keep the input item and add one field. */
async function withResult(
	context: OperationContext,
	itemIndex: number,
	result: unknown,
): Promise<ItemOutput> {
	const field = text(context.getNodeParameter('outputField', itemIndex, 'result')) ?? 'result';
	return { json: { ...context.inputJson(itemIndex), [field]: result } };
}

function utility(
	value: string,
	name: string,
	action: string,
	description: string,
	properties: INodeProperties[],
	compute: (context: OperationContext, itemIndex: number) => unknown,
): OperationDefinition {
	return {
		value,
		name,
		action,
		description,
		needsCredentials: false,
		properties: [...properties, OUTPUT_FIELD],
		execute: async (context, itemIndex) =>
			await withResult(context, itemIndex, compute(context, itemIndex)),
	};
}

const formatMention = utility(
	'formatMention',
	'Format Mention',
	'Format a mention',
	'Turn an ID into a user, role, channel or slash command mention',
	[
		{
			displayName: 'Mention Type',
			name: 'mentionType',
			type: 'options',
			options: [
				{ name: 'Channel', value: 'channel' },
				{ name: 'Role', value: 'role' },
				{ name: 'Slash Command', value: 'slashCommand' },
				{ name: 'User', value: 'user' },
			],
			default: 'user',
		},
		{ displayName: 'ID', name: 'id', type: 'string', default: '', required: true },
		{
			displayName: 'Command Name',
			name: 'commandName',
			type: 'string',
			default: '',
			displayOptions: { show: { mentionType: ['slashCommand'] } },
		},
		{
			displayName: 'Subcommand Name',
			name: 'subcommandName',
			type: 'string',
			default: '',
			displayOptions: { show: { mentionType: ['slashCommand'] } },
		},
	],
	(context, itemIndex) => {
		const id = parseSnowflake(param(context, itemIndex, 'id'), 'ID');
		switch (param(context, itemIndex, 'mentionType')) {
			case 'role':
				return roleMention(id);
			case 'channel':
				return channelMention(id);
			case 'slashCommand': {
				const command = param(context, itemIndex, 'commandName').trim();
				const subcommand = param(context, itemIndex, 'subcommandName').trim();
				return subcommand === ''
					? chatInputApplicationCommandMention(command, id)
					: chatInputApplicationCommandMention(command, subcommand, id);
			}
			default:
				return userMention(id);
		}
	},
);

const TIMESTAMP_STYLES: ReadonlyArray<{ name: string; value: TimestampStylesString }> = [
	{ name: 'Full Date Short Time (Tuesday, 20 April 2021 16:20)', value: 'F' },
	{ name: 'Long Date (20 April 2021)', value: 'D' },
	{ name: 'Long Date Short Time (20 April 2021 16:20)', value: 'f' },
	{ name: 'Medium Time (16:20:30)', value: 'T' },
	{ name: 'Relative (2 Months Ago)', value: 'R' },
	{ name: 'Short Date (20/04/2021)', value: 'd' },
	{ name: 'Short Date Medium Time (20/04/2021, 16:20:30)', value: 'S' },
	{ name: 'Short Date Short Time (20/04/2021, 16:20)', value: 's' },
	{ name: 'Short Time (16:20)', value: 't' },
];

const formatTimestamp = utility(
	'formatTimestamp',
	'Format Timestamp',
	'Format a timestamp',
	"Show a date in each reader's own time zone and language",
	[
		{ displayName: 'Date', name: 'date', type: 'dateTime', default: '', required: true },
		{
			displayName: 'Style',
			name: 'style',
			type: 'options',
			options: [...TIMESTAMP_STYLES],
			default: 'f',
		},
	],
	(context, itemIndex) => {
		const date = new Date(param(context, itemIndex, 'date'));
		if (Number.isNaN(date.getTime())) {
			throw new DiscordInputError(`"${param(context, itemIndex, 'date')}" is not a valid date`);
		}
		const style = TIMESTAMP_STYLES.find(
			(candidate) => candidate.value === param(context, itemIndex, 'style'),
		);
		return time(date, style?.value ?? 'f');
	},
);

const INLINE_STYLES: ReadonlyArray<[string, (value: string) => string]> = [
	['inlineCode', inlineCode],
	['bold', bold],
	['italic', italic],
	['underline', underline],
	['strikethrough', strikethrough],
	['spoiler', spoiler],
];

const formatText = utility(
	'formatText',
	'Format Text',
	'Format text with markdown',
	'Apply Discord markdown styles to a text',
	[
		{
			displayName: 'Text',
			name: 'text',
			type: 'string',
			typeOptions: { rows: 2 },
			default: '',
			required: true,
		},
		{
			displayName: 'Styles',
			name: 'styles',
			type: 'multiOptions',
			options: [
				{ name: 'Block Quote', value: 'blockQuote' },
				{ name: 'Bold', value: 'bold' },
				{ name: 'Code Block', value: 'codeBlock' },
				{ name: 'Heading 1', value: 'heading1' },
				{ name: 'Heading 2', value: 'heading2' },
				{ name: 'Heading 3', value: 'heading3' },
				{ name: 'Inline Code', value: 'inlineCode' },
				{ name: 'Italic', value: 'italic' },
				{ name: 'Quote', value: 'quote' },
				{ name: 'Spoiler', value: 'spoiler' },
				{ name: 'Strikethrough', value: 'strikethrough' },
				{ name: 'Subtext', value: 'subtext' },
				{ name: 'Underline', value: 'underline' },
			],
			default: [],
		},
		{
			displayName: 'Code Language',
			name: 'language',
			type: 'string',
			default: '',
			description: 'Syntax highlighting of a code block, e.g. js',
		},
		{
			displayName: 'Link URL',
			name: 'url',
			type: 'string',
			default: '',
			description: 'Turns the text into a masked link',
		},
	],
	(context, itemIndex) => {
		const raw = context.getNodeParameter('styles', itemIndex, []);
		const styles = new Set(Array.isArray(raw) ? raw.map(String) : []);
		let result = param(context, itemIndex, 'text');
		for (const [style, apply] of INLINE_STYLES) {
			if (styles.has(style)) result = apply(result);
		}
		const url = param(context, itemIndex, 'url').trim();
		if (url !== '') result = hyperlink(result, url);
		if (styles.has('codeBlock')) {
			const language = param(context, itemIndex, 'language').trim();
			result = language === '' ? codeBlock(result) : codeBlock(language, result);
		}
		if (styles.has('heading1')) result = heading(result, HeadingLevel.One);
		else if (styles.has('heading2')) result = heading(result, HeadingLevel.Two);
		else if (styles.has('heading3')) result = heading(result, HeadingLevel.Three);
		if (styles.has('subtext')) result = subtext(result);
		if (styles.has('blockQuote')) result = blockQuote(result);
		else if (styles.has('quote')) result = quote(result);
		return result;
	},
);

const escapeMarkdownOperation = utility(
	'escapeMarkdown',
	'Escape Markdown',
	'Escape markdown in a text',
	'Show user input literally instead of as Discord markdown',
	[
		{
			displayName: 'Text',
			name: 'text',
			type: 'string',
			typeOptions: { rows: 2 },
			default: '',
			required: true,
		},
	],
	(context, itemIndex) => escapeMarkdown(param(context, itemIndex, 'text')),
);

const decodeSnowflake = utility(
	'decodeSnowflake',
	'Decode Snowflake',
	'Decode a Discord ID',
	'Get the creation date hidden in any Discord ID',
	[{ displayName: 'ID', name: 'id', type: 'string', default: '', required: true }],
	(context, itemIndex) => {
		const id = parseSnowflake(param(context, itemIndex, 'id'), 'ID');
		const parts = SnowflakeUtil.deconstruct(id);
		return {
			id,
			created_at: new Date(Number(parts.timestamp)).toISOString(),
			timestamp_ms: Number(parts.timestamp),
			worker_id: Number(parts.workerId),
			process_id: Number(parts.processId),
			increment: Number(parts.increment),
		};
	},
);

const buildMessageLink = utility(
	'buildMessageLink',
	'Build Message Link',
	'Build a message link',
	'Link to a message from its IDs',
	[
		{
			displayName: 'Server ID',
			name: 'guildId',
			type: 'string',
			default: '',
			description: 'Leave empty for a direct message',
		},
		{ displayName: 'Channel ID', name: 'channelId', type: 'string', default: '', required: true },
		{ displayName: 'Message ID', name: 'messageId', type: 'string', default: '', required: true },
	],
	(context, itemIndex) => {
		const channelId = parseSnowflake(param(context, itemIndex, 'channelId'), 'Channel ID');
		const messageId = parseSnowflake(param(context, itemIndex, 'messageId'), 'Message ID');
		const guild = param(context, itemIndex, 'guildId').trim();
		return guild === ''
			? messageLink(channelId, messageId)
			: messageLink(channelId, messageId, parseSnowflake(guild, 'Server ID'));
	},
);

const parseMessageLink = utility(
	'parseMessageLink',
	'Parse Message Link',
	'Parse a message link',
	'Get the server, channel and message IDs of a message link',
	[{ displayName: 'Link', name: 'link', type: 'string', default: '', required: true }],
	(context, itemIndex) => {
		const link = param(context, itemIndex, 'link');
		const parsed = parseDiscordLink(link);
		if (parsed?.messageId === undefined) {
			throw new DiscordInputError(`"${link}" is not a Discord message link`);
		}
		return {
			guild_id: parsed.guildId ?? null,
			channel_id: parsed.channelId,
			message_id: parsed.messageId,
		};
	},
);

const PERMISSION_NAMES = Object.keys(PermissionFlagsBits).sort((a, b) => a.localeCompare(b));

const calculatePermissions = utility(
	'calculatePermissions',
	'Calculate Permissions',
	'Convert permissions',
	'Convert permission names to a bitfield, or a bitfield to names',
	[
		{
			displayName: 'Mode',
			name: 'mode',
			type: 'options',
			options: [
				{ name: 'Bitfield to Names', value: 'toNames' },
				{ name: 'Names to Bitfield', value: 'toBitfield' },
			],
			default: 'toBitfield',
		},
		{
			displayName: 'Permissions',
			name: 'permissions',
			type: 'multiOptions',
			options: PERMISSION_NAMES.map((name) => ({
				name: name.replace(/([a-z])([A-Z])/g, '$1 $2'),
				value: name,
			})),
			default: [],
			displayOptions: { show: { mode: ['toBitfield'] } },
		},
		{
			displayName: 'Bitfield',
			name: 'bitfield',
			type: 'string',
			default: '0',
			displayOptions: { show: { mode: ['toNames'] } },
		},
	],
	(context, itemIndex) => {
		if (param(context, itemIndex, 'mode') === 'toNames') {
			const raw = param(context, itemIndex, 'bitfield').trim();
			if (!/^\d+$/.test(raw)) {
				throw new DiscordInputError(`"${raw}" is not a permission bitfield`);
			}
			return new PermissionsBitField(BigInt(raw)).toArray();
		}
		const raw = context.getNodeParameter('permissions', itemIndex, []);
		const names = (Array.isArray(raw) ? raw.map(String) : []).filter(
			(name) => name in PermissionFlagsBits,
		);
		return new PermissionsBitField(
			names.map((name) => PermissionFlagsBits[name as keyof typeof PermissionFlagsBits]),
		).bitfield.toString();
	},
);

const cdn = new CDN();
const IMAGE_EXTENSIONS = ['gif', 'jpeg', 'jpg', 'png', 'webp'] as const;
type ImageExtension = (typeof IMAGE_EXTENSIONS)[number];
const IMAGE_SIZES = [16, 32, 64, 128, 256, 512, 1024, 2048, 4096] as const;
type ImageSize = (typeof IMAGE_SIZES)[number];

const buildCdnUrl = utility(
	'buildCdnUrl',
	'Build CDN URL',
	'Build an image URL',
	'Get the URL of an avatar, server icon, banner, emoji or sticker',
	[
		{
			displayName: 'Image',
			name: 'kind',
			type: 'options',
			options: [
				{ name: 'Default Avatar', value: 'defaultAvatar' },
				{ name: 'Emoji', value: 'emoji' },
				{ name: 'Server Banner', value: 'guildBanner' },
				{ name: 'Server Icon', value: 'guildIcon' },
				{ name: 'Sticker', value: 'sticker' },
				{ name: 'User Avatar', value: 'userAvatar' },
				{ name: 'User Banner', value: 'userBanner' },
			],
			default: 'userAvatar',
		},
		{
			displayName: 'ID',
			name: 'id',
			type: 'string',
			default: '',
			required: true,
			description: 'User, server, emoji or sticker ID',
		},
		{
			displayName: 'Hash',
			name: 'hash',
			type: 'string',
			default: '',
			displayOptions: { show: { kind: ['userAvatar', 'userBanner', 'guildIcon', 'guildBanner'] } },
		},
		{
			displayName: 'Size',
			name: 'size',
			type: 'options',
			options: IMAGE_SIZES.map((size) => ({ name: String(size), value: size })),
			default: 512,
			displayOptions: { hide: { kind: ['defaultAvatar', 'sticker'] } },
		},
		{
			displayName: 'Format',
			name: 'extension',
			type: 'options',
			options: IMAGE_EXTENSIONS.map((extension) => ({
				name: extension.toUpperCase(),
				value: extension,
			})),
			default: 'png',
			displayOptions: { hide: { kind: ['defaultAvatar', 'sticker'] } },
		},
	],
	(context, itemIndex) => {
		const id = parseSnowflake(param(context, itemIndex, 'id'), 'ID');
		const hash = param(context, itemIndex, 'hash').trim();
		const sizeValue = integer(context.getNodeParameter('size', itemIndex, 512));
		const size = IMAGE_SIZES.find((candidate) => candidate === sizeValue) ?? 512;
		const extensionValue = param(context, itemIndex, 'extension');
		const extension: ImageExtension =
			IMAGE_EXTENSIONS.find((candidate) => candidate === extensionValue) ?? 'png';
		const options: { size: ImageSize; extension: ImageExtension } = { size, extension };
		const needHash = (): string => {
			if (hash === '') throw new DiscordInputError('This image needs its hash');
			return hash;
		};
		switch (param(context, itemIndex, 'kind')) {
			case 'defaultAvatar':
				return cdn.defaultAvatar(Number((BigInt(id) >> BigInt(22)) % BigInt(6)));
			case 'emoji':
				return cdn.emoji(
					id,
					extension === 'webp' ? { size, extension: 'webp' } : { size, extension },
				);
			case 'sticker':
				return cdn.sticker(id);
			case 'guildIcon':
				return cdn.icon(id, needHash(), options);
			case 'guildBanner':
			case 'userBanner':
				return cdn.banner(id, needHash(), options);
			default:
				return cdn.avatar(id, needHash(), options);
		}
	},
);

export const utilityResource: ResourceDefinition = {
	value: 'utility',
	name: 'Utility',
	operations: [
		formatMention,
		formatTimestamp,
		formatText,
		escapeMarkdownOperation,
		decodeSnowflake,
		buildMessageLink,
		parseMessageLink,
		calculatePermissions,
		buildCdnUrl,
	],
};
