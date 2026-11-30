/** Discord shows "is typing…" for about 10 s per call: renewing a bit sooner keeps it on without a gap. */
export const TYPING_INTERVAL_MS = 8_000;
export const DEFAULT_TYPING_MAX_MS = 120_000;
export const TYPING_MAX_LIMIT_MS = 900_000;

/** Sends one typing indicator. */
export type TypingSender = () => Promise<unknown>;

interface Loop {
	readonly interval: ReturnType<typeof setInterval>;
	deadline: ReturnType<typeof setTimeout>;
	deadlineAt: number;
	/** Executions waiting to answer in this channel; the loop ends when the last one answers. */
	holders: number;
	inFlight: Promise<void>;
	stopped: boolean;
}

/**
 * "Keep typing" loops, one per bot and channel. Discord cannot hide the indicator on demand: a loop
 * stops renewing it, and a message the bot sends in the channel clears it at once.
 *
 * Each start adds a holder (one per execution that will answer), each release removes one, so two
 * messages handled at once in a channel keep the bot typing until both are answered.
 */
export class TypingLoops {
	private readonly loops = new Map<string, Loop>();

	constructor(
		private readonly intervalMs: number = TYPING_INTERVAL_MS,
		private readonly onError: (error: unknown) => void = () => undefined,
		private readonly now: () => number = Date.now,
	) {}

	get size(): number {
		return this.loops.size;
	}

	isActive(key: string): boolean {
		return this.loops.has(key);
	}

	holders(key: string): number {
		return this.loops.get(key)?.holders ?? 0;
	}

	/** Sends the indicator now (its error reaches the caller) and keeps it on until released or maxMs. */
	async start(key: string, send: TypingSender, maxMs: number): Promise<void> {
		await send();
		const existing = this.loops.get(key);
		if (existing !== undefined && !existing.stopped) {
			existing.holders += 1;
			const deadlineAt = this.now() + maxMs;
			if (deadlineAt > existing.deadlineAt) {
				clearTimeout(existing.deadline);
				existing.deadline = this.deadlineTimer(key, existing, maxMs);
				existing.deadlineAt = deadlineAt;
			}
			return;
		}
		const loop: Loop = {
			interval: setInterval(() => {
				this.tick(key, loop, send);
			}, this.intervalMs),
			deadline: setTimeout(() => undefined, 0),
			deadlineAt: this.now() + maxMs,
			holders: 1,
			inFlight: Promise.resolve(),
			stopped: false,
		};
		clearTimeout(loop.deadline);
		loop.deadline = this.deadlineTimer(key, loop, maxMs);
		loop.interval.unref?.();
		this.loops.set(key, loop);
	}

	/**
	 * One execution answered (or gave up): the loop ends with the last holder. Waits for a renewal in
	 * flight, so none lands after the caller's message. Returns whether a loop was running.
	 */
	async release(key: string): Promise<boolean> {
		const loop = this.loops.get(key);
		if (loop === undefined) {
			return false;
		}
		loop.holders -= 1;
		if (loop.holders <= 0) {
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

	private deadlineTimer(key: string, loop: Loop, maxMs: number): ReturnType<typeof setTimeout> {
		const timer = setTimeout(() => {
			if (this.loops.get(key) === loop) {
				void this.stop(key);
			}
		}, maxMs);
		timer.unref?.();
		return timer;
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
