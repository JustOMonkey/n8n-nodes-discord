import type { RawFile } from 'discord.js';
import type { BuiltMessage } from '../builders/message/types';
import type { Choice } from '../commands/definition';
import type { RestLike } from '../connection/client';
import type { ConnectionLogger } from '../connection/DiscordConnection';
import { describeError } from '../connection/errors';
import type { FilterContext } from '../events/context';
import { getString, isJsonObject, type JsonObject } from '../events/json';
import type { NormalizedEvent } from '../events/types';
import {
	interactionKind,
	interactionRouteKey,
	isCommandKind,
	isComponentKind,
	type InteractionKind,
} from './payload';
import {
	deferReplyResponse,
	deferUpdateResponse,
	autocompleteResponse,
	modalResponse,
	replyResponse,
	sendInteractionResponse,
} from './respond';
import type { RouteMatch } from './rules';
import type { AckState, InteractionRecord, InteractionStateStore } from './store';

export type DeferKind = 'deferUpdate' | 'deferReply' | 'deferReplyEphemeral';

export type AckPlan =
	| { type: 'deferUpdate' }
	| { type: 'deferReply'; ephemeral: boolean }
	| { type: 'reply'; message: BuiltMessage; ephemeral: boolean }
	| { type: 'modal'; modal: JsonObject }
	| { type: 'workflow'; afterMs: number; then: DeferKind }
	| { type: 'autocomplete'; choices: Choice[] }
	| { type: 'autocompleteWorkflow'; afterMs: number };

export interface InteractionDelivery {
	readonly event: NormalizedEvent;
	readonly context: FilterContext;
	readonly output: number;
	readonly params: Record<string, string>;
	readonly ack: AckState;
}

/** How a trigger listening to interaction events claims them and answers them. */
export interface InteractionClaim {
	/** "Listen for test event" wins over production workflows. */
	readonly testMode: boolean;
	/** Server, channel and DM filters. */
	inScope(context: FilterContext): boolean;
	/** `key` is the custom ID of a component or the path of a command (`config set`). */
	match(key: string, kind: InteractionKind): RouteMatch | undefined;
	/** User and role filters: claimed but refused interactions get the not-allowed reply. */
	allowed(context: FilterContext): boolean;
	readonly notAllowedReply?: string;
	/** Acknowledgement sent to Discord before the workflow runs. */
	ackFor(match: RouteMatch, interaction: JsonObject): AckPlan;
	deliver(delivery: InteractionDelivery): void;
}

export interface ClaimCandidate {
	/** Subscription order: the first registered trigger wins a tie. */
	readonly id: number;
	readonly claim: InteractionClaim;
}

export type ReservedHandler = (interaction: JsonObject, customId: string) => Promise<void>;

/** Custom IDs handled by Send and Wait, before any trigger rule. */
export const RESERVED_PREFIX = 'n8nw:';

interface Owner {
	readonly id: number;
	readonly claim: InteractionClaim;
	readonly match: RouteMatch;
}

function deferPlan(kind: DeferKind): AckPlan {
	return kind === 'deferUpdate'
		? { type: 'deferUpdate' }
		: { type: 'deferReply', ephemeral: kind === 'deferReplyEphemeral' };
}

/**
 * Gives each interaction to one trigger only and acknowledges it once, within Discord's
 * 3 seconds, before the workflow runs.
 */
export class InteractionRouter {
	private readonly timers = new Set<ReturnType<typeof setTimeout>>();

	private readonly warnedOverlaps = new Set<string>();

	constructor(
		private readonly rest: RestLike,
		readonly store: InteractionStateStore,
		private readonly logger: ConnectionLogger,
		private readonly reserved?: ReservedHandler,
	) {}

	async route(
		event: NormalizedEvent,
		context: FilterContext,
		candidates: readonly ClaimCandidate[],
	): Promise<void> {
		const interaction = event.data;
		const kind = interactionKind(interaction);
		const key = interactionRouteKey(interaction) ?? '';
		if (isComponentKind(kind) && key.startsWith(RESERVED_PREFIX)) {
			if (this.reserved) {
				await this.reserved(interaction, key);
			} else {
				this.logger.debug('Ignoring a Send and Wait interaction without handler', { customId: key });
			}
			return;
		}
		if (kind === undefined) {
			this.logger.debug('Ignoring an interaction of an unsupported type', { event: event.name });
			return;
		}
		const owner = this.elect(key, kind, context, candidates);
		if (owner === undefined) {
			this.logger.debug('No Discord Bot Trigger claimed this interaction', {
				customId: key,
				event: event.name,
			});
			return;
		}
		const record = this.remember(interaction);
		if (record === undefined) {
			return;
		}
		if (!owner.claim.allowed(context)) {
			if (kind === 'autocomplete') {
				// Discord only accepts a list of choices as the answer to an autocomplete.
				await this.answer(record, 'autocompleted', autocompleteResponse([]));
			} else if (owner.claim.notAllowedReply) {
				await this.answer(
					record,
					'replied',
					replyResponse(
						{ content: owner.claim.notAllowedReply, allowed_mentions: { parse: [] } },
						true,
					),
				);
			}
			return;
		}
		const plan = owner.claim.ackFor(owner.match, interaction);
		const ack = await this.acknowledge(record, plan, interaction);
		if (kind === 'autocomplete' && plan.type === 'autocomplete') {
			// Static choices were answered (or refused by Discord): there is nothing for a workflow to do.
			return;
		}
		owner.claim.deliver({
			event,
			context,
			output: owner.match.output,
			params: owner.match.params,
			ack,
		});
	}

	dispose(): void {
		for (const timer of this.timers) {
			clearTimeout(timer);
		}
		this.timers.clear();
	}

	private elect(
		key: string,
		kind: InteractionKind,
		context: FilterContext,
		candidates: readonly ClaimCandidate[],
	): Owner | undefined {
		const owners: Owner[] = [];
		for (const { id, claim } of candidates) {
			if (!claim.inScope(context)) {
				continue;
			}
			const match = claim.match(key, kind);
			if (match !== undefined) {
				owners.push({ id, claim, match });
			}
		}
		owners.sort(
			(a, b) =>
				Number(b.claim.testMode) - Number(a.claim.testMode) ||
				a.match.rank - b.match.rank ||
				a.id - b.id,
		);
		const [first, second] = owners;
		if (
			first !== undefined &&
			second !== undefined &&
			first.claim.testMode === second.claim.testMode &&
			first.match.rank === second.match.rank
		) {
			this.warnOverlap(first.id, second.id, key);
		}
		return first;
	}

	private warnOverlap(first: number, second: number, key: string): void {
		const pair = `${first}:${second}`;
		if (this.warnedOverlaps.has(pair)) {
			return;
		}
		this.warnedOverlaps.add(pair);
		this.logger.warn(
			'Two Discord Bot Triggers claim the same interactions with equally specific rules; the first activated one receives them',
			{ customId: key },
		);
	}

	private remember(interaction: JsonObject): InteractionRecord | undefined {
		const id = getString(interaction, 'id');
		const token = getString(interaction, 'token');
		const kind = interactionKind(interaction);
		if (id === undefined || token === undefined || kind === undefined) {
			return undefined;
		}
		return this.store.add({
			id,
			token,
			applicationId: getString(interaction, 'application_id') ?? '',
			kind,
		});
	}

	/** Claims the acknowledgement in the store, then sends it; returns the resulting state. */
	private async answer(
		record: InteractionRecord,
		state: Exclude<AckState, 'pending'>,
		response: JsonObject,
		files: RawFile[] = [],
	): Promise<AckState> {
		if (!this.store.tryAcknowledge(record.id, state)) {
			return this.store.get(record.id)?.ack ?? 'failed';
		}
		const sending = sendInteractionResponse(this.rest, record.id, record.token, response, files);
		this.store.track(record.id, sending);
		try {
			await sending;
			return state;
		} catch (error) {
			this.logger.warn('Discord refused the interaction acknowledgement', {
				interactionId: record.id,
				error: describeError(error),
			});
			this.store.mark(record.id, 'failed');
			return 'failed';
		}
	}

	private async acknowledge(
		record: InteractionRecord,
		plan: AckPlan,
		interaction: JsonObject,
	): Promise<AckState> {
		switch (plan.type) {
			case 'deferUpdate':
				// A modal opened from a command and a command itself have no message to update.
				return (record.kind === 'modal' && !isJsonObject(interaction.message)) ||
					isCommandKind(record.kind)
					? await this.answer(record, 'deferred_reply', deferReplyResponse(true))
					: await this.answer(record, 'deferred_update', deferUpdateResponse());
			case 'deferReply':
				return await this.answer(record, 'deferred_reply', deferReplyResponse(plan.ephemeral));
			case 'reply':
				return await this.answer(
					record,
					'replied',
					replyResponse(plan.message.body, plan.ephemeral),
					plan.message.files,
				);
			case 'modal':
				if (record.kind === 'modal') {
					this.logger.warn('A modal cannot answer a modal submission; deferring instead', {
						interactionId: record.id,
					});
					return await this.answer(record, 'deferred_reply', deferReplyResponse(true));
				}
				return await this.answer(record, 'modal', modalResponse(plan.modal));
			case 'autocomplete':
				return await this.answer(record, 'autocompleted', autocompleteResponse(plan.choices));
			case 'autocompleteWorkflow': {
				const timer = setTimeout(() => {
					this.timers.delete(timer);
					void this.answer(record, 'autocompleted', autocompleteResponse([]));
				}, plan.afterMs);
				timer.unref();
				this.timers.add(timer);
				return 'pending';
			}
			case 'workflow': {
				const timer = setTimeout(() => {
					this.timers.delete(timer);
					void this.acknowledge(record, deferPlan(plan.then), interaction);
				}, plan.afterMs);
				timer.unref();
				this.timers.add(timer);
				return 'pending';
			}
		}
	}
}
