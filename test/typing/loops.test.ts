import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RestLike } from '../../shared/connection/client';
import { stopTypingOnSend, TypingLoops } from '../../shared/typing/loops';
import { FakeRest } from '../helpers/fakeRest';

describe('TypingLoops', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it('sends at once, renews every interval and stops on demand', async () => {
		const loops = new TypingLoops(8_000);
		const send = vi.fn(async () => undefined);
		await loops.start('k', send, 60_000);
		expect(send).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(16_000);
		expect(send).toHaveBeenCalledTimes(3);
		expect(await loops.stop('k')).toBe(true);
		await vi.advanceTimersByTimeAsync(30_000);
		expect(send).toHaveBeenCalledTimes(3);
		expect(await loops.stop('k')).toBe(false);
		expect(loops.size).toBe(0);
	});

	it('stops by itself after the maximum duration', async () => {
		const loops = new TypingLoops(8_000);
		const send = vi.fn(async () => undefined);
		await loops.start('k', send, 20_000);
		await vi.advanceTimersByTimeAsync(60_000);
		expect(send).toHaveBeenCalledTimes(3);
		expect(loops.isActive('k')).toBe(false);
	});

	it('lets the first error reach the caller without starting a loop', async () => {
		const loops = new TypingLoops(8_000);
		await expect(
			loops.start('k', async () => await Promise.reject(new Error('Missing Access')), 60_000),
		).rejects.toThrow('Missing Access');
		expect(loops.isActive('k')).toBe(false);
	});

	it('stops renewing and reports when a renewal fails', async () => {
		const onError = vi.fn();
		const loops = new TypingLoops(8_000, onError);
		let calls = 0;
		await loops.start(
			'k',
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

	it('waits for a renewal in flight before stop resolves', async () => {
		const loops = new TypingLoops(8_000);
		let finish: () => void = () => undefined;
		let calls = 0;
		await loops.start(
			'k',
			async () => {
				calls += 1;
				if (calls === 2) await new Promise<void>((resolve) => (finish = resolve));
			},
			60_000,
		);
		await vi.advanceTimersByTimeAsync(8_000);
		let stopped = false;
		const stopping = loops.stop('k').then(() => (stopped = true));
		await vi.advanceTimersByTimeAsync(0);
		expect(stopped).toBe(false);
		finish();
		await stopping;
		expect(stopped).toBe(true);
	});

	it('replaces the loop of a key started again', async () => {
		const loops = new TypingLoops(8_000);
		const first = vi.fn(async () => undefined);
		const second = vi.fn(async () => undefined);
		await loops.start('k', first, 60_000);
		await loops.start('k', second, 60_000);
		await vi.advanceTimersByTimeAsync(8_000);
		expect(first).toHaveBeenCalledTimes(1);
		expect(second).toHaveBeenCalledTimes(2);
		await loops.stopAll();
		expect(loops.size).toBe(0);
	});
});

describe('stopTypingOnSend', () => {
	it('stops the loop of a channel before posting a message there, and only then', async () => {
		const fake = new FakeRest();
		const order: string[] = [];
		const stop = vi.fn(async (channelId: string) => {
			order.push(`stop ${channelId}`);
		});
		const rest = stopTypingOnSend(fake as unknown as RestLike, stop);
		await rest.post('/channels/123/messages', { body: { content: 'hi' } });
		order.push(`post ${fake.calls.length}`);
		await rest.post('/channels/123/typing');
		await rest.post('/channels/123/messages/456/threads', { body: {} });
		await rest.patch('/channels/123/messages/456', { body: {} });
		expect(order).toEqual(['stop 123', 'post 1']);
		expect(stop).toHaveBeenCalledTimes(1);
		expect(fake.calls.map((call) => [call.method, call.route])).toEqual([
			['POST', '/channels/123/messages'],
			['POST', '/channels/123/typing'],
			['POST', '/channels/123/messages/456/threads'],
			['PATCH', '/channels/123/messages/456'],
		]);
	});
});
