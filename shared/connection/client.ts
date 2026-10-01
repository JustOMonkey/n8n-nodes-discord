import {
	Client,
	Events,
	GatewayOpcodes,
	Options,
	Routes,
	type GatewayDispatchPayload,
	type PresenceData,
	type REST,
	type RESTGetAPIGatewayBotResult,
} from 'discord.js';
import { computeIntents } from './intents';
import type { ConnectionOptions } from './options';

/** The REST methods operations use; a fake can stand in for it in tests. */
export type RestLike = Pick<REST, 'get' | 'post' | 'put' | 'patch' | 'delete'>;

export type ConnectionStatus =
	| 'ready'
	| 'resumed'
	| 'reconnecting'
	| 'disconnected'
	| 'error'
	| 'warning'
	| 'invalidated';

export interface StatusChange {
	status: ConnectionStatus;
	code?: number;
	message?: string;
	shardId?: number;
}

export interface SessionStartLimit {
	remaining: number;
	total: number;
	resetAfterMs: number;
}

/** The part of discord.js a connection needs; lets tests drive a connection without network. */
export interface GatewayClient {
	readonly rest: REST;
	login(token: string): Promise<void>;
	destroy(): Promise<void>;
	setPresence(presence: PresenceData): void;
	/** Sends a Request Guild Members (op 8) for every member of the guild on that shard. */
	requestGuildMembers(shardId: number, guildId: string, nonce: string): void;
	fetchSessionStartLimit(): Promise<SessionStartLimit>;
	onPacket(listener: (packet: GatewayDispatchPayload, shardId: number) => void): void;
	onReady(listener: () => void): void;
	onStatus(listener: (change: StatusChange) => void): void;
}

export type GatewayClientFactory = (options: ConnectionOptions) => GatewayClient;

class DiscordJsGatewayClient implements GatewayClient {
	private readonly client: Client;

	constructor(options: ConnectionOptions) {
		this.client = new Client({
			intents: computeIntents(options.privilegedIntents),
			shards: 'auto',
			presence: options.presence,
			// Events are served from our raw EntityStore; discord.js only keeps what
			// gateway-only operations (voice, member requests) need.
			makeCache: Options.cacheWithLimits({
				...Options.DefaultMakeCacheSettings,
				MessageManager: 0,
				PresenceManager: 0,
				ReactionManager: 0,
				ReactionUserManager: 0,
			}),
		});
		this.client.rest.setToken(options.token);
	}

	get rest(): REST {
		return this.client.rest;
	}

	async login(token: string): Promise<void> {
		await this.client.login(token);
	}

	async destroy(): Promise<void> {
		await this.client.destroy();
	}

	setPresence(presence: PresenceData): void {
		this.client.user?.setPresence(presence);
	}

	requestGuildMembers(shardId: number, guildId: string, nonce: string): void {
		this.client.ws.shards.get(shardId)?.send({
			op: GatewayOpcodes.RequestGuildMembers,
			d: { guild_id: guildId, query: '', limit: 0, nonce },
		});
	}

	async fetchSessionStartLimit(): Promise<SessionStartLimit> {
		const result = (await this.client.rest.get(Routes.gatewayBot())) as RESTGetAPIGatewayBotResult;
		const limit = result.session_start_limit;
		return { remaining: limit.remaining, total: limit.total, resetAfterMs: limit.reset_after };
	}

	onPacket(listener: (packet: GatewayDispatchPayload, shardId: number) => void): void {
		this.client.on(Events.Raw, (packet: GatewayDispatchPayload, shardId: number) =>
			listener(packet, shardId),
		);
	}

	onReady(listener: () => void): void {
		this.client.on(Events.ClientReady, () => listener());
	}

	onStatus(listener: (change: StatusChange) => void): void {
		this.client.on(Events.ShardReady, (shardId) => listener({ status: 'ready', shardId }));
		this.client.on(Events.ShardResume, (shardId) => listener({ status: 'resumed', shardId }));
		this.client.on(Events.ShardReconnecting, (shardId) =>
			listener({ status: 'reconnecting', shardId }),
		);
		this.client.on(Events.ShardDisconnect, (closeEvent, shardId) =>
			listener({ status: 'disconnected', code: closeEvent.code, shardId }),
		);
		this.client.on(Events.ShardError, (error, shardId) =>
			listener({ status: 'error', message: error.message, shardId }),
		);
		// Without an 'error' listener an emitted error would crash the whole n8n process.
		this.client.on(Events.Error, (error) => listener({ status: 'error', message: error.message }));
		this.client.on(Events.Warn, (message) => listener({ status: 'warning', message }));
		this.client.on(Events.Invalidated, () => listener({ status: 'invalidated' }));
	}
}

export const createDiscordJsClient: GatewayClientFactory = (options) =>
	new DiscordJsGatewayClient(options);
