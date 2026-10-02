import { InteractionResponseType, MessageFlags, Routes, type RawFile } from 'discord.js';
import type { BuiltMessage } from '../builders/message/types';
import type { Choice } from '../commands/definition';
import type { RestLike } from '../connection/client';
import { isJsonObject, type JsonObject } from '../events/json';

function withEphemeral(body: JsonObject, ephemeral: boolean): JsonObject {
	if (!ephemeral) {
		return body;
	}
	const flags = typeof body.flags === 'number' ? body.flags : 0;
	return { ...body, flags: flags | MessageFlags.Ephemeral };
}

function filesOption(files: RawFile[]): { files?: RawFile[] } {
	return files.length > 0 ? { files } : {};
}

function json(value: unknown): JsonObject {
	return isJsonObject(value) ? value : {};
}

export function deferUpdateResponse(): JsonObject {
	return { type: InteractionResponseType.DeferredMessageUpdate };
}

export function deferReplyResponse(ephemeral: boolean): JsonObject {
	return ephemeral
		? {
				type: InteractionResponseType.DeferredChannelMessageWithSource,
				data: { flags: MessageFlags.Ephemeral },
			}
		: { type: InteractionResponseType.DeferredChannelMessageWithSource };
}

export function replyResponse(message: JsonObject, ephemeral: boolean): JsonObject {
	return {
		type: InteractionResponseType.ChannelMessageWithSource,
		data: withEphemeral(message, ephemeral),
	};
}

export function updateResponse(message: JsonObject): JsonObject {
	return { type: InteractionResponseType.UpdateMessage, data: message };
}

export function modalResponse(modal: JsonObject): JsonObject {
	return { type: InteractionResponseType.Modal, data: modal };
}

export function autocompleteResponse(choices: readonly Choice[]): JsonObject {
	return {
		type: InteractionResponseType.ApplicationCommandAutocompleteResult,
		data: { choices: [...choices] },
	};
}

/** First answer to an interaction; the interaction token authenticates it, not the bot token. */
export async function sendInteractionResponse(
	rest: RestLike,
	id: string,
	token: string,
	response: JsonObject,
	files: RawFile[] = [],
): Promise<void> {
	await rest.post(Routes.interactionCallback(id, token), {
		body: response,
		auth: false,
		...filesOption(files),
	});
}

export async function editOriginal(
	rest: RestLike,
	applicationId: string,
	token: string,
	message: BuiltMessage,
): Promise<JsonObject> {
	return json(
		await rest.patch(Routes.webhookMessage(applicationId, token, '@original'), {
			body: message.body,
			auth: false,
			...filesOption(message.files),
		}),
	);
}

export async function getOriginal(
	rest: RestLike,
	applicationId: string,
	token: string,
): Promise<JsonObject> {
	return json(
		await rest.get(Routes.webhookMessage(applicationId, token, '@original'), { auth: false }),
	);
}

export async function deleteOriginal(
	rest: RestLike,
	applicationId: string,
	token: string,
): Promise<void> {
	await rest.delete(Routes.webhookMessage(applicationId, token, '@original'), { auth: false });
}

export async function sendFollowUp(
	rest: RestLike,
	applicationId: string,
	token: string,
	message: BuiltMessage,
	ephemeral: boolean,
): Promise<JsonObject> {
	return json(
		await rest.post(Routes.webhook(applicationId, token), {
			body: withEphemeral(message.body, ephemeral),
			auth: false,
			...filesOption(message.files),
		}),
	);
}

export async function editFollowUp(
	rest: RestLike,
	applicationId: string,
	token: string,
	messageId: string,
	message: BuiltMessage,
): Promise<JsonObject> {
	return json(
		await rest.patch(Routes.webhookMessage(applicationId, token, messageId), {
			body: message.body,
			auth: false,
			...filesOption(message.files),
		}),
	);
}

export async function deleteFollowUp(
	rest: RestLike,
	applicationId: string,
	token: string,
	messageId: string,
): Promise<void> {
	await rest.delete(Routes.webhookMessage(applicationId, token, messageId), { auth: false });
}
