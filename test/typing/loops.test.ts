import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TypingLoops } from '../../shared/typing/loops';

describe('TypingLoops', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it('sends at once, renews every interval and stops when its holder releases it', async () => {
		const loops = new TypingLoops(8_000);
		const send = vi.fn(async () => undefined);
		await loops.start('k', 'a', send, 60_000);
		expect(send).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(16_000);
		expect(send).toHaveBeenCalledTimes(3);
		expect(await loops.release('k', 'a')).toBe(true);
		await vi.advanceTimersByTimeAsync(30_000);
		expect(send).toHaveBeenCalledTimes(3);
		expect(await loops.release('k', 'a')).toBe(false);
		expect(loops.size).toBe(0);
	});

	it('keeps typing until every execution of the channel answered', async () => {
		const loops = new TypingLoops(8_000);
		const send = vi.fn(async () => undefined);
		await loops.start('k', 'a', send, 60_000);
		await loops.start('k', 'b', send, 60_000);
		expect(loops.holders('k')).toBe(2);
		await loops.release('k', 'a');
		expect(loops.isActive('k')).toBe(true);
		await vi.advanceTimersByTimeAsync(8_000);
		expect(send).toHaveBeenCalledTimes(3);
		await loops.release('k', 'b');
		expect(loops.isActive('k')).toBe(false);
	});

	it('ignores a release from an execution that did not start typing', async () => {
		const loops = new TypingLoops(8_000);
		await loops.start('k', 'a', vi.fn(async () => undefined), 60_000);
		expect(await loops.release('k', 'other')).toBe(false);
		expect(loops.isActive('k')).toBe(true);
	});

	it('ends at the expiry of an execution that never answers, whatever the other starts', async () => {
		const loops = new TypingLoops(8_000);
		const send = vi.fn(async () => undefined);
		await loops.start('k', 'failed', send, 30_000);
		for (let index = 0; index < 3; index++) {
			await vi.advanceTimersByTimeAsync(5_000);
			await loops.start('k', `ok-${index}`, send, 10_000);
			await loops.release('k', `ok-${index}`);
		}
		expect(loops.isActive('k')).toBe(true);
		await vi.advanceTimersByTimeAsync(15_001);
		expect(loops.isActive('k')).toBe(false);
	});

	it('renews the expiry of a holder that starts again', async () => {
		const loops = new TypingLoops(8_000);
		const send = vi.fn(async () => undefined);
		await loops.start('k', 'a', send, 20_000);
		await vi.advanceTimersByTimeAsync(10_000);
		await loops.start('k', 'a', send, 20_000);
		await vi.advanceTimersByTimeAsync(15_000);
		expect(loops.isActive('k')).toBe(true);
		await vi.advanceTimersByTimeAsync(10_000);
		expect(loops.isActive('k')).toBe(false);
	});

	it('lets the first error reach the caller without starting a loop', async () => {
		const loops = new TypingLoops(8_000);
		await expect(
			loops.start('k', 'a', async () => await Promise.reject(new Error('Missing Access')), 60_000),
		).rejects.toThrow('Missing Access');
		expect(loops.isActive('k')).toBe(false);
	});

	it('stops renewing and reports when a renewal fails', async () => {
		const onError = vi.fn();
		const loops = new TypingLoops(8_000, onError);
		let calls = 0;
		await loops.start(
			'k',
			'a',
			async () => {
				calls += 1;
				if (calls === 2) throw new Error('Unknown Channel');
			},
			60_000,
		);
		await vi.advanceTimersByTimeAsync(24_000);
		expect(calls).toBe(2);
		expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'Unknown Channel' }));
		expect(loops.isActive('k')).toBe(false);
	});

	it('waits for a renewal in flight before release resolves', async () => {
		const loops = new TypingLoops(8_000);
		let finish: () => void = () => undefined;
		let calls = 0;
		await loops.start(
			'k',
			'a',
			async () => {
				calls += 1;
				if (calls === 2) await new Promise<void>((resolve) => (finish = resolve));
			},
			60_000,
		);
		await vi.advanceTimersByTimeAsync(8_000);
		let released = false;
		const releasing = loops.release('k', 'a').then(() => (released = true));
		await vi.advanceTimersByTimeAsync(0);
		expect(released).toBe(false);
		finish();
		await releasing;
		expect(released).toBe(true);
	});

	it('stop ends a loop whatever its holders', async () => {
		const loops = new TypingLoops(8_000);
		const send = vi.fn(async () => undefined);
		await loops.start('k', 'a', send, 60_000);
		await loops.start('k', 'b', send, 60_000);
		expect(await loops.stop('k')).toBe(true);
		expect(loops.isActive('k')).toBe(false);
		await loops.start('other', 'a', send, 60_000);
		await loops.stopAll();
		expect(loops.size).toBe(0);
	});
});
