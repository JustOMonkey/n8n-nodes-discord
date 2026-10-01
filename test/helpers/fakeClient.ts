import { REST, type GatewayDispatchPayload, type PresenceData } from 'discord.js';
import type {
	GatewayClient,
	SessionStartLimit,
	StatusChange,
} from '../../shared/connection/client';

/** Drives a DiscordConnection without any network access. */
export class FakeGatewayClient implements GatewayClient {
	readonly rest = new REST();

	loginCalls = 0;

	destroyCalls = 0;

	readonly presences: PresenceData[] = [];

	sessionStartLimit: SessionStartLimit = { remaining: 1000, total: 1000, resetAfterMs: 0 };

	loginBehaviour: () => Promise<void> = async () => undefined;

	private packetListener: ((packet: GatewayDispatchPayload) => void) | undefined;

	private readyListener: (() => void) | undefined;

	private statusListener: ((change: StatusChange) => void) | undefined;

	async login(): Promise<void> {
		this.loginCalls += 1;
		await this.loginBehaviour();
	}

	async destroy(): Promise<void> {
		this.destroyCalls += 1;
	}

	setPresence(presence: PresenceData): void {
		this.presences.push(presence);
	}

	async fetchSessionStartLimit(): Promise<SessionStartLimit> {
		return this.sessionStartLimit;
	}

	onPacket(listener: (packet: GatewayDispatchPayload) => void): void {
		this.packetListener = listener;
	}

	onReady(listener: () => void): void {
		this.readyListener = listener;
	}

	onStatus(listener: (change: StatusChange) => void): void {
		this.statusListener = listener;
	}

	emitPacket(packet: GatewayDispatchPayload): void {
		this.packetListener?.(packet);
	}

	emitReady(): void {
		this.readyListener?.();
	}

	emitStatus(change: StatusChange): void {
		this.statusListener?.(change);
	}
}
