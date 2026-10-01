import { ChannelType, Routes, type RouteLike } from 'discord.js';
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
	const guild = this.getCurrentNodeParameter('guild', { extractValue: true });
	return await withListRest(
		this,
		async (rest) =>
			await channelPage(
				rest,
				typeof guild === 'string' ? guild : undefined,
				filter,
				paginationToken,
			),
	);
}
