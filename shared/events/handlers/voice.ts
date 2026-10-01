import { GatewayDispatchEvents } from 'discord.js';
import { toJson } from '../json';
import { scopedKey } from '../store';
import {
	created,
	passThrough,
	storeCreated,
	storeRemoved,
	storeUpdated,
	updated,
	type HandlerMap,
} from './helpers';

export const voiceHandlers: HandlerMap = {
	[GatewayDispatchEvents.VoiceStateUpdate]: (packet, { store }) => {
		const next = toJson(packet.d);
		const guildId = packet.d.guild_id;
		if (guildId === undefined) {
			return [created('voiceStateUpdate', packet, next)];
		}
		const key = scopedKey(guildId, packet.d.user_id);
		const previous = store.voiceStates.get(key);
		if (packet.d.channel_id === null) {
			store.voiceStates.delete(key);
		} else {
			store.voiceStates.set(key, next);
		}
		// Voice states are hydrated from GUILD_CREATE: no cached state means "was not in voice".
		if (previous === undefined) {
			return [{ ...created('voiceStateUpdate', packet, next), old: null, changes: null }];
		}
		// `member` is only sent with live updates, not with the GUILD_CREATE snapshot.
		return [updated('voiceStateUpdate', packet, previous, next, { ignoreKeys: ['member'] })];
	},
	[GatewayDispatchEvents.VoiceChannelEffectSend]: passThrough('voiceChannelEffectSend'),
	[GatewayDispatchEvents.VoiceServerUpdate]: passThrough('voiceServerUpdate'),
	[GatewayDispatchEvents.VoiceChannelStatusUpdate]: passThrough('voiceChannelStatusUpdate'),
	[GatewayDispatchEvents.VoiceChannelStartTimeUpdate]: passThrough('voiceChannelStartTimeUpdate'),
	[GatewayDispatchEvents.StageInstanceCreate]: (packet, { store }) =>
		storeCreated(store.stageInstances, packet.d.id, 'stageInstanceCreate', packet, packet.d),
	[GatewayDispatchEvents.StageInstanceUpdate]: (packet, { store }) =>
		storeUpdated(store.stageInstances, packet.d.id, 'stageInstanceUpdate', packet, packet.d),
	[GatewayDispatchEvents.StageInstanceDelete]: (packet, { store }) =>
		storeRemoved(store.stageInstances, packet.d.id, 'stageInstanceDelete', packet, packet.d),
};
