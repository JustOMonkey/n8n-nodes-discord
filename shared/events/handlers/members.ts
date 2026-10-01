import { GatewayDispatchEvents } from 'discord.js';
import { getObject, getString, objects, toJson } from '../json';
import { scopedKey } from '../store';
import { created, removed, updated, type HandlerMap } from './helpers';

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
