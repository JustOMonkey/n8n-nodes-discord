import { DiscordAPIError, Routes } from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { DiscordInputError } from '../../../../shared/api/errors';
import { normalizeChoices } from '../../../../shared/commands/autocomplete';
import { buildMessage } from '../../../../shared/builders/message/build';
import { messageProperties } from '../../../../shared/builders/message/description';
import { readMessageInput } from '../../../../shared/builders/message/read';
import { modalProperties } from '../../../../shared/builders/modal/description';
import { readModal } from '../../../../shared/builders/modal/read';
import { flag, text } from '../../../../shared/builders/params';
import type { RestLike } from '../../../../shared/connection/client';
import { getString, isJsonObject } from '../../../../shared/events/json';
import {
	autocompleteResponse,
	deferReplyResponse,
	deferUpdateResponse,
	deleteFollowUp,
	deleteOriginal,
	editFollowUp,
	editOriginal,
	getOriginal,
	modalResponse,
	replyResponse,
	sendFollowUp,
	sendInteractionResponse,
	updateResponse,
} from '../../../../shared/interactions/respond';
import type { AckState, InteractionRecord } from '../../../../shared/interactions/store';
import type { OperationContext } from '../../context';
import type { ItemOutput, OperationDefinition, ResourceDefinition } from '../../types';

const ALREADY_ACKNOWLEDGED = 40060;

interface InteractionRef {
	readonly id: string;
	readonly token: string;
	readonly applicationId: string;
	readonly record?: InteractionRecord;
}

const REF_PROPERTIES: INodeProperties[] = [
	{
		displayName: 'Interaction ID',
		name: 'interactionId',
		type: 'string',
		default: '={{ $json._interaction.id }}',
		required: true,
		description: 'From a Discord Bot Trigger interaction event',
	},
	{
		displayName: 'Interaction Token',
		name: 'interactionToken',
		type: 'string',
		typeOptions: { password: true },
		default: '={{ $json._interaction.token }}',
		required: true,
		description: 'Valid for 15 minutes after the interaction',
	},
	{
		displayName: 'Application ID',
		name: 'applicationId',
		type: 'string',
		default: '={{ $json._interaction.application_id }}',
		description: 'Needed for replies and follow-ups; read from the bot when empty',
	},
];

const EPHEMERAL: INodeProperties = {
	displayName: 'Ephemeral',
	name: 'ephemeral',
	type: 'boolean',
	default: false,
	description: 'Whether only the user of the interaction sees the message',
};

const AUTO_ADAPT: INodeProperties = {
	displayName: 'Adapt to the Interaction State',
	name: 'autoAdapt',
	type: 'boolean',
	default: true,
	description:
		'Whether to edit the deferred answer or send a follow-up when the interaction was already acknowledged',
};

const FOLLOW_UP_ID: INodeProperties = {
	displayName: 'Follow-Up Message ID',
	name: 'messageId',
	type: 'string',
	default: '',
	required: true,
};

const MESSAGE = messageProperties({});

function readRef(context: OperationContext, itemIndex: number): InteractionRef {
	const id = text(context.getNodeParameter('interactionId', itemIndex, ''))?.trim();
	const token = text(context.getNodeParameter('interactionToken', itemIndex, ''))?.trim();
	if (id === undefined || token === undefined) {
		throw new DiscordInputError(
			'The interaction ID and token are required',
			'Connect this node after a Discord Bot Trigger interaction event, or map $json._interaction',
		);
	}
	return {
		id,
		token,
		applicationId: text(context.getNodeParameter('applicationId', itemIndex, ''))?.trim() ?? '',
		record: context.interactionStore()?.get(id),
	};
}

async function applicationIdOf(rest: RestLike, ref: InteractionRef): Promise<string> {
	if (ref.applicationId !== '') return ref.applicationId;
	if (ref.record !== undefined && ref.record.applicationId !== '') return ref.record.applicationId;
	const application = await rest.get(Routes.currentApplication());
	const id = isJsonObject(application) ? getString(application, 'id') : undefined;
	if (id === undefined) {
		throw new DiscordInputError('Could not read the application ID of the bot');
	}
	return id;
}

/** Waits until an acknowledgement still being sent (automatic defer) has reached Discord. */
async function afterAcknowledgement(context: OperationContext, ref: InteractionRef): Promise<void> {
	await context.interactionStore()?.settled(ref.id);
}

function currentState(context: OperationContext, ref: InteractionRef): AckState | 'unknown' {
	return context.interactionStore()?.get(ref.id)?.ack ?? 'unknown';
}

/** Claims the first answer of a known interaction; unknown interactions are answered directly. */
function claimFirstAnswer(
	context: OperationContext,
	ref: InteractionRef,
	state: Exclude<AckState, 'pending'>,
): boolean {
	const store = context.interactionStore();
	return ref.record === undefined || store === undefined || store.tryAcknowledge(ref.id, state);
}

/** Sends a first answer; 'conflict' when Discord says another answer was already sent. */
async function firstAnswer(send: Promise<void>): Promise<'sent' | 'conflict'> {
	let failure: unknown;
	try {
		await send;
		return 'sent';
	} catch (error) {
		failure = error;
	}
	if (failure instanceof DiscordAPIError && Number(failure.code) === ALREADY_ACKNOWLEDGED) {
		return 'conflict';
	}
	throw failure;
}

function acknowledged(ref: InteractionRef, response: string): ItemOutput {
	return { json: { success: true, interaction_id: ref.id, response } };
}

function operation(
	value: string,
	name: string,
	action: string,
	description: string,
	properties: INodeProperties[],
	run: (context: OperationContext, itemIndex: number, ref: InteractionRef) => Promise<ItemOutput>,
): OperationDefinition {
	return {
		value,
		name,
		action,
		description,
		needsCredentials: true,
		properties: [...REF_PROPERTIES, ...properties],
		execute: async (context, itemIndex) =>
			await run(context, itemIndex, readRef(context, itemIndex)),
	};
}

const reply = operation(
	'reply',
	'Reply',
	'Reply to an interaction',
	'Answer with a message; edits the deferred answer or sends a follow-up when already acknowledged',
	[EPHEMERAL, AUTO_ADAPT, ...MESSAGE],
	async (context, itemIndex, ref) => {
		const built = buildMessage(await readMessageInput(context, itemIndex));
		const ephemeral = flag(context.getNodeParameter('ephemeral', itemIndex, false));
		const adapt = context.getNodeParameter('autoAdapt', itemIndex, true) !== false;
		return await context.withRest(async (rest) => {
			if (!adapt || claimFirstAnswer(context, ref, 'replied')) {
				const outcome = await firstAnswer(
					sendInteractionResponse(
						rest,
						ref.id,
						ref.token,
						replyResponse(built.body, ephemeral),
						built.files,
					),
				);
				if (outcome === 'sent') {
					return acknowledged(ref, 'reply');
				}
				if (!adapt) {
					throw new DiscordInputError('The interaction was already acknowledged');
				}
			}
			await afterAcknowledgement(context, ref);
			const applicationId = await applicationIdOf(rest, ref);
			if (currentState(context, ref) === 'deferred_reply') {
				const message = await editOriginal(rest, applicationId, ref.token, built);
				context.interactionStore()?.mark(ref.id, 'replied');
				return { json: message };
			}
			return { json: await sendFollowUp(rest, applicationId, ref.token, built, ephemeral) };
		});
	},
);

function deferOperation(
	value: string,
	name: string,
	action: string,
	description: string,
	state: 'deferred_reply' | 'deferred_update',
): OperationDefinition {
	return operation(
		value,
		name,
		action,
		description,
		state === 'deferred_reply' ? [EPHEMERAL] : [],
		async (context, itemIndex, ref) => {
			if (!claimFirstAnswer(context, ref, state)) {
				throw new DiscordInputError(
					`The interaction was already acknowledged (${currentState(context, ref)})`,
					'Use Edit Reply or Send Follow-Up instead',
				);
			}
			const response =
				state === 'deferred_reply'
					? deferReplyResponse(flag(context.getNodeParameter('ephemeral', itemIndex, false)))
					: deferUpdateResponse();
			await context.withRest(
				async (rest) => await sendInteractionResponse(rest, ref.id, ref.token, response),
			);
			return acknowledged(ref, state);
		},
	);
}

const deferReply = deferOperation(
	'deferReply',
	'Defer Reply',
	'Defer the reply to an interaction',
	'Show "is thinking…" and answer later with Edit Reply',
	'deferred_reply',
);

const deferUpdate = deferOperation(
	'deferUpdate',
	'Defer Update',
	'Defer the update of an interaction',
	'Acknowledge silently and edit the clicked message later',
	'deferred_update',
);

const updateMessage = operation(
	'updateMessage',
	'Update Message',
	'Update the message of an interaction',
	'Edit the message whose button or select menu was used',
	[AUTO_ADAPT, ...MESSAGE],
	async (context, itemIndex, ref) => {
		const built = buildMessage(await readMessageInput(context, itemIndex));
		const adapt = context.getNodeParameter('autoAdapt', itemIndex, true) !== false;
		return await context.withRest(async (rest) => {
			if (!adapt || claimFirstAnswer(context, ref, 'updated')) {
				await sendInteractionResponse(
					rest,
					ref.id,
					ref.token,
					updateResponse(built.body),
					built.files,
				);
				return acknowledged(ref, 'updated');
			}
			await afterAcknowledgement(context, ref);
			const state = currentState(context, ref);
			if (state !== 'deferred_update' && state !== 'updated') {
				throw new DiscordInputError(
					`The interaction was already answered with a reply (${state})`,
					'Use Edit Reply or Send Follow-Up instead',
				);
			}
			const message = await editOriginal(rest, await applicationIdOf(rest, ref), ref.token, built);
			context.interactionStore()?.mark(ref.id, 'updated');
			return { json: message };
		});
	},
);

const showModal = operation(
	'showModal',
	'Show Modal',
	'Show a modal for an interaction',
	'Open a form; it must be the first answer to the interaction',
	modalProperties({}),
	async (context, itemIndex, ref) => {
		const modal = readModal(context, itemIndex);
		if (ref.record?.kind === 'modal') {
			throw new DiscordInputError('A modal cannot answer a modal submission');
		}
		if (!claimFirstAnswer(context, ref, 'modal')) {
			throw new DiscordInputError(
				`A modal must be the first answer to an interaction; this one was already acknowledged (${currentState(context, ref)})`,
				'Set Acknowledge to Workflow Responds in the trigger so the workflow can show the modal',
			);
		}
		await context.withRest(
			async (rest) => await sendInteractionResponse(rest, ref.id, ref.token, modalResponse(modal)),
		);
		return acknowledged(ref, 'modal');
	},
);

const autocompleteChoices = operation(
	'autocompleteChoices',
	'Autocomplete Choices',
	'Answer an autocomplete with choices',
	'Send the suggestions for the option the user is typing; they must arrive within about 3 seconds',
	[
		{
			displayName: 'Choices',
			name: 'choices',
			type: 'json',
			default: '={{ $json.choices ?? [] }}',
			description:
				'Array of strings, numbers or { "name": …, "value": … } pairs; the first 25 are sent',
		},
	],
	async (context, itemIndex, ref) => {
		const choices = normalizeChoices(context.getNodeParameter('choices', itemIndex, []));
		if (ref.record !== undefined && ref.record.kind !== 'autocomplete') {
			throw new DiscordInputError(
				'Autocomplete Choices only answers autocomplete interactions',
				'Use it on the Autocomplete output of a slash command trigger',
			);
		}
		if (!claimFirstAnswer(context, ref, 'autocompleted')) {
			throw new DiscordInputError(
				`The autocomplete was already answered (${currentState(context, ref)})`,
				'Discord needs the choices within about 3 seconds; the trigger sends an empty list after 2.5 seconds',
			);
		}
		await context.withRest(
			async (rest) =>
				await sendInteractionResponse(
					rest,
					ref.id,
					ref.token,
					autocompleteResponse(choices),
				),
		);
		return acknowledged(ref, 'autocomplete');
	},
);

const editReply = operation(
	'editReply',
	'Edit Reply',
	'Edit the reply to an interaction',
	'Change the answer or the deferred answer of an interaction',
	MESSAGE,
	async (context, itemIndex, ref) => {
		const built = buildMessage(await readMessageInput(context, itemIndex));
		await afterAcknowledgement(context, ref);
		return await context.withRest(async (rest) => {
			const message = await editOriginal(rest, await applicationIdOf(rest, ref), ref.token, built);
			if (currentState(context, ref) === 'deferred_reply') {
				context.interactionStore()?.mark(ref.id, 'replied');
			}
			return { json: message };
		});
	},
);

const getReply = operation(
	'getReply',
	'Get Reply',
	'Get the reply to an interaction',
	'Get the message answering an interaction',
	[],
	async (context, _itemIndex, ref) => {
		await afterAcknowledgement(context, ref);
		return await context.withRest(async (rest) => ({
			json: await getOriginal(rest, await applicationIdOf(rest, ref), ref.token),
		}));
	},
);

const deleteReply = operation(
	'deleteReply',
	'Delete Reply',
	'Delete the reply to an interaction',
	'Delete the message answering an interaction',
	[],
	async (context, _itemIndex, ref) => {
		await afterAcknowledgement(context, ref);
		await context.withRest(
			async (rest) => await deleteOriginal(rest, await applicationIdOf(rest, ref), ref.token),
		);
		return { json: { success: true, id: ref.id } };
	},
);

const followUpSend = operation(
	'followUpSend',
	'Send Follow-Up',
	'Send a follow-up message',
	'Send another message answering the interaction',
	[EPHEMERAL, ...MESSAGE],
	async (context, itemIndex, ref) => {
		await afterAcknowledgement(context, ref);
		const built = buildMessage(await readMessageInput(context, itemIndex));
		const ephemeral = flag(context.getNodeParameter('ephemeral', itemIndex, false));
		return await context.withRest(async (rest) => ({
			json: await sendFollowUp(rest, await applicationIdOf(rest, ref), ref.token, built, ephemeral),
		}));
	},
);

function followUpId(context: OperationContext, itemIndex: number): string {
	const id = text(context.getNodeParameter('messageId', itemIndex, ''))?.trim();
	if (id === undefined) {
		throw new DiscordInputError('The follow-up message ID is required');
	}
	return id;
}

const followUpEdit = operation(
	'followUpEdit',
	'Edit Follow-Up',
	'Edit a follow-up message',
	'Change a follow-up message of the interaction',
	[FOLLOW_UP_ID, ...MESSAGE],
	async (context, itemIndex, ref) => {
		await afterAcknowledgement(context, ref);
		const messageId = followUpId(context, itemIndex);
		const built = buildMessage(await readMessageInput(context, itemIndex));
		return await context.withRest(async (rest) => ({
			json: await editFollowUp(rest, await applicationIdOf(rest, ref), ref.token, messageId, built),
		}));
	},
);

const followUpDelete = operation(
	'followUpDelete',
	'Delete Follow-Up',
	'Delete a follow-up message',
	'Delete a follow-up message of the interaction',
	[FOLLOW_UP_ID],
	async (context, itemIndex, ref) => {
		await afterAcknowledgement(context, ref);
		const messageId = followUpId(context, itemIndex);
		await context.withRest(
			async (rest) =>
				await deleteFollowUp(rest, await applicationIdOf(rest, ref), ref.token, messageId),
		);
		return { json: { success: true, id: messageId } };
	},
);

export const interactionResource: ResourceDefinition = {
	value: 'interaction',
	name: 'Interaction',
	operations: [
		reply,
		deferReply,
		deferUpdate,
		updateMessage,
		autocompleteChoices,
		showModal,
		editReply,
		getReply,
		deleteReply,
		followUpSend,
		followUpEdit,
		followUpDelete,
	],
};
