import { describe, expect, it } from 'vitest';
import { InteractionStateStore } from '../../shared/interactions/store';
import { CODE } from '../helpers/interactions';

const record = { id: 'i1', token: CODE, applicationId: 'app', kind: 'button' as const };

describe('InteractionStateStore', () => {
	it('lets only the first acknowledgement through (Review Focus 3)', () => {
		const store = new InteractionStateStore();
		store.add(record);
		expect(store.tryAcknowledge('i1', 'replied')).toBe(true);
		expect(store.tryAcknowledge('i1', 'deferred_update')).toBe(false);
		expect(store.get('i1')?.ack).toBe('replied');
		expect(store.tryAcknowledge('unknown', 'replied')).toBe(false);
	});

	it('forgets interactions after 15 minutes', () => {
		let now = 1_000;
		const store = new InteractionStateStore(() => now);
		store.add(record);
		now += 15 * 60_000;
		expect(store.get('i1')).toBeDefined();
		now += 1;
		expect(store.get('i1')).toBeUndefined();
		expect(store.size).toBe(0);
	});

	it('keeps the first record of an interaction and records later states', () => {
		const store = new InteractionStateStore();
		store.add(record);
		store.tryAcknowledge('i1', 'deferred_reply');
		expect(store.add(record).ack).toBe('deferred_reply');
		store.mark('i1', 'replied');
		expect(store.get('i1')?.ack).toBe('replied');
	});

	it('tells when the acknowledgement being sent has landed, even after a failure (final review)', async () => {
		const store = new InteractionStateStore();
		store.add(record);
		let finish: () => void = () => undefined;
		store.track(
			'i1',
			new Promise<void>((_resolve, reject) => {
				finish = () => reject(new Error('Unknown interaction'));
			}),
		);
		let settled = false;
		const waiting = store.settled('i1').then(() => {
			settled = true;
		});
		await Promise.resolve();
		expect(settled).toBe(false);
		finish();
		await waiting;
		expect(settled).toBe(true);
		await expect(store.settled('unknown')).resolves.toBeUndefined();
	});
});
