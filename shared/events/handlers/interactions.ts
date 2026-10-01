import { GatewayDispatchEvents } from 'discord.js';
import { interactionEventName } from '../../interactions/payload';
import { toJson } from '../json';
import { created, type HandlerMap } from './helpers';

/** Component and modal interactions; commands and autocomplete stay raw-only until Phase 3. */
export const interactionHandlers: HandlerMap = {
	[GatewayDispatchEvents.InteractionCreate]: (packet) => {
		const interaction = toJson(packet.d);
		const name = interactionEventName(interaction);
		return name === undefined ? [] : [created(name, packet, interaction)];
	},
};
