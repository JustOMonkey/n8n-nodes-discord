/*
 * Based on n8n-nodes-discord-trigger by katerlol (MIT), https://github.com/katerlol/n8n-discord-trigger.
 * Adds Typing (start / stop) and messages built as classic, Components V2 or JSON, sent or replied.
 */
import { randomUUID } from 'node:crypto';
import {
	NodeConnectionTypes,
	NodeOperationError,
	type IDataObject,
	type IExecuteFunctions,
	type ILoadOptionsFunctions,
	type INodeExecutionData,
	type INodeOutputConfiguration,
	type INodeParameters,
	type INodePropertyOptions,
	type INodeType,
	type INodeTypeDescription,
} from 'n8n-workflow';
import { describeError } from '../../shared/api/errors';
import { downloadFile } from '../../shared/builders/files';
import { buildMessage } from '../../shared/builders/message/build';
import { readMessageInput } from '../../shared/builders/message/read';
import type { BuiltMessage } from '../../shared/builders/message/types';
import type { BuilderReadContext, LoadedFile } from '../../shared/builders/params';
import { DEFAULT_TYPING_MAX_MS } from '../../shared/typing/loops';
import { ensureBotStarted } from '../bot';
import {
	CREDENTIAL_NAME,
	connection,
	getChannels as getChannelsHelper,
	getGuilds as getGuildsHelper,
	getRoles as getRolesHelper,
	readCredentials,
} from '../helper';
import { BotRequestError, REQUEST_TIMEOUT_MS, requestBot } from '../ipc';
import { options } from './DiscordInteraction.node.options';

// n8n may load this node without the trigger: it starts the bot server too (once per process).
ensureBotStarted();

export interface IDiscordNodeActionParameters {
	channelId: string;
	guildId: string;
	actionType: string;
	removeMessagesNumber: number;
	userId?: string;
	roleUpdateIds?: string[] | string;
}

const configuredOutputs = (parameters: INodeParameters) => {
	if (parameters.type === 'confirm') {
		return [
			{ displayName: 'confirm', type: 'main' },
			{ displayName: 'cancel', type: 'main' },
			{ displayName: 'no response', type: 'main' },
		] as INodeOutputConfiguration[];
	}
	return [{ type: 'main' }] as INodeOutputConfiguration[];
};

async function selectedGuilds(context: ILoadOptionsFunctions): Promise<string[]> {
	const value = context.getNodeParameter('guildIds', '') as string | string[];
	const guildIds = (Array.isArray(value) ? value : [value]).filter((id) => id !== '');
	if (!guildIds.length) {
		throw new NodeOperationError(
			context.getNode(),
			'Please select a server before choosing channels or roles.',
		);
	}
	return guildIds;
}

function builderContext(functions: IExecuteFunctions): BuilderReadContext {
	return {
		getNodeParameter: (name, itemIndex, fallback) =>
			functions.getNodeParameter(name, itemIndex, fallback),
		binaryFile: async (itemIndex, property): Promise<LoadedFile> => {
			const binary = functions.helpers.assertBinaryData(itemIndex, property);
			const data = await functions.helpers.getBinaryDataBuffer(itemIndex, property);
			return { data, fileName: binary.fileName, mimeType: binary.mimeType };
		},
		downloadFile: async (url) => await downloadFile(functions.helpers, url),
	};
}

/** The built message as it travels to the bot process: files as base64. */
function outgoing(built: BuiltMessage, replyTo: string, channelId: string): IDataObject {
	const body: IDataObject = { ...(built.body as IDataObject) };
	if (replyTo !== '') {
		body.message_reference = {
			message_id: replyTo,
			channel_id: channelId,
			fail_if_not_exists: false,
		};
	}
	return {
		body,
		files: built.files.map((file) => ({
			name: file.name,
			data: Buffer.from(file.data as Buffer).toString('base64'),
			...(file.contentType ? { contentType: file.contentType } : {}),
		})),
	};
}

export class DiscordInteraction implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Discord Interaction',
		name: 'discordInteraction',
		icon: { light: 'file:../../icons/discord.svg', dark: 'file:../../icons/discord.dark.svg' },
		group: ['output'],
		usableAsTool: true,
		version: 1,
		subtitle: '={{$parameter["type"]}}',
		description: 'Sends messages, replies, typing and prompts to Discord',
		defaults: {
			name: 'Discord Interaction',
		},
		inputs: [NodeConnectionTypes.Main],
		outputs: `={{(${configuredOutputs})($parameter)}}`,
		credentials: [
			{
				name: CREDENTIAL_NAME,
				required: true,
			},
		],
		properties: options,
	};

	methods = {
		loadOptions: {
			async getGuilds(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return await getGuildsHelper(this);
			},
			async getChannels(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return await getChannelsHelper(this, await selectedGuilds(this));
			},
			async getRoles(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return await getRolesHelper(this, await selectedGuilds(this));
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const credentials = readCredentials(await this.getCredentials(CREDENTIAL_NAME));
		try {
			await connection(credentials);
		} catch (error) {
			throw new NodeOperationError(this.getNode(), describeError(error), {
				description: 'Check the bot token in the credential.',
			});
		}

		const items = this.getInputData();
		const isConfirm = this.getNodeParameter('type', 0) === 'confirm';
		const outputs: INodeExecutionData[][] = isConfirm ? [[], [], []] : [[]];
		const context = builderContext(this);
		const token = credentials.token;
		// Typing is held per execution: its own reply or Stop Typing releases it, nobody else's.
		const executionId = this.getExecutionId() || randomUUID();

		for (let itemIndex = 0; itemIndex < items.length; itemIndex++) {
			try {
				const type = this.getNodeParameter('type', itemIndex) as string;
				const channelId = String(this.getNodeParameter('channelId', itemIndex, '')).trim();
				if (channelId === '' || channelId === 'false') {
					throw new NodeOperationError(this.getNode(), 'Choose a channel, or give its ID', {
						itemIndex,
					});
				}
				const paired = { item: itemIndex };

				if (type === 'typing') {
					const action = this.getNodeParameter('typingAction', itemIndex, 'start') as string;
					const result =
						action === 'stop'
							? await requestBot<IDataObject>('request:typing:stop', { token, channelId, executionId })
							: await requestBot<IDataObject>('request:typing:start', {
									token,
									channelId,
									executionId,
									maxMs:
										Number(
											this.getNodeParameter(
												'maxTypingSeconds',
												itemIndex,
												DEFAULT_TYPING_MAX_MS / 1000,
											),
										) * 1000,
								});
					// Typing passes the incoming item through, so the next nodes keep the trigger data.
					outputs[0].push({ json: { ...items[itemIndex].json, typing: result }, pairedItem: paired });
					continue;
				}

				if (type === 'action') {
					const nodeParameters: IDiscordNodeActionParameters = {
						channelId,
						guildId: String(this.getNodeParameter('guildIds', itemIndex, '')),
						actionType: this.getNodeParameter('actionType', itemIndex) as string,
						removeMessagesNumber: Number(
							this.getNodeParameter('removeMessagesNumber', itemIndex, 1),
						),
						userId: String(this.getNodeParameter('userId', itemIndex, '')),
						roleUpdateIds: this.getNodeParameter('roleUpdateIds', itemIndex, []) as string[],
					};
					const result = await requestBot<IDataObject>('request:action', {
						token,
						nodeParameters,
					});
					outputs[0].push({ json: { channelId, ...result }, pairedItem: paired });
					continue;
				}

				const built = buildMessage(await readMessageInput(context, itemIndex));
				const replyTo = String(this.getNodeParameter('replyToMessageId', itemIndex, '')).trim();
				const message = outgoing(built, replyTo, channelId);

				if (type === 'confirm') {
					const fields = this.getNodeParameter(
						'additionalConfirmationFields',
						itemIndex,
						{},
					) as IDataObject;
					const timeoutMs = Math.max(Number(fields.timeout) || 60, 1) * 1000;
					const result = await requestBot<{ confirmed: boolean | null; messageId: string }>(
						'request:confirmation',
						{
							token,
							channelId,
							executionId,
							...message,
							timeoutMs,
							yesLabel: fields.yesLabel,
							noLabel: fields.noLabel,
						},
						timeoutMs + REQUEST_TIMEOUT_MS,
					);
					const output = result.confirmed === true ? 0 : result.confirmed === false ? 1 : 2;
					outputs[output].push({ json: items[itemIndex].json, pairedItem: paired });
					continue;
				}

				const sent = await requestBot<IDataObject>('request:send', {
					token,
					channelId,
					executionId,
					...message,
				});
				outputs[0].push({
					json: { channelId, messageId: sent.id, message: sent },
					pairedItem: paired,
				});
			} catch (error) {
				if (this.continueOnFail()) {
					outputs[isConfirm ? 2 : 0].push({
						json: { error: describeError(error) },
						pairedItem: { item: itemIndex },
					});
					continue;
				}
				throw new NodeOperationError(this.getNode(), describeError(error), {
					itemIndex,
					description:
						error instanceof BotRequestError || error instanceof NodeOperationError
							? (error.description ?? undefined)
							: undefined,
				});
			}
		}

		return outputs;
	}
}
