import { createHash } from 'crypto';

/** Discord shows "is typing…" for about 10 s per call: renewing a bit sooner keeps it on without a gap. */
export const TYPING_INTERVAL_MS = 8_000;
export const DEFAULT_TYPING_MAX_SECONDS = 120;
export const TYPING_MAX_LIMIT_SECONDS = 900;

type TypingSender = () => Promise<unknown>;

interface Loop {
    interval: ReturnType<typeof setInterval>;
    expiry: ReturnType<typeof setTimeout>;
    inFlight: Promise<void>;
    stopped: boolean;
}

/**
 * "Keep typing" loops, one per bot and channel. Discord cannot hide the indicator on demand: the loop
 * stops renewing it, and a message the bot sends in the channel clears it at once.
 * A loop ends on stop, or by itself after its maximum duration.
 */
class TypingLoops {
    private readonly loops = new Map<string, Loop>();

    /** Sends the indicator now (its error reaches the caller) and keeps it on until stopped or maxMs passes. */
    async start(key: string, send: TypingSender, maxMs: number): Promise<void> {
        await send();

        const existing = this.loops.get(key);
        if (existing && !existing.stopped) {
            // Starting again renews the maximum duration.
            clearTimeout(existing.expiry);
            existing.expiry = this.expire(key, existing, maxMs);
            return;
        }

        const loop = { inFlight: Promise.resolve(), stopped: false } as Loop;
        loop.interval = setInterval(() => this.tick(key, loop, send), TYPING_INTERVAL_MS);
        loop.expiry = this.expire(key, loop, maxMs);
        this.loops.set(key, loop);
    }

    /** Ends the loop and waits for a renewal in flight, so none lands after the caller's message. */
    async stop(key: string): Promise<boolean> {
        const loop = this.loops.get(key);
        if (!loop) return false;
        this.end(key, loop);
        await loop.inFlight;
        return true;
    }

    private expire(key: string, loop: Loop, maxMs: number): ReturnType<typeof setTimeout> {
        return setTimeout(() => this.end(key, loop), maxMs);
    }

    private tick(key: string, loop: Loop, send: TypingSender): void {
        if (loop.stopped) return;
        loop.inFlight = send().then(
            () => undefined,
            (error: unknown) => {
                // A deleted channel, a lost permission or a closed connection: stop renewing.
                console.log(`Typing stopped: ${error}`);
                this.end(key, loop);
            },
        );
    }

    private end(key: string, loop: Loop): void {
        loop.stopped = true;
        clearInterval(loop.interval);
        clearTimeout(loop.expiry);
        if (this.loops.get(key) === loop) this.loops.delete(key);
    }
}

export const typingLoops = new TypingLoops();

/** Typing loops are per bot and channel; the token is hashed so it never sits in a map key. */
export function typingKey(token: string, channelId: string): string {
    return `${createHash('sha256').update(token).digest('hex')}:${channelId}`;
}

/** Bounds the maximum duration asked by a node, in seconds, and returns it in milliseconds. */
export function typingMaxMs(seconds: unknown): number {
    const value = Number(seconds) || DEFAULT_TYPING_MAX_SECONDS;
    return Math.min(Math.max(value, 10), TYPING_MAX_LIMIT_SECONDS) * 1000;
}
