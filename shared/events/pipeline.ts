import type { GatewayDispatchPayload } from 'discord.js';
import { deriveEvents } from './derived';
import { channelHandlers } from './handlers/channels';
import { expressionHandlers } from './handlers/expressions';
import { guildHandlers } from './handlers/guilds';
import { interactionHandlers } from './handlers/interactions';
import { payloadOf, type HandlerMap, type PipelineContext } from './handlers/helpers';
import { memberHandlers } from './handlers/members';
import { messageHandlers } from './handlers/messages';
import { miscHandlers } from './handlers/misc';
import { voiceHandlers } from './handlers/voice';
import type { EntityStore } from './store';
import type { NormalizedEvent } from './types';

const HANDLERS: HandlerMap = {
	...guildHandlers,
	...messageHandlers,
	...memberHandlers,
	...channelHandlers,
	...voiceHandlers,
	...expressionHandlers,
	...miscHandlers,
	...interactionHandlers,
};

export const HANDLED_PACKET_TYPES: ReadonlySet<string> = new Set(Object.keys(HANDLERS));

type AnyPacketHandler = (
	packet: GatewayDispatchPayload,
	context: PipelineContext,
) => NormalizedEvent[];

/** Turns gateway packets into normalized events while keeping the entity store up to date. */
export class EventPipeline {
	private readonly context: PipelineContext;

	constructor(readonly store: EntityStore) {
		this.context = { store, guilds: { startup: new Set(), outage: new Set() } };
	}

	ingest(packet: GatewayDispatchPayload): NormalizedEvent[] {
		// The map is keyed by packet type, so the handler found always matches the packet;
		// TypeScript cannot correlate the two through the union, hence the widening.
		const handler = HANDLERS[packet.t] as AnyPacketHandler | undefined;
		const events = handler ? handler(packet, this.context) : [];
		const source = payloadOf(packet);
		const derived = events.flatMap((event) => deriveEvents(event, this.store.selfUserId));
		return [...events, ...derived, { name: 'raw', gatewayType: packet.t, data: source, source }];
	}
}
