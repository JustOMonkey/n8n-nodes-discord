import { Routes } from 'discord.js';
import { LoggerProxy, type IWebhookFunctions, type IWebhookResponseData } from 'n8n-workflow';
import type { RestLike } from '../../../../../shared/connection/client';
import { describeError } from '../../../../../shared/connection/errors';
import { parseCredentials } from '../../../../../shared/connection/options';
import { DiscordConnectionRegistry } from '../../../../../shared/connection/registry';
import {
	getObject,
	getString,
	strings,
	toDataObject,
	toJson,
	type JsonObject,
} from '../../../../../shared/events/json';
import { flattenModalFields } from '../../../../../shared/interactions/payload';
import { answererOf, canAnswer, closedMessage } from '../../../../../shared/sendAndWait/components';
import { readWaitConfig, SELECT_CHOICE, type WaitConfig } from './config';

const UNVERIFIED = 'This answer could not be verified';

interface Answer {
	/** Output index; 0 is Timeout. */
	readonly output: number;
	readonly value: string;
	readonly label: string;
	readonly values: string[];
	readonly fields: JsonObject;
}

function resolveAnswer(
	config: WaitConfig,
	choice: string,
	interaction: JsonObject,
): Answer | undefined {
	const data = getObject(interaction, 'data') ?? {};
	const selected = strings(data.values);
	const code = choice === SELECT_CHOICE ? selected[0] : choice;
	const index = config.choices.findIndex((entry) => entry.code === code);
	const answer = config.choices[index];
	if (answer === undefined) {
		return undefined;
	}
	return {
		output: index + 1,
		value: answer.value,
		label: answer.label,
		values: choice === SELECT_CHOICE ? [answer.value] : [],
		fields: config.responseType === 'form' ? flattenModalFields(data.components) : {},
	};
}

async function closeRequest(
	rest: RestLike,
	config: WaitConfig,
	interaction: JsonObject,
	answer: Answer,
	userId: string,
): Promise<void> {
	const message = getObject(interaction, 'message');
	const channelId = getString(message, 'channel_id') ?? getString(interaction, 'channel_id');
	const messageId = getString(message, 'id');
	if (
		config.afterResponse === 'nothing' ||
		message === undefined ||
		channelId === undefined ||
		messageId === undefined
	) {
		return;
	}
	if (config.afterResponse === 'delete') {
		await rest.delete(Routes.channelMessage(channelId, messageId));
		return;
	}
	await rest.patch(Routes.channelMessage(channelId, messageId), {
		body: closedMessage(message, `✅ ${answer.label} — by <@${userId}>`),
	});
}

/** Resumes a Send and Wait execution with the answer posted by the interaction router. */
export async function sendAndWaitWebhook(
	webhook: IWebhookFunctions,
	registry: DiscordConnectionRegistry = DiscordConnectionRegistry.global(),
): Promise<IWebhookResponseData> {
	const body = toJson(webhook.getBodyData());
	const interaction = getObject(body, 'interaction') ?? {};
	const choice = getString(body, 'choice') ?? '';
	const options = parseCredentials(
		await webhook.getCredentials('discordBotApi'),
		webhook.getNode().credentials?.discordBotApi?.id ?? undefined,
	);
	const refuse = (message: string): IWebhookResponseData => ({
		webhookResponse: { accepted: false, message },
	});
	// The custom ID, so the signature of the resume URL, is visible to anyone reading the message:
	// only an interaction this bot received (same token) may resume the execution.
	const id = getString(interaction, 'id');
	const record = id === undefined ? undefined : registry.interactionStore(options)?.get(id);
	if (record === undefined || record.token !== getString(interaction, 'token')) {
		return refuse(UNVERIFIED);
	}
	const config = readWaitConfig(
		{ getNodeParameter: (name, _itemIndex, fallback) => webhook.getNodeParameter(name, fallback) },
		0,
	);
	if (!canAnswer(config, interaction)) {
		return refuse(config.notAllowedMessage);
	}
	const answer = resolveAnswer(config, choice, interaction);
	if (answer === undefined) {
		return refuse(UNVERIFIED);
	}
	const { user, userId } = answererOf(interaction);
	try {
		await registry.withRest(
			options,
			async (rest) => await closeRequest(rest, config, interaction, answer, userId),
		);
	} catch (error) {
		// The answer still resumes the workflow when the message cannot be updated.
		LoggerProxy.warn('Could not update the Send and Wait message', { error: describeError(error) });
	}
	const json: JsonObject = {
		choice: answer.value,
		label: answer.label,
		...(config.responseType === 'approval' ? { approved: answer.value === 'approve' } : {}),
		values: answer.values,
		fields: answer.fields,
		user: user ?? null,
		member: getObject(interaction, 'member') ?? null,
		interaction,
	};
	return {
		webhookResponse: { accepted: true },
		workflowData: Array.from({ length: config.choices.length + 1 }, (_, index) =>
			index === answer.output ? [{ json: toDataObject(json) }] : [],
		),
	};
}
