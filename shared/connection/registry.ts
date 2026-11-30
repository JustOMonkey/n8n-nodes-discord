import { LoggerProxy } from 'n8n-workflow';
import {
	DiscordConnection,
	type ConnectionDeps,
	type ConnectionSummary,
	type ConnectionLogger,
	type Subscriber,
} from './DiscordConnection';
import type { InteractionStateStore } from '../interactions/store';
import { SendAndWaitState } from '../sendAndWait/state';
import { TypingLoops } from '../typing/loops';
import type { RestLike } from './client';
import { DiscordConnectionError } from './errors';
import { connectionKey, optionsFingerprint, type ConnectionOptions } from './options';

const REGISTRY_KEY = Symbol.for('n8n-nodes-discord.registry');

interface StaleRegistry {
	closeAll(): Promise<void>;
}

function isStaleRegistry(value: unknown): value is StaleRegistry {
	return (
		typeof value === 'object' &&
		value !== null &&
		'closeAll' in value &&
		typeof value.closeAll === 'function'
	);
}

/** One DiscordConnection per bot token for the whole n8n process. */
export class DiscordConnectionRegistry {
	private readonly connections = new Map<string, DiscordConnection>();

	private readonly warnedConnections = new WeakSet<DiscordConnection>();

	private readonly logger: ConnectionLogger;

	readonly waits: SendAndWaitState;

	/** "Keep typing" loops of the Send Typing operation, keyed by bot token and channel. */
	readonly typing: TypingLoops;

	constructor(private readonly deps: ConnectionDeps = {}) {
		this.logger = deps.logger ?? LoggerProxy;
		this.waits = deps.waits ?? new SendAndWaitState();
		this.typing = new TypingLoops(undefined, (error) => {
			this.logger.warn(
				`Stopped keeping the Discord bot typing: ${error instanceof Error ? error.message : String(error)}`,
			);
		});
	}

	/**
	 * Process-wide registry. Stored on globalThis so every Discord node shares it even when the
	 * package module is loaded more than once; a registry left by an older copy (hot reload) is
	 * closed so the bot never keeps two gateway sessions.
	 */
	static global(): DiscordConnectionRegistry {
		const existing: unknown = Reflect.get(globalThis, REGISTRY_KEY);
		if (existing instanceof DiscordConnectionRegistry) {
			return existing;
		}
		if (isStaleRegistry(existing)) {
			void existing.closeAll();
		}
		const registry = new DiscordConnectionRegistry();
		Reflect.set(globalThis, REGISTRY_KEY, registry);
		return registry;
	}

	get connectionCount(): number {
		return this.connections.size;
	}

	async subscribe(options: ConnectionOptions, subscriber: Subscriber): Promise<() => void> {
		return await this.obtain(options).subscribe(subscriber);
	}

	async acquireLease(options: ConnectionOptions): Promise<() => void> {
		return await this.obtain(options).acquireLease();
	}

	async withRest<T>(options: ConnectionOptions, fn: (rest: RestLike) => Promise<T>): Promise<T> {
		return await this.obtain(options).withRest(fn);
	}

	/** Connects the gateway if needed for `fn` (presence, member requests), then releases it. */
	async withGateway<T>(
		options: ConnectionOptions,
		fn: (connection: DiscordConnection) => Promise<T> | T,
	): Promise<T> {
		const connection = this.obtain(options);
		const release = await connection.acquireLease();
		try {
			return await fn(connection);
		} finally {
			release();
		}
	}

	/** Keeps the gateway of this token online for a pending Send and Wait (see SendAndWaitState). */
	async holdGateway(options: ConnectionOptions, key: string, until?: Date): Promise<void> {
		const release = await this.obtain(options).acquireLease();
		this.waits.hold(key, release, until);
	}

	/** State of the connection of this token, without opening one. */
	statusOf(options: ConnectionOptions): ConnectionSummary {
		const connection = this.connections.get(connectionKey(options.token));
		return connection?.isUsable()
			? connection.describe()
			: { state: 'none', subscribers: 0, leases: 0 };
	}

	/** Interactions received on the connection of this token, without opening one. */
	interactionStore(options: ConnectionOptions): InteractionStateStore | undefined {
		const connection = this.connections.get(connectionKey(options.token));
		return connection?.isUsable() ? connection.interactions : undefined;
	}

	async closeAll(): Promise<void> {
		await this.typing.stopAll();
		const all = [...this.connections.values()];
		this.connections.clear();
		await Promise.all(all.map(async (connection) => await connection.close()));
	}

	private obtain(options: ConnectionOptions): DiscordConnection {
		if (options.token === '') {
			throw new DiscordConnectionError(
				'The Discord credential has no bot token',
				'token-missing',
				'Paste the bot token from the Discord Developer Portal (Bot → Reset Token) into the credential.',
			);
		}
		const key = connectionKey(options.token);
		const existing = this.connections.get(key);
		if (existing?.isUsable()) {
			if (optionsFingerprint(existing.options) === optionsFingerprint(options)) {
				return existing;
			}
			if (
				options.credentialId === undefined ||
				options.credentialId !== existing.options.credentialId
			) {
				this.warnOnMismatch(existing);
				return existing;
			}
			// The credential was edited: reconnect with the new settings (one IDENTIFY); triggers still
			// on the old session are told to reactivate and land on the new one.
			this.connections.delete(key);
			this.logger.info(
				'The Discord credential settings changed; reconnecting with the new settings',
			);
			existing.retire(
				new DiscordConnectionError(
					'The Discord credential settings changed',
					'settings-changed',
					'n8n reactivates the workflow automatically with the new settings.',
				),
			);
		}
		const connection = new DiscordConnection(
			options,
			(closed) => {
				if (this.connections.get(key) === closed) {
					this.connections.delete(key);
				}
			},
			{ ...this.deps, waits: this.waits },
		);
		this.connections.set(key, connection);
		return connection;
	}

	/** Warns once per connection: a replaced connection may disagree with another credential again. */
	private warnOnMismatch(connection: DiscordConnection): void {
		if (this.warnedConnections.has(connection)) {
			return;
		}
		this.warnedConnections.add(connection);
		this.logger.warn(
			'Two Discord credentials use the same bot token with different settings; the connection keeps the settings of the one activated first',
		);
	}
}
