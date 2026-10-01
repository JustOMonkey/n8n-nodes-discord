import { isDeepStrictEqual } from 'node:util';
import { GatewayDispatchEvents, type GatewayDispatchPayload } from 'discord.js';
import { getString, objects, toJson, type JsonObject } from '../json';
import type { NormalizedEvent } from '../types';
import { created, removed, updated, type HandlerMap } from './helpers';

interface ListDiff {
	created: JsonObject[];
	updated: Array<{ previous: JsonObject; next: JsonObject }>;
	deleted: JsonObject[];
}

function diffById(previous: JsonObject[], next: JsonObject[], idKey: string): ListDiff {
	const before = new Map(previous.map((item) => [getString(item, idKey), item]));
	const after = new Map(next.map((item) => [getString(item, idKey), item]));
	const diff: ListDiff = { created: [], updated: [], deleted: [] };
	for (const [id, item] of after) {
		const old = before.get(id);
		if (old === undefined) {
			diff.created.push(item);
		} else if (!isDeepStrictEqual(old, item)) {
			diff.updated.push({ previous: old, next: item });
		}
	}
	for (const [id, item] of before) {
		if (!after.has(id)) {
			diff.deleted.push(item);
		}
	}
	return diff;
}

/** GUILD_EMOJIS_UPDATE / GUILD_STICKERS_UPDATE carry the whole list: one event per changed item. */
function listEvents(
	prefix: 'emoji' | 'sticker',
	packet: GatewayDispatchPayload,
	guildId: string,
	previous: JsonObject[] | undefined,
	next: JsonObject[],
): NormalizedEvent[] {
	if (previous === undefined) {
		return [];
	}
	const diff = diffById(previous, next, 'id');
	return [
		...diff.created.map((item) =>
			created(`${prefix}Create`, packet, { ...item, guild_id: guildId }),
		),
		...diff.updated.map(({ previous: before, next: after }) =>
			updated(`${prefix}Update`, packet, before, after, {
				emitted: { ...after, guild_id: guildId },
			}),
		),
		...diff.deleted.map((item) =>
			removed(`${prefix}Delete`, packet, { ...item, guild_id: guildId }, item),
		),
	];
}

export const expressionHandlers: HandlerMap = {
	[GatewayDispatchEvents.GuildEmojisUpdate]: (packet, { store }) => {
		const next = objects(toJson(packet.d).emojis);
		const previous = store.emojis.get(packet.d.guild_id);
		store.emojis.set(packet.d.guild_id, next);
		return listEvents('emoji', packet, packet.d.guild_id, previous, next);
	},
	[GatewayDispatchEvents.GuildStickersUpdate]: (packet, { store }) => {
		const next = objects(toJson(packet.d).stickers);
		const previous = store.stickers.get(packet.d.guild_id);
		store.stickers.set(packet.d.guild_id, next);
		return listEvents('sticker', packet, packet.d.guild_id, previous, next);
	},
	[GatewayDispatchEvents.GuildSoundboardSoundCreate]: (packet, { store }) => {
		const sound = toJson(packet.d);
		const guildId = packet.d.guild_id;
		if (guildId !== undefined) {
			store.soundboardSounds.set(guildId, [...(store.soundboardSounds.get(guildId) ?? []), sound]);
		}
		return [created('guildSoundboardSoundCreate', packet, sound)];
	},
	[GatewayDispatchEvents.GuildSoundboardSoundUpdate]: (packet, { store }) => {
		const next = toJson(packet.d);
		const guildId = packet.d.guild_id;
		const list = guildId === undefined ? [] : (store.soundboardSounds.get(guildId) ?? []);
		const previous = list.find((sound) => sound.sound_id === packet.d.sound_id);
		if (guildId !== undefined) {
			store.soundboardSounds.set(guildId, [
				...list.filter((sound) => sound.sound_id !== packet.d.sound_id),
				next,
			]);
		}
		return [updated('guildSoundboardSoundUpdate', packet, previous, next)];
	},
	[GatewayDispatchEvents.GuildSoundboardSoundDelete]: (packet, { store }) => {
		const list = store.soundboardSounds.get(packet.d.guild_id) ?? [];
		const previous = list.find((sound) => sound.sound_id === packet.d.sound_id);
		store.soundboardSounds.set(
			packet.d.guild_id,
			list.filter((sound) => sound.sound_id !== packet.d.sound_id),
		);
		return [removed('guildSoundboardSoundDelete', packet, packet.d, previous)];
	},
	[GatewayDispatchEvents.GuildSoundboardSoundsUpdate]: (packet, { store }) => {
		store.soundboardSounds.set(packet.d.guild_id, objects(toJson(packet.d).soundboard_sounds));
		return [created('guildSoundboardSoundsUpdate', packet, packet.d)];
	},
	[GatewayDispatchEvents.SoundboardSounds]: (packet, { store }) => {
		store.soundboardSounds.set(packet.d.guild_id, objects(toJson(packet.d).soundboard_sounds));
		return [created('soundboardSounds', packet, packet.d)];
	},
};
