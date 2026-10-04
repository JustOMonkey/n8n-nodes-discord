import { GatewayDispatchEvents } from 'discord.js';
import { toJson, withoutKeys } from '../json';
import { GUILD_COLLECTION_KEYS, scopedKey } from '../store';
import { created, passThrough, removed, updated, type HandlerMap } from './helpers';

export const guildHandlers: HandlerMap = {
	[GatewayDispatchEvents.Ready]: (packet, { store, guilds }) => {
		// Each shard sends its own READY listing only its guilds: reload those, keep the other
		// shards' state. The following GUILD_CREATE packets are a load, not the bot joining.
		store.selfUserId = packet.d.user.id;
		store.selfUser = toJson(packet.d.user);
		for (const guild of packet.d.guilds) {
			store.purgeGuild(guild.id);
			guilds.outage.delete(guild.id);
			guilds.startup.add(guild.id);
		}
		return passThrough('botReady')(packet);
	},
	[GatewayDispatchEvents.GuildCreate]: (packet, { store, guilds }) => {
		const guild = toJson(packet.d);
		const known = store.guilds.has(packet.d.id);
		store.hydrateGuild(guild);
		if (guilds.startup.delete(packet.d.id)) {
			return [];
		}
		if (guilds.outage.delete(packet.d.id)) {
			return [created('guildAvailable', packet, guild)];
		}
		return known ? [] : [created('guildCreate', packet, guild)];
	},
	[GatewayDispatchEvents.GuildUpdate]: (packet, { store }) => {
		const next = toJson(packet.d);
		const previous = store.guilds.get(packet.d.id);
		store.refreshGuild(next);
		return [
			updated('guildUpdate', packet, previous, withoutKeys(next, GUILD_COLLECTION_KEYS), {
				emitted: next,
			}),
		];
	},
	[GatewayDispatchEvents.GuildDelete]: (packet, { store, guilds }) => {
		const previous = store.guilds.get(packet.d.id);
		if (packet.d.unavailable === true) {
			guilds.outage.add(packet.d.id);
			return [removed('guildUnavailable', packet, packet.d, previous)];
		}
		store.purgeGuild(packet.d.id);
		return [removed('guildDelete', packet, packet.d, previous)];
	},
	[GatewayDispatchEvents.GuildRoleCreate]: (packet, { store }) => {
		store.roles.set(scopedKey(packet.d.guild_id, packet.d.role.id), toJson(packet.d.role));
		return [created('roleCreate', packet, packet.d)];
	},
	[GatewayDispatchEvents.GuildRoleUpdate]: (packet, { store }) => {
		const key = scopedKey(packet.d.guild_id, packet.d.role.id);
		const previous = store.roles.get(key);
		const next = toJson(packet.d.role);
		store.roles.set(key, next);
		return [updated('roleUpdate', packet, previous, next, { emitted: packet.d })];
	},
	[GatewayDispatchEvents.GuildRoleDelete]: (packet, { store }) => {
		const key = scopedKey(packet.d.guild_id, packet.d.role_id);
		const previous = store.roles.get(key);
		store.roles.delete(key);
		return [removed('roleDelete', packet, packet.d, previous)];
	},
	[GatewayDispatchEvents.GuildBanAdd]: passThrough('guildBanAdd'),
	[GatewayDispatchEvents.GuildBanRemove]: passThrough('guildBanRemove'),
	[GatewayDispatchEvents.GuildAuditLogEntryCreate]: passThrough('guildAuditLogEntryCreate'),
	[GatewayDispatchEvents.GuildIntegrationsUpdate]: passThrough('guildIntegrationsUpdate'),
};
