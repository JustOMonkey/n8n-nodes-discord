/** Discord shows "is typing…" for about 10 s per call: renewing a bit sooner keeps it on without a gap. */
export const TYPING_INTERVAL_MS = 8_000;
export const DEFAULT_TYPING_MAX_MS = 120_000;
export const TYPING_MAX_LIMIT_MS = 900_000;

/** Sends one typing indicator. */
export type TypingSender = () => Promise<unknown>;

interface Loop {
	readonly interval: ReturnType<typeof setInterval>;
	/** One per execution waiting to answer in the channel, each with its own expiry. */
	readonly holders: Map<string, ReturnType<typeof setTimeout>>;
	inFlight: Promise<void>;
	stopped: boolean;
}

/**
 * "Keep typing" loops, one per bot and channel. Discord cannot hide the indicator on demand: a loop
 * stops renewing it, and a message the bot sends in the channel clears it at once.
 *
 * Every execution that starts typing holds the loop until it answers, stops typing or reaches its
 * own maximum duration; the loop ends with its last holder. An execution that fails without
 * answering therefore only keeps the bot typing until its own expiry.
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

	holders(key: string): number {
		return this.loops.get(key)?.holders.size ?? 0;
	}

	/**
	 * Sends the indicator now (its error reaches the caller) and keeps it on for this holder until
	 * it is released or maxMs passes. Starting again for the same holder renews its expiry.
	 */
	async start(key: string, holder: string, send: TypingSender, maxMs: number): Promise<void> {
		await send();
		let loop = this.loops.get(key);
		if (loop === undefined || loop.stopped) {
			const created: Loop = {
				interval: setInterval(() => {
					this.tick(key, created, send);
				}, this.intervalMs),
				holders: new Map(),
				inFlight: Promise.resolve(),
				stopped: false,
			};
			created.interval.unref?.();
			this.loops.set(key, created);
			loop = created;
		}
		const current = loop;
		clearTimeout(current.holders.get(holder));
		const expiry = setTimeout(() => {
			void this.release(key, holder);
		}, maxMs);
		expiry.unref?.();
		current.holders.set(holder, expiry);
	}

	/**
	 * This holder answered (or gave up): the loop ends when no holder is left. Waits for a renewal in
	 * flight, so none lands after the caller's message. Returns whether this holder was typing.
	 */
	async release(key: string, holder: string): Promise<boolean> {
		const loop = this.loops.get(key);
		const expiry = loop?.holders.get(holder);
		if (loop === undefined || expiry === undefined) {
			return false;
		}
		clearTimeout(expiry);
		loop.holders.delete(holder);
		if (loop.holders.size === 0) {
			this.end(key, loop);
		}
		await loop.inFlight;
		return true;
	}

	/** Ends the loop whatever its holders. */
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
		for (const expiry of loop.holders.values()) {
			clearTimeout(expiry);
		}
		loop.holders.clear();
		if (this.loops.get(key) === loop) {
			this.loops.delete(key);
		}
	}
}
