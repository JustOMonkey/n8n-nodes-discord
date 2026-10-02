import { Routes } from 'discord.js';
import type { RestLike } from '../connection/client';
import type { ConnectionLogger } from '../connection/DiscordConnection';
import { describeError } from '../connection/errors';
import { getObject, getString, isJsonObject, type JsonObject } from '../events/json';
import { interactionKind } from '../interactions/payload';
import {
	deferUpdateResponse,
	editOriginal,
	getOriginal,
	modalResponse,
	replyResponse,
	sendFollowUp,
	sendInteractionResponse,
} from '../interactions/respond';
import type { InteractionRecord, InteractionStateStore } from '../interactions/store';
import { decodeWaitCustomId, OPEN_FORM_CHOICE, resumeUrl, waitKey } from './codec';
import { canAnswer, closedMessage } from './components';
import type { PostResult, SendAndWaitState } from './state';

export const EXPIRED_MESSAGE = 'This request was already answered or has expired';
export const UNREACHABLE_MESSAGE = 'n8n could not process this answer, try again in a moment';
const NOT_ALLOWED_MESSAGE = 'You are not allowed to answer this request';

export interface ClickDeps {
	readonly rest: RestLike;
	readonly store: InteractionStateStore;
	readonly waits: SendAndWaitState;
	readonly logger: ConnectionLogger;
}

function privateText(content: string): JsonObject {
	return { content, allowed_mentions: { parse: [] } };
}

/** n8n answers 404 (unknown execution), 409 (finished or running) or an HTML page (finished). */
function isExpired(result: PostResult): boolean {
	return (
		result.status === 404 ||
		result.status === 409 ||
		(result.status < 300 && result.contentType.includes('text/html'))
	);
}

async function acknowledge(
	record: InteractionRecord,
	state: 'deferred_update' | 'replied' | 'modal',
	response: JsonObject,
	deps: ClickDeps,
): Promise<boolean> {
	if (!deps.store.tryAcknowledge(record.id, state)) {
		return false;
	}
	const sending = sendInteractionResponse(deps.rest, record.id, record.token, response);
	deps.store.track(record.id, sending);
	try {
		await sending;
		return true;
	} catch (error) {
		deps.logger.warn('Discord refused the Send and Wait acknowledgement', {
			interactionId: record.id,
			error: describeError(error),
		});
		deps.store.mark(record.id, 'failed');
		return false;
	}
}

async function openForm(
	interaction: JsonObject,
	record: InteractionRecord,
	key: string,
	deps: ClickDeps,
): Promise<void> {
	const form = deps.waits.form(key);
	if (form === undefined) {
		// Forms live in memory: after a restart of n8n they cannot be shown again.
		await acknowledge(record, 'replied', replyResponse(privateText(EXPIRED_MESSAGE), true), deps);
		return;
	}
	if (!canAnswer(form, interaction)) {
		await acknowledge(
			record,
			'replied',
			replyResponse(privateText(form.notAllowedMessage), true),
			deps,
		);
		return;
	}
	await acknowledge(record, 'modal', modalResponse(form.modal), deps);
}

/** Applies the edit or deletion the webhook asked for, after n8n resumed the execution. */
async function closeRequest(close: unknown, deps: ClickDeps): Promise<void> {
	if (!isJsonObject(close)) {
		return;
	}
	const channelId = getString(close, 'channel_id');
	const messageId = getString(close, 'message_id');
	if (channelId === undefined || messageId === undefined) {
		return;
	}
	try {
		if (close.delete === true) {
			await deps.rest.delete(Routes.channelMessage(channelId, messageId));
		} else if (isJsonObject(close.body)) {
			await deps.rest.patch(Routes.channelMessage(channelId, messageId), { body: close.body });
		}
	} catch (error) {
		deps.logger.warn('Could not update the Send and Wait message', { error: describeError(error) });
	}
}

/** The message as it is now (another click may have closed it), else as it was clicked. */
async function currentMessage(
	interaction: JsonObject,
	record: InteractionRecord,
	deps: ClickDeps,
): Promise<JsonObject | undefined> {
	try {
		const message = await getOriginal(deps.rest, record.applicationId, record.token);
		if (Object.keys(message).length > 0) {
			return message;
		}
	} catch (error) {
		deps.logger.debug('Could not read the Send and Wait message', { error: describeError(error) });
	}
	return getObject(interaction, 'message');
}

/** Handles a click on a Send and Wait component (custom ID `n8nw:`), with or without trigger. */
export async function handleWaitInteraction(
	interaction: JsonObject,
	customId: string,
	deps: ClickDeps,
): Promise<void> {
	const target = decodeWaitCustomId(customId);
	const id = getString(interaction, 'id');
	const token = getString(interaction, 'token');
	const kind = interactionKind(interaction);
	if (target === undefined || id === undefined || token === undefined || kind === undefined) {
		deps.logger.debug('Ignoring a malformed Send and Wait interaction', { customId });
		return;
	}
	// Recorded before resuming: the webhook only trusts interactions found in this store.
	const record = deps.store.add({
		id,
		token,
		applicationId: getString(interaction, 'application_id') ?? '',
		kind,
	});
	const key = waitKey(target);
	if (target.choice === OPEN_FORM_CHOICE) {
		await openForm(interaction, record, key, deps);
		return;
	}
	if (!(await acknowledge(record, 'deferred_update', deferUpdateResponse(), deps))) {
		return;
	}
	const followUp = async (content: string): Promise<void> => {
		try {
			await sendFollowUp(
				deps.rest,
				record.applicationId,
				token,
				{ body: privateText(content), files: [] },
				true,
			);
		} catch (error) {
			deps.logger.warn('Could not answer a Send and Wait click', { error: describeError(error) });
		}
	};
	const baseUrl = deps.waits.waitingBaseUrl();
	if (baseUrl === undefined) {
		deps.logger.error(
			'No n8n URL is known to resume Send and Wait executions; activate a Discord Bot Trigger or run the workflow again',
		);
		await followUp(UNREACHABLE_MESSAGE);
		return;
	}
	await deps.waits.exclusive(key, async () => {
		let result: PostResult | undefined;
		try {
			result = await deps.waits.post(resumeUrl(baseUrl, target), {
				choice: target.choice,
				interaction,
			});
		} catch (error) {
			deps.logger.error('Could not reach n8n to resume a Send and Wait execution', {
				error: describeError(error),
			});
		}
		if (result === undefined) {
			await followUp(UNREACHABLE_MESSAGE);
			return;
		}
		const answer = isJsonObject(result.body) ? result.body : undefined;
		if (answer?.accepted === true) {
			// n8n answers once the execution really resumed: this click is the one that counts.
			await closeRequest(answer.close, deps);
			deps.waits.release(key);
			return;
		}
		if (answer?.accepted === false) {
			await followUp(getString(answer, 'message') ?? NOT_ALLOWED_MESSAGE);
			return;
		}
		if (isExpired(result)) {
			deps.waits.release(key);
			const message = await currentMessage(interaction, record, deps);
			if (message !== undefined) {
				try {
					await editOriginal(deps.rest, record.applicationId, record.token, {
						body: closedMessage(message),
						files: [],
					});
				} catch (error) {
					deps.logger.warn('Could not disable an expired Send and Wait request', {
						error: describeError(error),
					});
				}
			}
			await followUp(EXPIRED_MESSAGE);
			return;
		}
		deps.logger.warn('n8n refused a Send and Wait answer', { status: result.status });
		await followUp(UNREACHABLE_MESSAGE);
	});
}
