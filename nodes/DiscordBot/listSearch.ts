import { ChannelType, DiscordAPIError, Routes, type RouteLike } from 'discord.js';
import type {
	ILoadOptionsFunctions,
	INodeListSearchItems,
	INodeListSearchResult,
} from 'n8n-workflow';
import type { RestLike } from '../../shared/connection/client';
import { parseCredentials } from '../../shared/connection/options';
import { DiscordConnectionRegistry } from '../../shared/connection/registry';
import { getString, isJsonObject, objects, type JsonObject } from '../../shared/events/json';

const CACHE_TTL_MS = 30_000;
const MAX_CACHE_ENTRIES = 200;
const MAX_GUILDS_SCANNED = 10;
const cache = new Map<string, { expires: number; value: JsonObject[] }>();

const SENDABLE: ReadonlyMap<number, string> = new Map([
	[ChannelType.GuildText, '#'],
	[ChannelType.GuildAnnouncement, '📢 '],
	[ChannelType.GuildVoice, '🔊 '],
	[ChannelType.GuildStageVoice, '🎙️ '],
	[ChannelType.PublicThread, '🧵 '],
	[ChannelType.PrivateThread, '🧵 '],
	[ChannelType.AnnouncementThread, '🧵 '],
]);

export function clearListCache(): void {
	cache.clear();
}

/** Drops expired entries, then the oldest ones, so the cache stays small. */
function pruneCache(): void {
	if (cache.size <= MAX_CACHE_ENTRIES) {
		return;
	}
	const now = Date.now();
	for (const [key, entry] of cache) {
		if (entry.expires <= now) cache.delete(key);
	}
	for (const key of cache.keys()) {
		if (cache.size <= MAX_CACHE_ENTRIES) break;
		cache.delete(key);
	}
}

export function cacheSize(): number {
	return cache.size;
}

/** GET with a 30 s cache keyed by REST client and route, so typing in the list stays cheap. */
async function cachedList(
	rest: RestLike,
	route: RouteLike,
	key: string,
	pick: (body: unknown) => unknown,
): Promise<JsonObject[]> {
	const cacheKey = `${key}:${route}`;
	const hit = cache.get(cacheKey);
	if (hit !== undefined && hit.expires > Date.now()) {
		return hit.value;
	}
	const value = objects(pick(await rest.get(route)));
	cache.set(cacheKey, { expires: Date.now() + CACHE_TTL_MS, value });
	pruneCache();
	return value;
}

const restKeys = new WeakMap<object, string>();
let restCounter = 0;

function keyOf(rest: RestLike): string {
	let key = restKeys.get(rest);
	if (key === undefined) {
		restCounter += 1;
		key = `rest-${restCounter}`;
		restKeys.set(rest, key);
	}
	return key;
}

function matches(name: string, filter?: string): boolean {
	return (
		filter === undefined ||
		filter.trim() === '' ||
		name.toLowerCase().includes(filter.trim().toLowerCase())
	);
}

export async function listGuilds(rest: RestLike, filter?: string): Promise<INodeListSearchItems[]> {
	const guilds = await cachedList(rest, Routes.userGuilds(), keyOf(rest), (body) => body);
	return guilds
		.map((guild) => ({ name: getString(guild, 'name') ?? '', value: getString(guild, 'id') ?? '' }))
		.filter((guild) => guild.value !== '' && matches(guild.name, filter));
}

export async function listChannels(
	rest: RestLike,
	guildIds: string[],
	filter?: string,
): Promise<INodeListSearchItems[]> {
	const guilds = await cachedList(rest, Routes.userGuilds(), keyOf(rest), (body) => body);
	const names = new Map(
		guilds.map((guild) => [getString(guild, 'id'), getString(guild, 'name') ?? '']),
	);
	const results: INodeListSearchItems[] = [];
	for (const guildId of guildIds) {
		const channels = await cachedList(
			rest,
			Routes.guildChannels(guildId),
			keyOf(rest),
			(body) => body,
		);
		const threads = await cachedList(
			rest,
			Routes.guildActiveThreads(guildId),
			keyOf(rest),
			(body) => (isJsonObject(body) ? body.threads : []),
		);
		const sorted = [...channels].sort((a, b) => Number(a.position ?? 0) - Number(b.position ?? 0));
		for (const channel of [...sorted, ...threads]) {
			const prefix = typeof channel.type === 'number' ? SENDABLE.get(channel.type) : undefined;
			const name = getString(channel, 'name') ?? '';
			const id = getString(channel, 'id');
			const guildName = names.get(guildId) ?? guildId;
			if (prefix === undefined || id === undefined) continue;
			// Typing a server name lists its channels too.
			if (!matches(name, filter) && !matches(guildName, filter)) continue;
			results.push({ name: `${guildName} › ${prefix}${name}`, value: id });
		}
	}
	return results;
}

async function withListRest<T>(
	context: ILoadOptionsFunctions,
	fn: (rest: RestLike) => Promise<T>,
): Promise<T> {
	const options = parseCredentials(await context.getCredentials('discordBotApi'));
	return await DiscordConnectionRegistry.global().withRest(options, fn);
}

export async function searchGuilds(
	this: ILoadOptionsFunctions,
	filter?: string,
): Promise<INodeListSearchResult> {
	return { results: await withListRest(this, async (rest) => await listGuilds(rest, filter)) };
}

/**
 * Channels of the chosen server, or of every server of the bot ten servers per page (n8n asks
 * for the next page with the returned token). Pages without a match are skipped.
 */
export async function channelPage(
	rest: RestLike,
	guild: string | undefined,
	filter?: string,
	paginationToken?: string,
): Promise<INodeListSearchResult> {
	const guildIds =
		guild !== undefined && guild.trim() !== ''
			? [guild.trim()]
			: (await listGuilds(rest)).map((entry) => String(entry.value));
	const token = Number(paginationToken);
	let next = Number.isInteger(token) && token > 0 ? token : 0;
	const results: INodeListSearchItems[] = [];
	while (next < guildIds.length && results.length === 0) {
		const batch = guildIds.slice(next, next + MAX_GUILDS_SCANNED);
		next += batch.length;
		results.push(...(await listChannels(rest, batch, filter)));
	}
	return next < guildIds.length ? { results, paginationToken: String(next) } : { results };
}

export async function searchChannels(
	this: ILoadOptionsFunctions,
	filter?: string,
	paginationToken?: string,
): Promise<INodeListSearchResult> {
	const guild = currentGuild(this);
	return await withListRest(
		this,
		async (rest) => await channelPage(rest, guild, filter, paginationToken),
	);
}

export async function listRoles(
	rest: RestLike,
	guildId: string,
	filter?: string,
): Promise<INodeListSearchItems[]> {
	const roles = await cachedList(rest, Routes.guildRoles(guildId), keyOf(rest), (body) => body);
	return [...roles]
		.sort((a, b) => Number(b.position ?? 0) - Number(a.position ?? 0))
		.map((role) => ({ name: getString(role, 'name') ?? '', value: getString(role, 'id') ?? '' }))
		.filter((role) => role.value !== '' && matches(role.name, filter));
}

function memberItem(member: JsonObject): INodeListSearchItems | undefined {
	const user = isJsonObject(member.user) ? member.user : undefined;
	const id = user === undefined ? undefined : getString(user, 'id');
	if (user === undefined || id === undefined) {
		return undefined;
	}
	const username = getString(user, 'username') ?? id;
	const display = getString(member, 'nick') ?? getString(user, 'global_name') ?? username;
	return { name: `${display} (@${username})`, value: id };
}

/**
 * Members whose name starts with the filter. Without a filter the first members are listed;
 * that needs the members intent, so a refusal gives an empty list instead of breaking the form.
 */
export async function listMembers(
	rest: RestLike,
	guildId: string,
	filter?: string,
): Promise<INodeListSearchItems[]> {
	const typed = filter?.trim() ?? '';
	const request =
		typed === ''
			? rest.get(Routes.guildMembers(guildId), { query: new URLSearchParams({ limit: '25' }) })
			: rest.get(Routes.guildMembersSearch(guildId), {
					query: new URLSearchParams({ query: typed, limit: '25' }),
				});
	// 403: the bot lacks the access or the intent to list members. Anything else (a bad token, a
	// rate limit, Discord being down) goes on to n8n, which shows it.
	const members = await request.catch((error: unknown) =>
		error instanceof DiscordAPIError && error.status === 403 ? [] : Promise.reject(error),
	);
	return objects(members)
		.map(memberItem)
		.filter((item): item is INodeListSearchItems => item !== undefined);
}

/**
 * A parameter of the node being edited. n8n throws "Could not find property" for a parameter the
 * current operation does not have (Message → Send has no server), which must not break the list.
 */
export function currentParameter(
	context: ILoadOptionsFunctions,
	name: string,
	extractValue = false,
): unknown {
	try {
		return context.getCurrentNodeParameter(name, extractValue ? { extractValue: true } : undefined);
	} catch {
		return undefined;
	}
}

export function currentGuild(context: ILoadOptionsFunctions): string | undefined {
	const guild = currentParameter(context, 'guild', true);
	return typeof guild === 'string' && guild.trim() !== '' ? guild.trim() : undefined;
}

export async function searchRoles(
	this: ILoadOptionsFunctions,
	filter?: string,
): Promise<INodeListSearchResult> {
	const guild = currentGuild(this);
	if (guild === undefined) {
		return { results: [] };
	}
	return { results: await withListRest(this, async (rest) => await listRoles(rest, guild, filter)) };
}

export async function searchMembers(
	this: ILoadOptionsFunctions,
	filter?: string,
): Promise<INodeListSearchResult> {
	const guild = currentGuild(this);
	if (guild === undefined) {
		return { results: [] };
	}
	return {
		results: await withListRest(this, async (rest) => await listMembers(rest, guild, filter)),
	};
}
