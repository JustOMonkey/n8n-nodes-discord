import type { InteractionKind } from './payload';

export type AckState =
	| 'pending'
	| 'deferred_update'
	| 'deferred_reply'
	| 'replied'
	| 'updated'
	| 'modal'
	| 'autocompleted'
	| 'failed';

export interface InteractionRecord {
	readonly id: string;
	readonly token: string;
	readonly applicationId: string;
	readonly kind: InteractionKind;
	ack: AckState;
	readonly createdAt: number;
}

/** Interaction tokens are valid for 15 minutes. */
export const INTERACTION_TTL_MS = 15 * 60_000;

/** Interactions received by one connection, so actions can answer them the right way. */
export class InteractionStateStore {
	private readonly records = new Map<string, InteractionRecord>();

	private readonly inFlight = new Map<string, Promise<void>>();

	constructor(
		private readonly now: () => number = Date.now,
		private readonly ttlMs = INTERACTION_TTL_MS,
	) {}

	add(record: Omit<InteractionRecord, 'ack' | 'createdAt'>): InteractionRecord {
		this.prune();
		const existing = this.records.get(record.id);
		if (existing !== undefined) {
			return existing;
		}
		const created: InteractionRecord = { ...record, ack: 'pending', createdAt: this.now() };
		this.records.set(record.id, created);
		return created;
	}

	get(id: string): InteractionRecord | undefined {
		const record = this.records.get(id);
		if (record === undefined) {
			return undefined;
		}
		if (this.now() - record.createdAt > this.ttlMs) {
			this.records.delete(id);
			return undefined;
		}
		return record;
	}

	/**
	 * Claims the first acknowledgement of a pending interaction. Reading and writing happen in
	 * the same synchronous call, so an automatic defer and a workflow answer never both send one.
	 */
	tryAcknowledge(id: string, next: Exclude<AckState, 'pending'>): boolean {
		const record = this.get(id);
		if (record === undefined || record.ack !== 'pending') {
			return false;
		}
		record.ack = next;
		return true;
	}

	/** Records what happened after the acknowledgement (reply sent, failure…). */
	mark(id: string, state: AckState): void {
		const record = this.get(id);
		if (record !== undefined) {
			record.ack = state;
		}
	}

	/** Remembers the acknowledgement being sent, so later answers wait until Discord has it. */
	track(id: string, sending: Promise<unknown>): void {
		const done: Promise<void> = sending
			.then(
				() => undefined,
				() => undefined,
			)
			.then(() => {
				if (this.inFlight.get(id) === done) {
					this.inFlight.delete(id);
				}
			});
		this.inFlight.set(id, done);
	}

	/** Resolves once the acknowledgement of this interaction, if any, was sent or refused. */
	async settled(id: string): Promise<void> {
		await this.inFlight.get(id);
	}

	get size(): number {
		this.prune();
		return this.records.size;
	}

	private prune(): void {
		const oldest = this.now() - this.ttlMs;
		for (const [id, record] of this.records) {
			if (record.createdAt < oldest) {
				this.records.delete(id);
			}
		}
	}
}
