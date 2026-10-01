import type { REST } from 'discord.js';
import { LoggerProxy } from 'n8n-workflow';
import {
	DiscordConnection,
	type ConnectionDeps,
	type ConnectionLogger,
	type Subscriber,
} from './DiscordConnection';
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

	constructor(private readonly deps: ConnectionDeps = {}) {
		this.logger = deps.logger ?? LoggerProxy;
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

	getRest(options: ConnectionOptions): REST {
		const connection = this.obtain(options);
		connection.touch();
		return connection.rest;
	}

	async closeAll(): Promise<void> {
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
			this.deps,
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
