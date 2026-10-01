import { getObject, getString, objects, withoutKeys, type JsonObject } from './json';

/** Keys of GUILD_CREATE / GUILD_UPDATE payloads cached on their own instead of on the guild. */
export const GUILD_COLLECTION_KEYS: readonly string[] = [
	'channels',
	'threads',
	'members',
	'presences',
	'voice_states',
	'stage_instances',
	'guild_scheduled_events',
	'soundboard_sounds',
	'roles',
	'emojis',
	'stickers',
];

export function scopedKey(guildId: string, id: string): string {
	return `${guildId}:${id}`;
}

export class KeyedCache {
	private readonly entries = new Map<string, JsonObject>();

	get size(): number {
		return this.entries.size;
	}

	get(key: string): JsonObject | undefined {
		return this.entries.get(key);
	}

	has(key: string): boolean {
		return this.entries.has(key);
	}

	set(key: string, value: JsonObject): void {
		this.entries.set(key, value);
	}

	/** Shallow-merges `value` over the cached entry: gateway updates can be partial. */
	merge(key: string, value: JsonObject): void {
		this.entries.set(key, { ...this.entries.get(key), ...value });
	}

	delete(key: string): void {
		this.entries.delete(key);
	}

	deleteWhere(predicate: (value: JsonObject, key: string) => boolean): void {
		for (const [key, value] of this.entries) {
			if (predicate(value, key)) {
				this.entries.delete(key);
			}
		}
	}

	clear(): void {
		this.entries.clear();
	}
}

export class ListCache {
	private readonly lists = new Map<string, JsonObject[]>();

	get(guildId: string): JsonObject[] | undefined {
		return this.lists.get(guildId);
	}

	set(guildId: string, items: JsonObject[]): void {
		this.lists.set(guildId, items);
	}

	delete(guildId: string): void {
		this.lists.delete(guildId);
	}

	clear(): void {
		this.lists.clear();
	}
}

interface CachedMessage {
	readonly message: JsonObject;
	readonly storedAt: number;
}

const PRUNE_EVERY_INSERTS = 500;

/** Recent messages per channel (LRU + lifetime), to return the previous version on edit/delete. */
export class MessageCache {
	private readonly channels = new Map<string, Map<string, CachedMessage>>();

	private insertsSincePrune = 0;

	constructor(
		private readonly maxPerChannel: number,
		private readonly lifetimeMs: number,
		private readonly now: () => number,
	) {}

	get(channelId: string, messageId: string): JsonObject | undefined {
		const channel = this.channels.get(channelId);
		const entry = channel?.get(messageId);
		if (entry === undefined) {
			return undefined;
		}
		if (this.isExpired(entry)) {
			channel?.delete(messageId);
			return undefined;
		}
		return entry.message;
	}

	set(message: JsonObject): void {
		const channelId = getString(message, 'channel_id');
		const messageId = getString(message, 'id');
		if (this.maxPerChannel === 0 || channelId === undefined || messageId === undefined) {
			return;
		}
		let channel = this.channels.get(channelId);
		if (channel === undefined) {
			channel = new Map();
			this.channels.set(channelId, channel);
		}
		// Re-inserting moves the message to the most recent position of the Map.
		channel.delete(messageId);
		channel.set(messageId, { message, storedAt: this.now() });
		for (const oldest of channel.keys()) {
			if (channel.size <= this.maxPerChannel) {
				break;
			}
			channel.delete(oldest);
		}
		this.insertsSincePrune += 1;
		if (this.insertsSincePrune >= PRUNE_EVERY_INSERTS) {
			this.pruneExpired();
		}
	}

	delete(channelId: string, messageId: string): void {
		this.channels.get(channelId)?.delete(messageId);
	}

	deleteChannel(channelId: string): void {
		this.channels.delete(channelId);
	}

	deleteWhere(predicate: (message: JsonObject) => boolean): void {
		for (const channel of this.channels.values()) {
			for (const [messageId, entry] of channel) {
				if (predicate(entry.message)) {
					channel.delete(messageId);
				}
			}
		}
	}

	pruneExpired(): void {
		this.insertsSincePrune = 0;
		for (const [channelId, channel] of this.channels) {
			for (const [messageId, entry] of channel) {
				if (this.isExpired(entry)) {
					channel.delete(messageId);
				}
			}
			if (channel.size === 0) {
				this.channels.delete(channelId);
			}
		}
	}

	clear(): void {
		this.channels.clear();
		this.insertsSincePrune = 0;
	}

	private isExpired(entry: CachedMessage): boolean {
		return this.lifetimeMs > 0 && this.now() - entry.storedAt > this.lifetimeMs;
	}
}

export interface StoreLimits {
	messagesPerChannel: number;
	messageLifetimeMs: number;
}

/** Last known state of every entity the gateway told us about, in Discord API format. */
export class EntityStore {
	selfUserId: string | null = null;

	selfUser: JsonObject | null = null;

	readonly guilds = new KeyedCache();

	readonly channels = new KeyedCache();

	readonly roles = new KeyedCache();

	readonly members = new KeyedCache();

	readonly voiceStates = new KeyedCache();

	readonly presences = new KeyedCache();

	readonly scheduledEvents = new KeyedCache();

	readonly stageInstances = new KeyedCache();

	readonly autoModRules = new KeyedCache();

	readonly integrations = new KeyedCache();

	readonly entitlements = new KeyedCache();

	readonly subscriptions = new KeyedCache();

	readonly emojis = new ListCache();

	readonly stickers = new ListCache();

	readonly soundboardSounds = new ListCache();

	readonly messages: MessageCache;

	constructor(limits: StoreLimits, now: () => number = Date.now) {
		this.messages = new MessageCache(limits.messagesPerChannel, limits.messageLifetimeMs, now);
	}

	reset(): void {
		this.selfUserId = null;
		this.selfUser = null;
		for (const cache of this.keyedCaches()) {
			cache.clear();
		}
		for (const list of [this.emojis, this.stickers, this.soundboardSounds]) {
			list.clear();
		}
		this.messages.clear();
	}

	/** Updates the guild entry and the lists GUILD_UPDATE carries (roles, emojis, stickers). */
	refreshGuild(guild: JsonObject): void {
		const guildId = getString(guild, 'id');
		if (guildId === undefined) {
			return;
		}
		this.guilds.merge(guildId, withoutKeys(guild, GUILD_COLLECTION_KEYS));
		for (const role of objects(guild.roles)) {
			const roleId = getString(role, 'id');
			if (roleId !== undefined) {
				this.roles.set(scopedKey(guildId, roleId), role);
			}
		}
		if (Array.isArray(guild.emojis)) {
			this.emojis.set(guildId, objects(guild.emojis));
		}
		if (Array.isArray(guild.stickers)) {
			this.stickers.set(guildId, objects(guild.stickers));
		}
	}

	/** Loads everything a GUILD_CREATE carries. */
	hydrateGuild(guild: JsonObject): void {
		const guildId = getString(guild, 'id');
		if (guildId === undefined) {
			return;
		}
		this.refreshGuild(guild);
		for (const channel of [...objects(guild.channels), ...objects(guild.threads)]) {
			const channelId = getString(channel, 'id');
			if (channelId !== undefined) {
				this.channels.set(channelId, { ...channel, guild_id: guildId });
			}
		}
		for (const member of objects(guild.members)) {
			const userId = getString(getObject(member, 'user'), 'id');
			if (userId !== undefined) {
				this.members.set(scopedKey(guildId, userId), { ...member, guild_id: guildId });
			}
		}
		for (const state of objects(guild.voice_states)) {
			const userId = getString(state, 'user_id');
			if (userId !== undefined && getString(state, 'channel_id') !== undefined) {
				this.voiceStates.set(scopedKey(guildId, userId), { ...state, guild_id: guildId });
			}
		}
		for (const presence of objects(guild.presences)) {
			const userId = getString(getObject(presence, 'user'), 'id');
			if (userId !== undefined) {
				this.presences.set(scopedKey(guildId, userId), { ...presence, guild_id: guildId });
			}
		}
		for (const scheduledEvent of objects(guild.guild_scheduled_events)) {
			const eventId = getString(scheduledEvent, 'id');
			if (eventId !== undefined) {
				this.scheduledEvents.set(eventId, scheduledEvent);
			}
		}
		for (const stage of objects(guild.stage_instances)) {
			const stageId = getString(stage, 'id');
			if (stageId !== undefined) {
				this.stageInstances.set(stageId, stage);
			}
		}
		this.soundboardSounds.set(guildId, objects(guild.soundboard_sounds));
	}

	deleteChannel(channelId: string): void {
		this.channels.delete(channelId);
		this.messages.deleteChannel(channelId);
	}

	purgeGuild(guildId: string): void {
		const inGuild = (value: JsonObject): boolean => getString(value, 'guild_id') === guildId;
		const scoped = (_value: JsonObject, key: string): boolean => key.startsWith(`${guildId}:`);
		this.guilds.delete(guildId);
		this.channels.deleteWhere(inGuild);
		for (const cache of [
			this.roles,
			this.members,
			this.voiceStates,
			this.presences,
			this.integrations,
		]) {
			cache.deleteWhere(scoped);
		}
		for (const cache of [this.scheduledEvents, this.stageInstances, this.autoModRules]) {
			cache.deleteWhere(inGuild);
		}
		for (const list of [this.emojis, this.stickers, this.soundboardSounds]) {
			list.delete(guildId);
		}
		this.messages.deleteWhere(inGuild);
	}

	private keyedCaches(): KeyedCache[] {
		return [
			this.guilds,
			this.channels,
			this.roles,
			this.members,
			this.voiceStates,
			this.presences,
			this.scheduledEvents,
			this.stageInstances,
			this.autoModRules,
			this.integrations,
			this.entitlements,
			this.subscriptions,
		];
	}
}
