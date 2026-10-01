import type { IDataObject } from 'n8n-workflow';
import type { FilterKey } from './catalog';
import type { FilterContext } from './context';

export type ContentMode = 'contains' | 'equals' | 'startsWith' | 'regex';

export interface ContentFilter {
	mode: ContentMode;
	value: string;
	caseSensitive: boolean;
	regex?: RegExp;
}

export interface TriggerFilters {
	guildIds: string[];
	channelIds: string[];
	userIds: string[];
	excludeUserIds: string[];
	roleIds: string[];
	excludeRoleIds: string[];
	ignoreBots: boolean;
	ignoreWebhooks: boolean;
	ignoreSystem: boolean;
	ignoreSelf: boolean;
	scope: 'any' | 'guild' | 'dm';
	content?: ContentFilter;
	mentionsBot: boolean;
	hasAttachments: boolean;
	emojis: string[];
	auditActionTypes: number[];
	channelTypes: number[];
	connectionStatuses: string[];
	gatewayTypes: string[];
}

/** Node parameters (inside the "Filters" collection) read for each filter key. */
export const FILTER_FIELDS: Readonly<Record<FilterKey, readonly string[]>> = {
	guild: ['guildIds'],
	channel: ['channelIds'],
	user: ['userIds', 'excludeUserIds'],
	role: ['roleIds', 'excludeRoleIds'],
	ignoreBots: ['ignoreBots'],
	ignoreWebhooks: ['ignoreWebhooks'],
	ignoreSystem: ['ignoreSystem'],
	scope: ['scope'],
	content: ['contentMode', 'contentValue', 'contentCaseSensitive'],
	mentionsBot: ['mentionsBot'],
	hasAttachments: ['hasAttachments'],
	emoji: ['emojis'],
	auditAction: ['auditActionTypes'],
	channelType: ['channelTypes'],
	connectionStatus: ['connectionStatuses'],
	gatewayType: ['gatewayTypes'],
};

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

function parseNumbers(value: unknown): number[] {
	return parseIdList(value)
		.map((entry) => Number(entry))
		.filter((entry) => Number.isInteger(entry));
}

function parseContent(raw: IDataObject): ContentFilter | undefined {
	const value = typeof raw.contentValue === 'string' ? raw.contentValue : '';
	if (value === '') {
		return undefined;
	}
	const mode: ContentMode =
		raw.contentMode === 'equals' || raw.contentMode === 'startsWith' || raw.contentMode === 'regex'
			? raw.contentMode
			: 'contains';
	const caseSensitive = raw.contentCaseSensitive === true;
	return {
		mode,
		value,
		caseSensitive,
		// Throws a SyntaxError for an invalid pattern, surfaced by the node when it activates.
		regex: mode === 'regex' ? new RegExp(value, caseSensitive ? 'u' : 'iu') : undefined,
	};
}

/** Reads the "Filters" collection, keeping only the filters that apply to the selected event. */
export function parseFilters(
	raw: IDataObject,
	applicable: readonly FilterKey[],
	ignoreSelf: boolean,
): TriggerFilters {
	const has = (key: FilterKey): boolean => applicable.includes(key);
	const scope = raw.scope === 'dm' || raw.scope === 'guild' ? raw.scope : 'any';
	return {
		guildIds: has('guild') ? parseIdList(raw.guildIds) : [],
		channelIds: has('channel') ? parseIdList(raw.channelIds) : [],
		userIds: has('user') ? parseIdList(raw.userIds) : [],
		excludeUserIds: has('user') ? parseIdList(raw.excludeUserIds) : [],
		roleIds: has('role') ? parseIdList(raw.roleIds) : [],
		excludeRoleIds: has('role') ? parseIdList(raw.excludeRoleIds) : [],
		ignoreBots: has('ignoreBots') && raw.ignoreBots === true,
		ignoreWebhooks: has('ignoreWebhooks') && raw.ignoreWebhooks === true,
		ignoreSystem: has('ignoreSystem') && raw.ignoreSystem === true,
		ignoreSelf,
		scope: has('scope') ? scope : 'any',
		content: has('content') ? parseContent(raw) : undefined,
		mentionsBot: has('mentionsBot') && raw.mentionsBot === true,
		hasAttachments: has('hasAttachments') && raw.hasAttachments === true,
		emojis: has('emoji') ? parseIdList(raw.emojis) : [],
		auditActionTypes: has('auditAction') ? parseNumbers(raw.auditActionTypes) : [],
		channelTypes: has('channelType') ? parseNumbers(raw.channelTypes) : [],
		connectionStatuses: has('connectionStatus') ? parseIdList(raw.connectionStatuses) : [],
		gatewayTypes: has('gatewayType') ? parseIdList(raw.gatewayTypes) : [],
	};
}

function matchesContent(content: string, filter: ContentFilter): boolean {
	if (filter.regex) {
		return filter.regex.test(content);
	}
	const haystack = filter.caseSensitive ? content : content.toLowerCase();
	const needle = filter.caseSensitive ? filter.value : filter.value.toLowerCase();
	switch (filter.mode) {
		case 'equals':
			return haystack === needle;
		case 'startsWith':
			return haystack.startsWith(needle);
		default:
			return haystack.includes(needle);
	}
}

function oneOf<T>(allowed: readonly T[], value: T | undefined): boolean {
	return allowed.length === 0 || (value !== undefined && allowed.includes(value));
}

export function matchesFilters(context: FilterContext, filters: TriggerFilters): boolean {
	if (filters.ignoreSelf && context.isSelf) return false;
	if (filters.ignoreBots && context.isBot) return false;
	if (filters.ignoreWebhooks && context.isWebhook) return false;
	if (filters.ignoreSystem && context.isSystem) return false;
	if (filters.scope === 'guild' && context.guildId === undefined) return false;
	if (filters.scope === 'dm' && !context.isDm) return false;
	if (!oneOf(filters.guildIds, context.guildId)) return false;
	if (
		filters.channelIds.length > 0 &&
		!context.channelIds.some((channelId) => filters.channelIds.includes(channelId))
	) {
		return false;
	}
	if (!oneOf(filters.userIds, context.userId)) return false;
	if (context.userId !== undefined && filters.excludeUserIds.includes(context.userId)) return false;
	if (
		filters.roleIds.length > 0 &&
		!context.roleIds.some((roleId) => filters.roleIds.includes(roleId))
	) {
		return false;
	}
	if (context.roleIds.some((roleId) => filters.excludeRoleIds.includes(roleId))) return false;
	if (filters.content && !matchesContent(context.content ?? '', filters.content)) return false;
	if (filters.mentionsBot && !context.mentionsBot) return false;
	if (filters.hasAttachments && context.attachmentCount === 0) return false;
	if (
		filters.emojis.length > 0 &&
		!(
			context.emoji !== undefined &&
			((context.emoji.id !== undefined && filters.emojis.includes(context.emoji.id)) ||
				(context.emoji.name !== undefined && filters.emojis.includes(context.emoji.name)))
		)
	) {
		return false;
	}
	if (!oneOf(filters.auditActionTypes, context.auditActionType)) return false;
	if (!oneOf(filters.channelTypes, context.channelType)) return false;
	if (!oneOf(filters.connectionStatuses, context.connectionStatus)) return false;
	if (!oneOf(filters.gatewayTypes, context.gatewayType)) return false;
	return true;
}
