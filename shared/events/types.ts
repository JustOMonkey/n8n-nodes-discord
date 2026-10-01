import type { JsonObject } from './json';

/** One event produced from a gateway packet (or by the connection itself), before filtering. */
export interface NormalizedEvent {
	/** Catalog event name, e.g. `messageCreate`, `memberRoleAdded`, `raw`. */
	name: string;
	/** Gateway dispatch type that produced it, e.g. `MESSAGE_CREATE`; empty for connection events. */
	gatewayType: string;
	/** Payload in Discord API format. */
	data: JsonObject;
	/** The unmodified packet payload (`d`). */
	source: JsonObject;
	/** Last known state before an update or delete; null when it was not cached. */
	old?: JsonObject | null;
	/** Top-level keys that changed in an update; null when the previous state was not cached. */
	changes?: string[] | null;
	/** True when an update arrived for an entity that was not cached. */
	partial?: boolean;
}
