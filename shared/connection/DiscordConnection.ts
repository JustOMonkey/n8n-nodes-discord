import {
	GatewayDispatchEvents,
	type GatewayDispatchPayload,
	type PresenceData,
	type REST,
} from 'discord.js';
import { LoggerProxy } from 'n8n-workflow';
import { buildContext, type FilterContext } from '../events/context';
import { hydrationNonce } from '../events/handlers/members';
import { objects, toJson, type JsonObject } from '../events/json';
import { EventPipeline } from '../events/pipeline';
import { EntityStore } from '../events/store';
import type { NormalizedEvent } from '../events/types';
import { isInteractionEvent } from '../interactions/payload';
import {
	InteractionRouter,
	type ClaimCandidate,
	type InteractionClaim,
} from '../interactions/router';
import { InteractionStateStore } from '../interactions/store';
import { handleWaitInteraction } from '../sendAndWait/clicks';
import type { SendAndWaitState } from '../sendAndWait/state';
import {
	createDiscordJsClient,
	type GatewayClient,
	type GatewayClientFactory,
	type RestLike,
	type StatusChange,
} from './client';
import {
	DiscordConnectionError,
	describeError,
	fatalCloseError,
	loginError,
	settle,
} from './errors';
import type { ConnectionOptions } from './options';

const STATUS_EVENTS: Readonly<Partial<Record<StatusChange['status'], string>>> = {
	reconnecting: 'botReconnecting',
	disconnected: 'botDisconnected',
	invalidated: 'botInvalidSession',
	error: 'botError',
};

export type ConnectionState =
	| 'idle'
	| 'connecting'
	| 'ready'
	| 'reconnecting'
	| 'failed'
	| 'destroyed';

export interface ConnectionSummary {
	state: ConnectionState | 'none';
	subscribers: number;
	leases: number;
}

export interface Subscriber {
	/** Catalog event names this subscriber wants. */
	readonly events: ReadonlySet<string>;
	onEvent(event: NormalizedEvent, context: FilterContext): void;
	onFatalError(error: DiscordConnectionError): void;
	/** Set by triggers listening to interaction events: interactions go to one owner only. */
	readonly interactions?: InteractionClaim;
}

export interface ConnectionTimings {
	readyTimeoutMs: number;
	/** Delay before closing once the last trigger left; saving a workflow reactivates it meanwhile. */
	graceMs: number;
	/** Delay before closing a connection only used by leases or REST calls. */
	idleMs: number;
}

export const DEFAULT_TIMINGS: ConnectionTimings = {
	readyTimeoutMs: 30_000,
	graceMs: 30_000,
	idleMs: 60_000,
};

export type ConnectionLogger = Pick<typeof LoggerProxy, 'debug' | 'info' | 'warn' | 'error'>;

export interface ConnectionDeps {
	createClient?: GatewayClientFactory;
	timings?: Partial<ConnectionTimings>;
	logger?: ConnectionLogger;
	waits?: SendAndWaitState;
}

const IDENTIFY_WARNING_THRESHOLD = 100;

/** One gateway session for one bot token, shared by every trigger and action using that token. */
export class DiscordConnection {
	private state: ConnectionState = 'idle';

	private readonly client: GatewayClient;

	private readonly store: EntityStore;

	private readonly pipeline: EventPipeline;

	private readonly router: InteractionRouter;

	private readonly timings: ConnectionTimings;

	private readonly logger: ConnectionLogger;

	/** Inactive until their subscribe() resolved, so no event reaches a trigger still activating. */
	private readonly subscribers = new Map<number, { subscriber: Subscriber; active: boolean }>();

	private nextSubscriberId = 1;

	private leaseCount = 0;

	private restUsers = 0;

	private readyPromise: Promise<void> | null = null;

	private settleReady: ((error?: DiscordConnectionError) => void) | null = null;

	private closeTimer: ReturnType<typeof setTimeout> | null = null;

	private fatalError: DiscordConnectionError | null = null;

	private presence: PresenceData;

	private presenceChanged = false;

	constructor(
		readonly options: ConnectionOptions,
		private readonly onClosed: (connection: DiscordConnection) => void,
		deps: ConnectionDeps = {},
	) {
		this.timings = { ...DEFAULT_TIMINGS, ...deps.timings };
		this.logger = deps.logger ?? LoggerProxy;
		this.client = (deps.createClient ?? createDiscordJsClient)(options);
		this.store = new EntityStore({
			messagesPerChannel: options.messageCacheSize,
			messageLifetimeMs: options.messageCacheLifetimeSeconds * 1000,
		});
		this.pipeline = new EventPipeline(this.store);
		const interactions = new InteractionStateStore();
		const waits = deps.waits;
		this.router = new InteractionRouter(
			this.client.rest,
			interactions,
			this.logger,
			waits === undefined
				? undefined
				: async (interaction, customId) =>
						await handleWaitInteraction(interaction, customId, {
							rest: this.client.rest,
							store: interactions,
							waits,
							logger: this.logger,
						}),
		);
		this.presence = options.presence;
		this.client.onPacket((packet, shardId) => this.handlePacket(packet, shardId));
		this.client.onReady(() => this.handleReady());
		this.client.onStatus((change) => this.handleStatus(change));
	}

	get rest(): REST {
		return this.client.rest;
	}

	/** Interactions received by this connection (ACK state, tokens) for the Interaction actions. */
	get interactions(): InteractionStateStore {
		return this.router.store;
	}

	getState(): ConnectionState {
		return this.state;
	}

	isUsable(): boolean {
		return this.state !== 'failed' && this.state !== 'destroyed';
	}

	async subscribe(subscriber: Subscriber): Promise<() => void> {
		const id = this.nextSubscriberId;
		this.nextSubscriberId += 1;
		const entry = { subscriber, active: false };
		this.subscribers.set(id, entry);
		this.cancelClose();
		const outcome = await settle(this.ensureReady());
		if (!outcome.ok) {
			this.subscribers.delete(id);
			this.scheduleClose(this.timings.graceMs);
			throw outcome.error;
		}
		entry.active = true;
		this.announceReady(entry);
		return () => {
			if (!entry.active) {
				return;
			}
			entry.active = false;
			this.subscribers.delete(id);
			this.scheduleClose(this.timings.graceMs);
		};
	}

	/** Keeps the gateway connected (presence, voice, pending Send & Wait) until released. */
	async acquireLease(): Promise<() => void> {
		this.leaseCount += 1;
		this.cancelClose();
		const outcome = await settle(this.ensureReady());
		if (!outcome.ok) {
			this.leaseCount -= 1;
			this.scheduleClose(this.timings.idleMs);
			throw outcome.error;
		}
		let active = true;
		return () => {
			if (!active) {
				return;
			}
			active = false;
			this.leaseCount -= 1;
			this.scheduleClose(this.timings.idleMs);
		};
	}

	/** Keeps a REST-only connection around for a while after it was last used. */
	touch(): void {
		if (this.state === 'idle') {
			this.scheduleClose(this.timings.idleMs, true);
		}
	}

	/** Runs REST calls with this token's shared client; the connection stays open meanwhile. */
	async withRest<T>(fn: (rest: RestLike) => Promise<T>): Promise<T> {
		if (!this.isUsable()) {
			throw new DiscordConnectionError(
				'The Discord connection was closed',
				'destroyed',
				'Retry the operation.',
			);
		}
		this.restUsers += 1;
		this.cancelClose();
		try {
			return await fn(this.client.rest);
		} finally {
			this.restUsers -= 1;
			this.scheduleClose(this.timings.idleMs, this.state === 'idle');
		}
	}

	describe(): ConnectionSummary {
		return { state: this.state, subscribers: this.subscribers.size, leases: this.leaseCount };
	}

	setPresence(presence: PresenceData): void {
		this.presence = presence;
		this.presenceChanged = true;
		if (this.state === 'ready' || this.state === 'reconnecting') {
			this.client.setPresence(presence);
		}
	}

	async close(): Promise<void> {
		if (this.state === 'destroyed') {
			return;
		}
		this.state = 'destroyed';
		this.cancelClose();
		this.router.dispose();
		this.settleReady?.(
			new DiscordConnectionError(
				'The Discord connection was closed',
				'destroyed',
				'Reactivate the workflow.',
			),
		);
		this.onClosed(this);
		this.logger.info('Discord gateway connection closed');
		await this.client.destroy().catch((error: unknown) => {
			this.logger.warn('Failed to close the Discord client cleanly', {
				error: describeError(error),
			});
		});
	}

	private ensureReady(): Promise<void> {
		if (this.fatalError) {
			return Promise.reject(this.fatalError);
		}
		if (this.state === 'destroyed') {
			return Promise.reject(
				new DiscordConnectionError(
					'The Discord connection was closed',
					'destroyed',
					'Retry the operation.',
				),
			);
		}
		if (this.state === 'ready' || this.state === 'reconnecting') {
			return Promise.resolve();
		}
		this.readyPromise ??= this.connect();
		return this.readyPromise;
	}

	private connect(): Promise<void> {
		this.state = 'connecting';
		return new Promise<void>((resolve, reject) => {
			const timer = setTimeout(() => {
				this.settleReady?.(
					new DiscordConnectionError(
						'Timed out waiting for the Discord gateway to become ready',
						'ready-timeout',
						'Check that n8n can reach gateway.discord.gg and look at https://discordstatus.com.',
					),
				);
			}, this.timings.readyTimeoutMs);
			this.settleReady = (error) => {
				clearTimeout(timer);
				this.settleReady = null;
				this.readyPromise = null;
				if (error === undefined) {
					resolve();
					return;
				}
				if (this.state !== 'destroyed') {
					this.fail(error);
				}
				reject(error);
			};
			this.client.login(this.options.token).catch((error: unknown) => {
				this.settleReady?.(loginError(error));
			});
		});
	}

	private handleReady(): void {
		if (!this.isUsable()) {
			return;
		}
		this.state = 'ready';
		this.settleReady?.();
		if (this.presenceChanged) {
			this.client.setPresence(this.presence);
		}
		this.logger.info('Discord gateway connection ready', { subscribers: this.subscribers.size });
		this.checkIdentifyBudget();
	}

	private handleStatus(change: StatusChange): void {
		if (!this.isUsable()) {
			return;
		}
		const fatal =
			change.status === 'disconnected' && change.code !== undefined
				? fatalCloseError(change.code)
				: undefined;
		if (fatal) {
			this.handleFatal(fatal);
			return;
		}
		if (change.status === 'invalidated') {
			this.dispatchStatus(change);
			this.handleFatal(
				new DiscordConnectionError(
					'Discord invalidated the gateway session',
					'invalidated',
					'n8n reactivates the workflow automatically; if this repeats, check the bot token.',
				),
			);
			return;
		}
		if (change.status === 'reconnecting' && this.state === 'ready') {
			this.state = 'reconnecting';
		}
		if (
			(change.status === 'resumed' || change.status === 'ready') &&
			this.state === 'reconnecting'
		) {
			this.state = 'ready';
		}
		if (change.status === 'ready' && this.presenceChanged && this.state === 'ready') {
			this.client.setPresence(this.presence);
		}
		this.logger.debug(`Discord gateway status: ${change.status}`, {
			code: change.code,
			message: change.message,
			shardId: change.shardId,
		});
		this.dispatchStatus(change);
	}

	/** Ends this connection on purpose (e.g. new credential settings); triggers are told to reactivate. */
	retire(error: DiscordConnectionError): void {
		if (this.isUsable()) {
			this.handleFatal(error);
		}
	}

	private handleFatal(error: DiscordConnectionError): void {
		if (this.settleReady) {
			// Still activating: the subscribe() calls in flight fail with this error.
			this.settleReady(error);
			return;
		}
		this.fail(error);
		for (const { subscriber, active } of this.subscribers.values()) {
			if (!active) {
				continue;
			}
			try {
				subscriber.onFatalError(error);
			} catch (callbackError) {
				this.logger.error('A Discord trigger failed to handle a fatal connection error', {
					error: describeError(callbackError),
				});
			}
		}
	}

	private fail(error: DiscordConnectionError): void {
		this.fatalError = error;
		this.state = 'failed';
		this.cancelClose();
		this.logger.error(`Discord connection failed: ${error.message}`, { code: error.code });
		this.onClosed(this);
		void this.client.destroy().catch((destroyError: unknown) => {
			this.logger.warn('Failed to close the Discord client cleanly', {
				error: describeError(destroyError),
			});
		});
	}

	private checkIdentifyBudget(): void {
		void this.client.fetchSessionStartLimit().then(
			(limit) => {
				if (limit.remaining < IDENTIFY_WARNING_THRESHOLD) {
					this.logger.warn(
						`Only ${limit.remaining}/${limit.total} Discord gateway logins (IDENTIFY) left before the daily limit resets`,
						{ resetAfterMs: limit.resetAfterMs },
					);
				}
			},
			(error: unknown) => {
				this.logger.debug('Could not read the Discord session start limit', {
					error: describeError(error),
				});
			},
		);
	}

	private handlePacket(packet: GatewayDispatchPayload, shardId: number): void {
		let events: NormalizedEvent[];
		try {
			events = this.pipeline.ingest(packet);
		} catch (error) {
			this.logger.error('Failed to process a Discord gateway packet', {
				type: packet.t,
				error: describeError(error),
			});
			return;
		}
		for (const event of events) {
			this.dispatch(event);
		}
		this.hydrateMembers(packet, shardId);
	}

	/**
	 * Without the Presence intent, GUILD_CREATE only lists the bot and voice users, so the first
	 * update of any other member would have no previous state. Ask for the full member list;
	 * the answers only feed the store (see hydrationNonce).
	 */
	private hydrateMembers(packet: GatewayDispatchPayload, shardId: number): void {
		if (
			packet.t !== GatewayDispatchEvents.GuildCreate ||
			!this.options.privilegedIntents.guildMembers
		) {
			return;
		}
		const guild = toJson(packet.d);
		const memberCount = guild.member_count;
		if (
			guild.unavailable === true ||
			typeof memberCount !== 'number' ||
			objects(guild.members).length >= memberCount
		) {
			return;
		}
		try {
			this.client.requestGuildMembers(shardId, packet.d.id, hydrationNonce(packet.d.id));
		} catch (error) {
			this.logger.warn('Could not request the members of a Discord server', {
				guildId: packet.d.id,
				error: describeError(error),
			});
		}
	}

	/**
	 * Only the statuses without a gateway packet become events: Ready and Resumed are the READY
	 * and RESUMED packets, and warnings stay in the logs.
	 */
	private dispatchStatus(change: StatusChange): void {
		const name = STATUS_EVENTS[change.status];
		if (name === undefined) {
			return;
		}
		const data: JsonObject = { status: change.status };
		if (change.code !== undefined) data.code = change.code;
		if (change.message !== undefined) data.message = change.message;
		if (change.shardId !== undefined) data.shard_id = change.shardId;
		this.dispatch({ name, gatewayType: '', data, source: data });
	}

	/**
	 * A trigger on Bot → Ready fires once when it becomes active: the READY packet of the first
	 * login arrives before it is, and a connection already up sends no READY at all.
	 */
	private announceReady(entry: { subscriber: Subscriber; active: boolean }): void {
		if (!entry.subscriber.events.has('botReady')) {
			return;
		}
		// After subscribe() returned, so the trigger is fully started when it emits.
		const timer = setTimeout(() => {
			if (!entry.active) {
				return;
			}
			const data: JsonObject = { status: 'ready' };
			this.deliver(entry.subscriber, { name: 'botReady', gatewayType: '', data, source: data });
		}, 0);
		timer.unref();
	}

	private deliver(subscriber: Subscriber, event: NormalizedEvent): void {
		try {
			subscriber.onEvent(event, buildContext(event, this.store));
		} catch (error) {
			this.logger.error('A Discord trigger failed to handle an event', {
				event: event.name,
				error: describeError(error),
			});
		}
	}

	private dispatch(event: NormalizedEvent): void {
		const interested = [...this.subscribers.entries()].filter(
			([, { subscriber, active }]) => active && subscriber.events.has(event.name),
		);
		const isInteraction = isInteractionEvent(event.name);
		// Interactions are routed even without trigger: Send and Wait clicks have none.
		if (interested.length === 0 && !isInteraction) {
			return;
		}
		let context: FilterContext;
		try {
			context = buildContext(event, this.store);
		} catch (error) {
			this.logger.error('Failed to read a Discord event', {
				event: event.name,
				error: describeError(error),
			});
			return;
		}
		if (isInteraction) {
			// One owner per interaction: two workflows must never acknowledge the same one.
			const candidates: ClaimCandidate[] = [];
			for (const [id, { subscriber }] of interested) {
				if (subscriber.interactions) {
					candidates.push({ id, claim: subscriber.interactions });
				}
			}
			void this.router.route(event, context, candidates).catch((error: unknown) => {
				this.logger.error('Failed to route a Discord interaction', {
					error: describeError(error),
				});
			});
			return;
		}
		for (const [, { subscriber }] of interested) {
			try {
				subscriber.onEvent(event, context);
			} catch (error) {
				this.logger.error('A Discord trigger failed to handle an event', {
					event: event.name,
					error: describeError(error),
				});
			}
		}
	}

	private scheduleClose(delayMs: number, restart = false): void {
		if (
			!this.isUsable() ||
			this.subscribers.size > 0 ||
			this.leaseCount > 0 ||
			this.restUsers > 0
		) {
			return;
		}
		if (this.closeTimer) {
			if (!restart) {
				return;
			}
			clearTimeout(this.closeTimer);
		}
		this.closeTimer = setTimeout(() => {
			this.closeTimer = null;
			void this.close();
		}, delayMs);
		this.closeTimer.unref();
	}

	private cancelClose(): void {
		if (this.closeTimer) {
			clearTimeout(this.closeTimer);
			this.closeTimer = null;
		}
	}
}
