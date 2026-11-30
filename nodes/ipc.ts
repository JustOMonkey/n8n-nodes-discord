import { randomUUID } from 'node:crypto';
import NodeIpc from 'node-ipc';

/** Id the bot server listens on; with APPSPACE it makes the socket path. */
export const SERVER_ID = 'bot';

/**
 * Distinct from node-ipc's default `app.` used by n8n-nodes-discord-trigger, so both packages can
 * be installed side by side without fighting over the same socket.
 */
export const APPSPACE = 'justonemonkey-discord.';

export const REQUEST_TIMEOUT_MS = 30_000;

export type Ipc = InstanceType<typeof NodeIpc.IPC>;

const IPC_KEY = Symbol.for('justonemonkey.n8n-nodes-discord.ipc');

/**
 * This package's own node-ipc instance. npm dedupes node-ipc between community packages, so the
 * module's default instance can be shared with another package: never use it.
 */
export function getIpc(): Ipc {
	const existing: unknown = Reflect.get(globalThis, IPC_KEY);
	if (existing instanceof NodeIpc.IPC) {
		return existing;
	}
	const ipc = new NodeIpc.IPC();
	ipc.config.appspace = APPSPACE;
	ipc.config.id = SERVER_ID;
	ipc.config.retry = 1500;
	ipc.config.silent = true;
	Reflect.set(globalThis, IPC_KEY, ipc);
	return ipc;
}

export type BotClient = Ipc['of'][string];

export const CONNECT_TIMEOUT_MS = 15_000;

/**
 * Removes a listener after the current emit. node-ipc's event-pubsub walks the live listener array,
 * so a listener removing itself synchronously makes the next listener miss the event.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- node-ipc listeners take any payload
export function offLater(client: BotClient, event: string, handler: (...args: any[]) => void): void {
	queueMicrotask(() => {
		client.off(event, handler);
	});
}

function isOpen(client: BotClient): boolean {
	const socket = (client as unknown as { socket?: { connecting?: boolean; writable?: boolean } })
		.socket;
	return socket !== undefined && socket.connecting !== true && socket.writable === true;
}

/**
 * The connection to the bot server, once it is open: node-ipc hands the client over before the
 * socket connects, and anything written meanwhile is lost if the server is not listening yet.
 */
export async function connectToBot(): Promise<BotClient> {
	const ipc = getIpc();
	const client = await new Promise<BotClient>((resolve) => {
		ipc.connectTo(SERVER_ID, () => {
			resolve(ipc.of[SERVER_ID]);
		});
	});
	if (isOpen(client)) {
		return client;
	}
	return await new Promise<BotClient>((resolve, reject) => {
		const onConnect = (): void => {
			clearTimeout(timer);
			offLater(client, 'connect', onConnect);
			resolve(client);
		};
		const timer = setTimeout(() => {
			client.off('connect', onConnect);
			reject(
				new BotRequestError(
					'Could not reach the Discord bot of this package',
					'The bot starts with n8n when a Discord Trigger node is loaded; restart n8n if it persists.',
				),
			);
		}, CONNECT_TIMEOUT_MS);
		client.on('connect', onConnect);
	});
}

/** Error answered by the bot process, with Discord's hint when there is one. */
export class BotRequestError extends Error {
	constructor(
		message: string,
		readonly description?: string,
	) {
		super(message);
		this.name = 'BotRequestError';
	}
}

export interface BotAnswer {
	requestId: string;
	ok: boolean;
	result?: unknown;
	error?: string;
	description?: string;
}

/** Event every request is answered on, matched by requestId. */
export const ANSWER_EVENT = 'answer';

/**
 * Sends one request to the bot process and waits for its single answer. Each request has its own
 * id, so concurrent executions never take each other's answer.
 */
export async function requestBot<T>(
	type: string,
	payload: Record<string, unknown>,
	timeoutMs: number = REQUEST_TIMEOUT_MS,
): Promise<T> {
	const bot = await connectToBot();
	const requestId = randomUUID();
	return await new Promise<T>((resolve, reject) => {
		const cleanup = (): void => {
			clearTimeout(timer);
			offLater(bot, ANSWER_EVENT, onAnswer);
		};
		const onAnswer = (answer: BotAnswer): void => {
			if (answer?.requestId !== requestId) {
				return;
			}
			cleanup();
			if (answer.ok) {
				resolve(answer.result as T);
			} else {
				reject(new BotRequestError(answer.error ?? 'The Discord bot failed', answer.description));
			}
		};
		const timer = setTimeout(() => {
			cleanup();
			reject(
				new BotRequestError(
					`The Discord bot did not answer within ${Math.round(timeoutMs / 1000)} s`,
					'Check that the bot is logged in (n8n logs) and that n8n runs in regular mode.',
				),
			);
		}, timeoutMs);
		bot.on(ANSWER_EVENT, onAnswer);
		bot.emit(type, { ...payload, requestId });
	});
}
