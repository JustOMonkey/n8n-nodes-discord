import type { GatewayDispatchEvents, GatewayDispatchPayload } from 'discord.js';
import { computeChanges } from '../diff';
import { isJsonObject, toJson, withoutKeys, type JsonObject } from '../json';
import type { EntityStore, KeyedCache } from '../store';
import type { NormalizedEvent } from '../types';

export type PacketOf<T extends GatewayDispatchEvents> = Extract<GatewayDispatchPayload, { t: T }>;

/** Tells GUILD_CREATE/GUILD_DELETE apart: startup load, outage, or the bot joining/leaving. */
export interface GuildLifecycle {
	readonly startup: Set<string>;
	readonly outage: Set<string>;
}

export interface PipelineContext {
	readonly store: EntityStore;
	readonly guilds: GuildLifecycle;
}

export type PacketHandler<T extends GatewayDispatchEvents> = (
	packet: PacketOf<T>,
	context: PipelineContext,
) => NormalizedEvent[];

export type HandlerMap = { [T in GatewayDispatchEvents]?: PacketHandler<T> };

/** The packet payload as JSON; a few dispatch types (e.g. RESUMED) carry none. */
export function payloadOf(packet: GatewayDispatchPayload): JsonObject {
	const payload: unknown = packet.d;
	return isJsonObject(payload) ? payload : {};
}

export function created(
	name: string,
	packet: GatewayDispatchPayload,
	data: object,
): NormalizedEvent {
	return { name, gatewayType: packet.t, data: toJson(data), source: payloadOf(packet) };
}

export function removed(
	name: string,
	packet: GatewayDispatchPayload,
	data: object,
	previous: JsonObject | undefined,
): NormalizedEvent {
	return { ...created(name, packet, data), old: previous ?? null };
}

export function updated(
	name: string,
	packet: GatewayDispatchPayload,
	previous: JsonObject | undefined,
	next: JsonObject,
	options: { emitted?: object; ignoreKeys?: readonly string[] } = {},
): NormalizedEvent {
	const event = created(name, packet, options.emitted ?? next);
	if (previous === undefined) {
		return { ...event, old: null, changes: null, partial: true };
	}
	const ignoreKeys = options.ignoreKeys ?? [];
	return {
		...event,
		old: previous,
		changes: computeChanges(withoutKeys(previous, ignoreKeys), withoutKeys(next, ignoreKeys)),
	};
}

export function passThrough(name: string): (packet: GatewayDispatchPayload) => NormalizedEvent[] {
	return (packet) => [created(name, packet, payloadOf(packet))];
}

export function storeCreated(
	cache: KeyedCache,
	key: string,
	name: string,
	packet: GatewayDispatchPayload,
	data: object,
): NormalizedEvent[] {
	cache.set(key, toJson(data));
	return [created(name, packet, data)];
}

export function storeUpdated(
	cache: KeyedCache,
	key: string,
	name: string,
	packet: GatewayDispatchPayload,
	data: object,
	ignoreKeys?: readonly string[],
): NormalizedEvent[] {
	const next = toJson(data);
	const previous = cache.get(key);
	cache.merge(key, next);
	return [updated(name, packet, previous, next, { ignoreKeys })];
}

export function storeRemoved(
	cache: KeyedCache,
	key: string,
	name: string,
	packet: GatewayDispatchPayload,
	data: object,
): NormalizedEvent[] {
	const previous = cache.get(key);
	cache.delete(key);
	return [removed(name, packet, data, previous)];
}
