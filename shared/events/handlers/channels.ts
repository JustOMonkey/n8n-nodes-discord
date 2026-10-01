import { GatewayDispatchEvents } from 'discord.js';
import { getString, objects, toJson } from '../json';
import { passThrough, removed, storeCreated, storeUpdated, type HandlerMap } from './helpers';

export const channelHandlers: HandlerMap = {
	[GatewayDispatchEvents.ChannelCreate]: (packet, { store }) =>
		storeCreated(store.channels, packet.d.id, 'channelCreate', packet, packet.d),
	[GatewayDispatchEvents.ChannelUpdate]: (packet, { store }) =>
		storeUpdated(store.channels, packet.d.id, 'channelUpdate', packet, packet.d),
	[GatewayDispatchEvents.ChannelDelete]: (packet, { store }) => {
		const previous = store.channels.get(packet.d.id);
		store.deleteChannel(packet.d.id);
		return [removed('channelDelete', packet, packet.d, previous)];
	},
	[GatewayDispatchEvents.ThreadCreate]: (packet, { store }) =>
		storeCreated(store.channels, packet.d.id, 'threadCreate', packet, packet.d),
	[GatewayDispatchEvents.ThreadUpdate]: (packet, { store }) =>
		storeUpdated(store.channels, packet.d.id, 'threadUpdate', packet, packet.d),
	[GatewayDispatchEvents.ThreadDelete]: (packet, { store }) => {
		const previous = store.channels.get(packet.d.id);
		store.deleteChannel(packet.d.id);
		return [removed('threadDelete', packet, packet.d, previous)];
	},
	[GatewayDispatchEvents.ThreadListSync]: (packet, { store }) => {
		for (const thread of objects(toJson(packet.d).threads)) {
			const threadId = getString(thread, 'id');
			if (threadId !== undefined) {
				store.channels.set(threadId, { ...thread, guild_id: packet.d.guild_id });
			}
		}
		return passThrough('threadListSync')(packet);
	},
	[GatewayDispatchEvents.ThreadMemberUpdate]: passThrough('threadMemberUpdate'),
	[GatewayDispatchEvents.ThreadMembersUpdate]: passThrough('threadMembersUpdate'),
	[GatewayDispatchEvents.WebhooksUpdate]: passThrough('webhooksUpdate'),
};
