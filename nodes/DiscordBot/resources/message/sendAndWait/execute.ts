import { SEND_AND_WAIT_OPERATION, WAIT_INDEFINITELY } from 'n8n-workflow';
import { buildMessage } from '../../../../../shared/builders/message/build';
import { readMessageInput } from '../../../../../shared/builders/message/read';
import { readModal } from '../../../../../shared/builders/modal/read';
import { mapAnswerComponents } from '../../../../../shared/sendAndWait/messageComponents';
import {
	encodeWaitCustomId,
	parseResumeUrl,
	waitKey,
} from '../../../../../shared/sendAndWait/codec';
import { readChannelId } from '../../../locators';
import type { OperationDefinition } from '../../../types';
import { openDmChannel, sendBuilt } from '../common';
import { text } from '../../../../../shared/builders/params';
import {
	FORM_SUBMIT,
	isHitlTool,
	readWaitConfig,
	waitComponents,
	withWaitComponents,
} from './config';
import { sendAndWaitProperties } from './description';

const MAX_CONTENT = 2000;

export const sendAndWait: OperationDefinition = {
	value: SEND_AND_WAIT_OPERATION,
	name: 'Send and Wait',
	action: 'Send a message and wait for an answer',
	description:
		'Send a message with buttons, a select menu or a form, then continue on the output of the answer',
	needsCredentials: true,
	properties: sendAndWaitProperties,
	execute: async (context, itemIndex) => {
		// n8n resumes an execution once: the request is sent for the first item only.
		if (itemIndex > 0) {
			return [];
		}
		const { baseUrl, target } = parseResumeUrl(context.functions.getSignedResumeUrl());
		const config = readWaitConfig(context, itemIndex);
		const ownComponents = config.responseType === 'messageComponents';
		const input = await readMessageInput(context, itemIndex);
		// The buttons and select menus of the message itself answer: each gets the custom ID that
		// resumes this run (the same codes as readWaitConfig).
		const resumeId = (index: number): string =>
			encodeWaitCustomId(target, `c${index.toString(36)}`);
		const message = buildMessage(
			ownComponents
				? mapAnswerComponents(input, {
						button: (button, index) => ({ ...button, customId: resumeId(index) }),
						select: (select, index) => ({ ...select, customId: resumeId(index) }),
					})
				: input,
		);
		// The Human in the Loop tool asks for approval with the text in its own Message parameter.
		const toolMessage = isHitlTool(context.node.type)
			? text(context.getNodeParameter('message', itemIndex, ''))
			: undefined;
		if (toolMessage !== undefined) {
			message.body.content = toolMessage.slice(0, MAX_CONTENT);
		}
		const built = ownComponents
			? message
			: withWaitComponents(message, waitComponents(config, target));
		const modal =
			config.responseType === 'form'
				? readModal(context, itemIndex, { customId: encodeWaitCustomId(target, FORM_SUBMIT) })
				: undefined;
		const until =
			config.waitTill.getTime() === WAIT_INDEFINITELY.getTime() ? undefined : config.waitTill;
		const key = waitKey(target);
		const waits = context.sendAndWait;
		waits.state.setWaitingBaseUrl(baseUrl, true);
		// Clicks only reach n8n while the bot is online: keep the gateway until the answer.
		await waits.hold(key, until);
		let sent = false;
		let failure: unknown;
		try {
			await context.withRest(async (rest) => {
				const channelId =
					context.getNodeParameter('target', itemIndex, 'channel') === 'user'
						? await openDmChannel(rest, String(context.getNodeParameter('userId', itemIndex, '')))
						: readChannelId(context, itemIndex);
				await sendBuilt(rest, channelId, built);
			});
			sent = true;
		} catch (error) {
			failure = error;
		}
		if (!sent) {
			waits.state.release(key);
			throw failure;
		}
		if (modal !== undefined) {
			waits.state.rememberForm(
				key,
				{
					modal,
					allowedUserIds: config.allowedUserIds,
					allowedRoleIds: config.allowedRoleIds,
					notAllowedMessage: config.notAllowedMessage,
				},
				until,
			);
		}
		await context.functions.putExecutionToWait(config.waitTill);
		return { json: context.inputJson(itemIndex) };
	},
};
