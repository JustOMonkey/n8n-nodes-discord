import { afterEach, describe, expect, it, vi } from 'vitest';
import { SendAndWaitState } from '../../shared/sendAndWait/state';

const poster = () =>
	vi.fn(async () => ({ status: 200, contentType: 'application/json', body: {} }));

afterEach(() => {
	vi.useRealTimers();
});

describe('SendAndWaitState', () => {
	it('keeps the exact waiting URL over a guessed one', () => {
		const state = new SendAndWaitState(poster());
		state.setWaitingBaseUrl('http://guess/webhook-waiting/', false);
		expect(state.waitingBaseUrl()).toBe('http://guess/webhook-waiting');
		state.setWaitingBaseUrl('https://exact/webhook-waiting', true);
		state.setWaitingBaseUrl('http://guess/webhook-waiting', false);
		expect(state.waitingBaseUrl()).toBe('https://exact/webhook-waiting');
	});

	it('remembers forms until their deadline', () => {
		let now = 0;
		const state = new SendAndWaitState(poster(), () => now);
		const form = {
			modal: { title: 'T' },
			allowedUserIds: [],
			allowedRoleIds: [],
			notAllowedMessage: 'No',
		};
		state.rememberForm('k', form, new Date(1000));
		expect(state.form('k')).toEqual(form);
		now = 1001;
		expect(state.form('k')).toBeUndefined();
	});

	it('releases a gateway hold once, at the deadline or on demand', () => {
		vi.useFakeTimers({ now: 0 });
		const state = new SendAndWaitState(poster());
		const release = vi.fn();
		state.hold('k', release, new Date(5000));
		vi.advanceTimersByTime(4999);
		expect(release).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(release).toHaveBeenCalledTimes(1);
		const second = vi.fn();
		state.hold('k2', second);
		state.release('k2');
		state.release('k2');
		expect(second).toHaveBeenCalledTimes(1);
		expect(state.holdCount).toBe(0);
	});
});
