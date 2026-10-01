import { GatewayDispatchEvents } from 'discord.js';
import { getObject, getString, objects, toJson } from '../json';
import { scopedKey } from '../store';
import { created, removed, updated, type HandlerMap } from './helpers';

const HYDRATION_NONCE_PREFIX = 'n8n-hydrate-';

/**
 * Nonce of the member requests the connection sends after GUILD_CREATE: without the Presence
 * intent Discord only lists the bot and voice users there, so the other members are requested
 * to give their first update a previous state. Fits Discord's 32-character nonce limit.
 */
export function hydrationNonce(guildId: string): string {
	return `${HYDRATION_NONCE_PREFIX}${guildId}`;
}

export const memberHandlers: HandlerMap = {
	[GatewayDispatchEvents.GuildMemberAdd]: (packet, { store }) => {
		const member = toJson(packet.d);
		const userId = getString(getObject(member, 'user'), 'id');
		if (userId !== undefined) {
			store.members.set(scopedKey(packet.d.guild_id, userId), member);
		}
		return [created('guildMemberAdd', packet, member)];
	},
	[GatewayDispatchEvents.GuildMemberUpdate]: (packet, { store }) => {
		const key = scopedKey(packet.d.guild_id, packet.d.user.id);
		const next = toJson(packet.d);
		const previous = store.members.get(key);
		store.members.merge(key, next);
		return [updated('guildMemberUpdate', packet, previous, next)];
	},
	[GatewayDispatchEvents.GuildMemberRemove]: (packet, { store }) => {
		const key = scopedKey(packet.d.guild_id, packet.d.user.id);
		const previous = store.members.get(key);
		store.members.delete(key);
		return [removed('guildMemberRemove', packet, packet.d, previous)];
	},
	[GatewayDispatchEvents.GuildMembersChunk]: (packet, { store }) => {
		for (const member of objects(toJson(packet.d).members)) {
			const userId = getString(getObject(member, 'user'), 'id');
			if (userId !== undefined) {
				store.members.set(scopedKey(packet.d.guild_id, userId), {
					...member,
					guild_id: packet.d.guild_id,
				});
			}
		}
		// Chunks answering our own hydration requests only feed the store.
		if (packet.d.nonce?.startsWith(HYDRATION_NONCE_PREFIX)) {
			return [];
		}
		return [created('guildMembersChunk', packet, packet.d)];
	},
	[GatewayDispatchEvents.PresenceUpdate]: (packet, { store }) => {
		const key = scopedKey(packet.d.guild_id, packet.d.user.id);
		const next = toJson(packet.d);
		const previous = store.presences.get(key);
		store.presences.set(key, next);
		return [updated('presenceUpdate', packet, previous, next)];
	},
	[GatewayDispatchEvents.UserUpdate]: (packet, { store }) => {
		const next = toJson(packet.d);
		const previous = packet.d.id === store.selfUserId ? (store.selfUser ?? undefined) : undefined;
		if (packet.d.id === store.selfUserId) {
			store.selfUser = next;
		}
		return [updated('userUpdate', packet, previous, next)];
	},
};
