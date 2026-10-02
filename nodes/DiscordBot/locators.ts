import type { INodeProperties } from 'n8n-workflow';
import { DiscordInputError } from '../../shared/api/errors';
import { parseDiscordLink, parseSnowflake } from '../../shared/api/resolvers';
import { isJsonObject } from '../../shared/events/json';
import type { OperationContext } from './context';

const ID_PATTERN = '^\\s*(<[@#][!&]?)?\\d{17,20}>?\\s*$';
const LINK_PATTERN =
	'https?:\\/\\/(?:(?:ptb|canary)\\.)?discord(?:app)?\\.com\\/channels\\/(?:\\d+|@me)\\/\\d+';

const idMode = (placeholder: string) => ({
	displayName: 'By ID',
	name: 'id',
	type: 'string' as const,
	placeholder,
	validation: [
		{
			type: 'regex' as const,
			properties: { regex: ID_PATTERN, errorMessage: 'Not a valid Discord ID' },
		},
	],
});

export function guildLocator(required = false): INodeProperties {
	return {
		displayName: 'Server',
		name: 'guild',
		type: 'resourceLocator',
		...(required ? { required: true } : {}),
		default: { mode: 'list', value: '' },
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: { searchListMethod: 'searchGuilds', searchable: true },
			},
			idMode('111111111111111111'),
		],
	};
}

export function channelLocator(
	name = 'channel',
	displayName = 'Channel',
	required = true,
): INodeProperties {
	return {
		displayName,
		name,
		type: 'resourceLocator',
		required,
		default: { mode: 'list', value: '' },
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: { searchListMethod: 'searchChannels', searchable: true },
			},
			idMode('222222222222222222'),
			{
				displayName: 'By URL',
				name: 'url',
				type: 'string',
				placeholder: 'https://discord.com/channels/111111111111111111/222222222222222222',
				validation: [
					{
						type: 'regex',
						properties: { regex: LINK_PATTERN, errorMessage: 'Not a Discord channel link' },
					},
				],
			},
		],
	};
}

export function messageLocator(): INodeProperties {
	return {
		displayName: 'Message',
		name: 'message',
		type: 'resourceLocator',
		required: true,
		default: { mode: 'url', value: '' },
		description: 'A message link (Discord → right-click → Copy Message Link) also sets the channel',
		modes: [
			{
				displayName: 'By URL',
				name: 'url',
				type: 'string',
				placeholder:
					'https://discord.com/channels/111111111111111111/222222222222222222/333333333333333333',
				validation: [
					{
						type: 'regex',
						properties: {
							regex: `${LINK_PATTERN}\\/\\d+`,
							errorMessage: 'Not a Discord message link',
						},
					},
				],
			},
			idMode('333333333333333333'),
		],
	};
}

interface LocatorValue {
	mode: string;
	value: string;
}

function locatorValue(raw: unknown): LocatorValue {
	if (isJsonObject(raw)) {
		return {
			mode: typeof raw.mode === 'string' ? raw.mode : 'id',
			value: String(raw.value ?? '').trim(),
		};
	}
	return { mode: 'id', value: String(raw ?? '').trim() };
}

function idFromLocator(locator: LocatorValue, what: string, pick: 'channel' | 'message'): string {
	if (locator.mode === 'url') {
		const link = parseDiscordLink(locator.value);
		const id = pick === 'channel' ? link?.channelId : link?.messageId;
		if (id === undefined) {
			throw new DiscordInputError(`"${locator.value}" is not a Discord ${pick} link`);
		}
		return id;
	}
	return parseSnowflake(locator.value, what);
}

export function readGuildId(
	context: OperationContext,
	itemIndex: number,
	name = 'guild',
): string | undefined {
	const locator = locatorValue(context.getNodeParameter(name, itemIndex, ''));
	return locator.value === '' ? undefined : parseSnowflake(locator.value, 'Server');
}

export function readChannelId(
	context: OperationContext,
	itemIndex: number,
	name = 'channel',
): string {
	return idFromLocator(
		locatorValue(context.getNodeParameter(name, itemIndex, '')),
		'Channel',
		'channel',
	);
}

export function readMessageRef(
	context: OperationContext,
	itemIndex: number,
): { channelId: string; messageId: string } {
	const message = locatorValue(context.getNodeParameter('message', itemIndex, ''));
	if (message.mode === 'url') {
		const link = parseDiscordLink(message.value);
		if (link?.messageId === undefined) {
			throw new DiscordInputError(`"${message.value}" is not a Discord message link`);
		}
		return { channelId: link.channelId, messageId: link.messageId };
	}
	return {
		channelId: readChannelId(context, itemIndex),
		messageId: parseSnowflake(message.value, 'Message'),
	};
}

function listAndIdLocator(
	name: string,
	displayName: string,
	searchListMethod: string,
	placeholder: string,
): INodeProperties {
	return {
		displayName,
		name,
		type: 'resourceLocator',
		required: true,
		default: { mode: 'list', value: '' },
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: { searchListMethod, searchable: true },
			},
			idMode(placeholder),
		],
	};
}

/** A role of the chosen server (the `guild` parameter). */
export function roleLocator(name = 'role', displayName = 'Role'): INodeProperties {
	return listAndIdLocator(name, displayName, 'searchRoles', '444444444444444444');
}

/** A member of the chosen server (the `guild` parameter), searched by name. */
export function memberLocator(name = 'member', displayName = 'Member'): INodeProperties {
	return listAndIdLocator(name, displayName, 'searchMembers', '333333333333333333');
}

/** A Discord ID from a locator or a plain string parameter; mentions are accepted. */
export function readId(
	context: OperationContext,
	itemIndex: number,
	name: string,
	what: string,
): string {
	return parseSnowflake(locatorValue(context.getNodeParameter(name, itemIndex, '')).value, what);
}

export function requireGuildId(
	context: OperationContext,
	itemIndex: number,
	name = 'guild',
): string {
	const id = readGuildId(context, itemIndex, name);
	if (id === undefined) {
		throw new DiscordInputError('Pick a server', 'Choose it from the list or paste its ID');
	}
	return id;
}
