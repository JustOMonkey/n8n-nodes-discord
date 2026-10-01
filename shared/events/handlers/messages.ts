import { GatewayDispatchEvents } from 'discord.js';
import { toJson, type JsonObject } from '../json';
import { created, passThrough, removed, updated, type HandlerMap } from './helpers';

export const messageHandlers: HandlerMap = {
	[GatewayDispatchEvents.MessageCreate]: (packet, { store }) => {
		const message = toJson(packet.d);
		store.messages.set(message);
		return [created('messageCreate', packet, message)];
	},
	[GatewayDispatchEvents.MessageUpdate]: (packet, { store }) => {
		const next = toJson(packet.d);
		const previous = store.messages.get(packet.d.channel_id, packet.d.id);
		store.messages.set({ ...previous, ...next });
		return [updated('messageUpdate', packet, previous, next)];
	},
	[GatewayDispatchEvents.MessageDelete]: (packet, { store }) => {
		const previous = store.messages.get(packet.d.channel_id, packet.d.id);
		store.messages.delete(packet.d.channel_id, packet.d.id);
		return [removed('messageDelete', packet, packet.d, previous)];
	},
	[GatewayDispatchEvents.MessageDeleteBulk]: (packet, { store }) => {
		const previous = packet.d.ids
			.map((id) => store.messages.get(packet.d.channel_id, id))
			.filter((message): message is JsonObject => message !== undefined);
		for (const id of packet.d.ids) {
			store.messages.delete(packet.d.channel_id, id);
		}
		return [{ ...created('messageDeleteBulk', packet, packet.d), old: { messages: previous } }];
	},
	[GatewayDispatchEvents.MessageReactionAdd]: passThrough('messageReactionAdd'),
	[GatewayDispatchEvents.MessageReactionRemove]: passThrough('messageReactionRemove'),
	[GatewayDispatchEvents.MessageReactionRemoveAll]: passThrough('messageReactionRemoveAll'),
	[GatewayDispatchEvents.MessageReactionRemoveEmoji]: passThrough('messageReactionRemoveEmoji'),
	[GatewayDispatchEvents.MessagePollVoteAdd]: passThrough('messagePollVoteAdd'),
	[GatewayDispatchEvents.MessagePollVoteRemove]: passThrough('messagePollVoteRemove'),
	[GatewayDispatchEvents.TypingStart]: passThrough('typingStart'),
	[GatewayDispatchEvents.ChannelPinsUpdate]: passThrough('channelPinsUpdate'),
};
