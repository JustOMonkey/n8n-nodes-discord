import { REST, type GatewayDispatchPayload, type PresenceData } from 'discord.js';
import type {
	GatewayClient,
	SessionStartLimit,
	StatusChange,
} from '../../shared/connection/client';

interface MemberRequest {
	shardId: number;
	guildId: string;
	nonce: string;
}

/** Drives a DiscordConnection without any network access. */
export class FakeGatewayClient implements GatewayClient {
	constructor(readonly rest: REST = new REST()) {}

	loginCalls = 0;

	destroyCalls = 0;

	readonly presences: PresenceData[] = [];

	readonly memberRequests: MemberRequest[] = [];

	sessionStartLimit: SessionStartLimit = { remaining: 1000, total: 1000, resetAfterMs: 0 };

	loginBehaviour: () => Promise<void> = async () => undefined;

	private packetListener: ((packet: GatewayDispatchPayload, shardId: number) => void) | undefined;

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

	requestGuildMembers(shardId: number, guildId: string, nonce: string): void {
		this.memberRequests.push({ shardId, guildId, nonce });
	}

	async fetchSessionStartLimit(): Promise<SessionStartLimit> {
		return this.sessionStartLimit;
	}

	onPacket(listener: (packet: GatewayDispatchPayload, shardId: number) => void): void {
		this.packetListener = listener;
	}

	onReady(listener: () => void): void {
		this.readyListener = listener;
	}

	onStatus(listener: (change: StatusChange) => void): void {
		this.statusListener = listener;
	}

	emitPacket(packet: GatewayDispatchPayload, shardId = 0): void {
		this.packetListener?.(packet, shardId);
	}

	emitReady(): void {
		this.readyListener?.();
	}

	emitStatus(change: StatusChange): void {
		this.statusListener?.(change);
	}
}
