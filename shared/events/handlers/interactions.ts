import { GatewayDispatchEvents } from 'discord.js';
import { interactionEventName } from '../../interactions/payload';
import { toJson } from '../json';
import { created, type HandlerMap } from './helpers';

/** Component, modal, command and autocomplete interactions; other types stay raw-only. */
export const interactionHandlers: HandlerMap = {
	[GatewayDispatchEvents.InteractionCreate]: (packet) => {
		const interaction = toJson(packet.d);
		const name = interactionEventName(interaction);
		return name === undefined ? [] : [created(name, packet, interaction)];
	},
};
