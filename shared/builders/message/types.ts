import type { RawFile } from 'discord.js';
import type { JsonObject } from '../../events/json';

export type ButtonStyleName = 'primary' | 'secondary' | 'success' | 'danger' | 'link' | 'premium';

export interface ButtonInput {
	style: ButtonStyleName;
	label?: string;
	emoji?: string;
	customId?: string;
	url?: string;
	skuId?: string;
	disabled?: boolean;
}

export type SelectKind = 'string' | 'user' | 'role' | 'mentionable' | 'channel';

export interface SelectOptionInput {
	label: string;
	value: string;
	description?: string;
	emoji?: string;
	isDefault?: boolean;
}

export interface SelectInput {
	kind: SelectKind;
	customId: string;
	placeholder?: string;
	minValues?: number;
	maxValues?: number;
	disabled?: boolean;
	/** String select only. */
	options: SelectOptionInput[];
	/** User / role / channel selects: IDs selected by default. */
	defaultValues: string[];
	/** Channel select only: allowed channel types. */
	channelTypes: number[];
}

export type RowInput =
	| { type: 'buttons'; buttons: ButtonInput[] }
	| { type: 'select'; select: SelectInput };

export interface EmbedFieldInput {
	name: string;
	value: string;
	inline: boolean;
}

export interface EmbedInput {
	title?: string;
	description?: string;
	url?: string;
	color?: string;
	timestamp?: string;
	authorName?: string;
	authorUrl?: string;
	authorIconUrl?: string;
	footerText?: string;
	footerIconUrl?: string;
	imageUrl?: string;
	thumbnailUrl?: string;
	fields: EmbedFieldInput[];
}

export interface PollInput {
	question: string;
	answers: Array<{ text: string; emoji?: string }>;
	durationHours: number;
	allowMultiselect: boolean;
}

export interface FileInput {
	name: string;
	data: Buffer;
	contentType?: string;
	description?: string;
	spoiler: boolean;
}

export type MentionKind = 'users' | 'roles' | 'everyone';

export interface AllowedMentionsInput {
	parse: MentionKind[];
	users: string[];
	roles: string[];
	repliedUser: boolean;
}

export interface MessageOptionsInput {
	tts: boolean;
	silent: boolean;
	suppressEmbeds: boolean;
	allowedMentions?: AllowedMentionsInput;
	stickerIds: string[];
	nonce?: string;
}

export interface MediaItemInput {
	url: string;
	description?: string;
	spoiler: boolean;
}

/** A Components V2 block that can sit in a container or at the top level (see blocks.ts). */
export type ChildBlockInput =
	| { type: 'text'; content: string }
	| {
			type: 'section';
			texts: string[];
			accessory:
				| { type: 'button'; button: ButtonInput }
				| { type: 'thumbnail'; url: string; description?: string; spoiler: boolean };
	  }
	| { type: 'mediaGallery'; items: MediaItemInput[] }
	| { type: 'separator'; divider: boolean; spacing: 'small' | 'large' }
	| { type: 'buttons'; buttons: ButtonInput[] }
	| { type: 'select'; select: SelectInput }
	| { type: 'file'; url: string; spoiler: boolean };

/** One entry of the Components V2 block list; a container holds child blocks, containers do not nest. */
export type BlockInput =
	| { type: 'container'; accentColor?: string; spoiler: boolean; children: ChildBlockInput[] }
	| ChildBlockInput;

export type MessageInput =
	| {
			mode: 'classic';
			content?: string;
			embeds: EmbedInput[];
			rows: RowInput[];
			poll?: PollInput;
			files: FileInput[];
			options: MessageOptionsInput;
	  }
	| { mode: 'componentsV2'; blocks: BlockInput[]; files: FileInput[]; options: MessageOptionsInput }
	| { mode: 'json'; payload: JsonObject; files: FileInput[]; options: MessageOptionsInput };

export interface BuiltMessage {
	body: JsonObject;
	files: RawFile[];
}

export function emptyMessageOptions(): MessageOptionsInput {
	return { tts: false, silent: false, suppressEmbeds: false, stickerIds: [] };
}
