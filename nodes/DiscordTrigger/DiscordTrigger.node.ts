/*
 * Based on n8n-nodes-discord-trigger by katerlol (MIT), https://github.com/katerlol/n8n-discord-trigger.
 */
import { randomUUID } from 'node:crypto';
import {
	NodeConnectionTypes,
	NodeOperationError,
	type IDataObject,
	type ILoadOptionsFunctions,
	type INodePropertyOptions,
	type INodeType,
	type INodeTypeDescription,
	type ITriggerFunctions,
	type ITriggerResponse,
} from 'n8n-workflow';
import { parseIdList } from '../../shared/api/resolvers';
import { ensureBotStarted } from '../bot';
import {
	CREDENTIAL_NAME,
	connection,
	getChannels as getChannelsHelper,
	getGuilds as getGuildsHelper,
	getRoles as getRolesHelper,
	readCredentials,
} from '../helper';
import { connectToBot, offLater } from '../ipc';
import { options } from './DiscordTrigger.node.options';

ensureBotStarted();

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- discord.js objects serialized by the bot server
type Listener = (payload: any) => void;

const addPrefix = (obj: IDataObject, prefix: string): IDataObject =>
	Object.fromEntries(
		Object.entries(obj ?? {}).map(([key, value]) => [
			`${prefix}${key.charAt(0).toUpperCase()}${key.slice(1)}`,
			value,
		]),
	);

async function selectedGuilds(context: ILoadOptionsFunctions): Promise<string[]> {
	const guildIds = context.getNodeParameter('guildIds', []) as string[];
	if (!guildIds.length) {
		throw new NodeOperationError(
			context.getNode(),
			'Please select at least one server before choosing channels.',
		);
	}
	return guildIds;
}

export class DiscordTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Discord Trigger',
		name: 'discordTrigger',
		icon: { light: 'file:../../icons/discord.svg', dark: 'file:../../icons/discord.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["type"]}}',
		description: 'Starts the workflow on Discord messages, reactions, roles and members',
		defaults: {
			name: 'Discord Trigger',
		},
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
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

	async trigger(this: ITriggerFunctions): Promise<ITriggerResponse> {
		const credentials = readCredentials(await this.getCredentials(CREDENTIAL_NAME));
		try {
			await connection(credentials);
		} catch (error) {
			throw new NodeOperationError(
				this.getNode(),
				error instanceof Error ? error.message : String(error),
				{
					description:
						'Check the bot token, and turn on the Server Members, Presence and Message Content intents in the Discord Developer Portal → Bot.',
				},
			);
		}

		this.logger.info('Discord Trigger: the bot is logged in');

		// One id per activation: a test run of an active workflow must not replace (then remove)
		// the registration of the active trigger, though both share the node id.
		const registrationId = `${this.getNode().id}:${randomUUID()}`;
		// Every filter the bot reads, with its default: a parameter left at its default may be missing
		// from the node, and a missing type or list made the bot skip every message silently.
		const read = (name: string, fallback: unknown): unknown => this.getNodeParameter(name, fallback);
		const parameters: IDataObject = {
			type: String(read('type', 'message') || 'message'),
			guildIds: parseIdList(read('guildIds', [])),
			channelIds: parseIdList(read('channelIds', [])),
			roleIds: parseIdList(read('roleIds', [])),
			messageIds: parseIdList(read('messageIds', '')),
			pattern: String(read('pattern', 'start') || 'start'),
			value: String(read('value', '') ?? ''),
			caseSensitive: read('caseSensitive', false) === true,
			messageReferenceRequired: read('messageReferenceRequired', false) === true,
			additionalFields: (read('additionalFields', {}) ?? {}) as IDataObject,
		};
		this.logger.info(
			`Discord Trigger listening: ${String(parameters.type)} (pattern ${String(parameters.pattern)}, ${(parameters.channelIds as string[]).length || 'all'} channel(s))`,
		);

		const emitJson = (json: IDataObject | IDataObject[]): void => {
			this.emit([this.helpers.returnJsonArray(json)]);
		};
		const mine =
			(handler: Listener): Listener =>
			(payload) => {
				if (payload?.nodeId === registrationId) {
					handler(payload);
				}
			};

		const listeners: Record<string, Listener> = {
			messageCreate: mine(
				({ message, author, guild, messageReference, attachments, referenceAuthor }) => {
					const messageCreateOptions: IDataObject = {
						id: message.id,
						content: message.content,
						guildId: guild?.id,
						channelId: message.channelId,
						authorId: author.id,
						authorName: author.username,
						timestamp: message.createdTimestamp,
						listenValue: this.getNodeParameter('value', ''),
						authorIsBot: author.bot || author.system,
						referenceId: null,
						referenceContent: null,
						referenceAuthorId: null,
						referenceAuthorName: null,
						referenceTimestamp: null,
					};
					if (messageReference) {
						messageCreateOptions.referenceId = messageReference.id;
						messageCreateOptions.referenceContent = messageReference.content;
						messageCreateOptions.referenceAuthorId = referenceAuthor?.id;
						messageCreateOptions.referenceAuthorName = referenceAuthor?.username;
						messageCreateOptions.referenceTimestamp = messageReference.createdTimestamp;
					}
					if (attachments) {
						messageCreateOptions.attachments = attachments;
					}
					emitJson(messageCreateOptions);
				},
			),
			guildMemberAdd: mine(({ guildMember }) => emitJson(guildMember)),
			guildMemberRemove: mine(({ guildMember }) => emitJson(guildMember)),
			guildMemberUpdate: mine(({ oldMember, newMember, guild }) =>
				emitJson({
					...addPrefix(oldMember, 'old'),
					...addPrefix(newMember, 'new'),
					...addPrefix(guild, 'guild'),
				}),
			),
			messageReactionAdd: mine(({ messageReaction, message, user, guild }) =>
				emitJson({ ...messageReaction, ...user, channelId: message.channelId, guildId: guild?.id }),
			),
			messageReactionRemove: mine(({ messageReaction, message, user, guild }) =>
				emitJson({ ...messageReaction, ...user, channelId: message.channelId, guildId: guild?.id }),
			),
			roleCreate: mine(({ role }) => emitJson(role)),
			roleDelete: mine(({ role }) => emitJson(role)),
			roleUpdate: mine(({ oldRole, newRole }) =>
				emitJson({ ...addPrefix(oldRole, 'old'), ...addPrefix(newRole, 'new') }),
			),
		};

		const bot = await connectToBot();
		for (const [event, listener] of Object.entries(listeners)) {
			bot.on(event, listener);
		}
		const register = (): void => {
			bot.emit('triggerNodeRegistered', {
				parameters,
				token: credentials.token,
				nodeId: registrationId,
			});
		};
		// The server answers on the socket it registered: register again after a reconnection.
		bot.on('connect', register);
		register();

		return {
			closeFunction: async () => {
				// Only this trigger's listeners: the IPC connection is shared by every trigger.
				// Deferred: n8n may close a test run from inside this trigger's own emit.
				offLater(bot, 'connect', register);
				for (const [event, listener] of Object.entries(listeners)) {
					offLater(bot, event, listener);
				}
				bot.emit('triggerNodeRemoved', { nodeId: registrationId });
			},
		};
	}
}
