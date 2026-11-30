import type { RestLike } from '../connection/client';

/** Discord shows "is typing…" for about 10 s per call: renewing a bit sooner keeps it on without a gap. */
export const TYPING_INTERVAL_MS = 8_000;
export const DEFAULT_TYPING_MAX_MS = 120_000;
export const TYPING_MAX_LIMIT_MS = 900_000;

/** Sends one typing indicator; it goes back through the connection on every call. */
export type TypingSender = () => Promise<unknown>;

interface Loop {
	readonly interval: ReturnType<typeof setInterval>;
	readonly deadline: ReturnType<typeof setTimeout>;
	inFlight: Promise<void>;
	stopped: boolean;
}

/**
 * Process-wide "keep typing" loops, one per bot and channel. Discord has no way to stop the
 * indicator: a loop stops renewing it, and a message the bot sends in the channel clears it at once.
 */
export class TypingLoops {
	private readonly loops = new Map<string, Loop>();

	constructor(
		private readonly intervalMs: number = TYPING_INTERVAL_MS,
		private readonly onError: (error: unknown) => void = () => undefined,
	) {}

	get size(): number {
		return this.loops.size;
	}

	isActive(key: string): boolean {
		return this.loops.has(key);
	}

	/**
	 * Sends the indicator now (its error reaches the caller) and renews it until stop() or maxMs.
	 * Starting again on the same key replaces the running loop.
	 */
	async start(key: string, send: TypingSender, maxMs: number): Promise<void> {
		await this.stop(key);
		await send();
		const loop: Loop = {
			interval: setInterval(() => {
				this.tick(key, loop, send);
			}, this.intervalMs),
			deadline: setTimeout(() => {
				void this.stop(key);
			}, maxMs),
			inFlight: Promise.resolve(),
			stopped: false,
		};
		loop.interval.unref?.();
		loop.deadline.unref?.();
		this.loops.set(key, loop);
	}

	/** Stops the loop and waits for a renewal in flight, so none lands after the caller's message. */
	async stop(key: string): Promise<boolean> {
		const loop = this.loops.get(key);
		if (loop === undefined) {
			return false;
		}
		this.end(key, loop);
		await loop.inFlight;
		return true;
	}

	async stopAll(): Promise<void> {
		await Promise.all([...this.loops.keys()].map(async (key) => await this.stop(key)));
	}

	private tick(key: string, loop: Loop, send: TypingSender): void {
		if (loop.stopped) {
			return;
		}
		loop.inFlight = send().then(
			() => undefined,
			(error: unknown) => {
				// A deleted channel, a lost permission or a closed connection: stop renewing.
				this.end(key, loop);
				this.onError(error);
			},
		);
	}

	private end(key: string, loop: Loop): void {
		loop.stopped = true;
		clearInterval(loop.interval);
		clearTimeout(loop.deadline);
		if (this.loops.get(key) === loop) {
			this.loops.delete(key);
		}
	}
}

const CHANNEL_MESSAGES = /^\/channels\/(\d+)\/messages$/;

/**
 * A REST client that stops the typing loop of a channel before the bot posts a message there
 * (send, reply, forward, voice message, Send and Wait), since that message ends the indicator.
 */
export function stopTypingOnSend(
	rest: RestLike,
	stop: (channelId: string) => Promise<unknown>,
): RestLike {
	return {
		get: rest.get.bind(rest),
		put: rest.put.bind(rest),
		patch: rest.patch.bind(rest),
		delete: rest.delete.bind(rest),
		post: async (route, options) => {
			const channelId = CHANNEL_MESSAGES.exec(route)?.[1];
			if (channelId !== undefined) {
				await stop(channelId);
			}
			return await rest.post(route, options);
		},
	};
}
