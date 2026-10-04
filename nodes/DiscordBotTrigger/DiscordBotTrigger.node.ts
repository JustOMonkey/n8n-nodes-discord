import {
	NodeOperationError,
	type IDataObject,
	type INodeExecutionData,
	type INodeType,
	type INodeTypeDescription,
	type ITriggerFunctions,
	type ITriggerResponse,
} from 'n8n-workflow';
import { DiscordInputError, toNodeError } from '../../shared/api/errors';
import type { InteractionClaim } from '../../shared/interactions/router';
import { createCommandClaim, readCommandSettings, type CommandSettings } from './commands';
import {
	createClaim,
	outputsWith,
	readInteractionSettings,
	type InteractionSettings,
} from './interactions';
import {
	claimCommand,
	commandKeys,
	registerCommand,
	unregisterCommands,
	type RegisteredCommand,
} from '../../shared/commands/register';
import { connectionKey, parseCredentials } from '../../shared/connection/options';
import { isCommandEvent, isInteractionEvent } from '../../shared/interactions/payload';
import type { Subscriber } from '../../shared/connection/DiscordConnection';
import { connectionNodeError, describeError } from '../../shared/connection/errors';
import { DiscordConnectionRegistry } from '../../shared/connection/registry';
import { fallbackWaitingBaseUrl } from '../../shared/sendAndWait/codec';
import { getEventDefinition } from '../../shared/events/catalog';
import { matchesFilters, parseFilters, type TriggerFilters } from '../../shared/events/filters';
import { interactionOutputs, triggerProperties } from './description';
import { buildTriggerItem } from './output';

export class DiscordBotTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Discord Bot Trigger',
		name: 'discordBotTrigger',
		icon: { light: 'file:../../icons/discord.svg', dark: 'file:../../icons/discord.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["category"]}}: {{$parameter["event"]}}',
		description: 'Listen to Discord gateway events through one shared bot connection',
		defaults: {
			name: 'Discord Bot Trigger',
		},
		inputs: [],
		outputs: `={{(${interactionOutputs})($parameter)}}`,
		credentials: [
			{
				name: 'discordBotApi',
				required: true,
			},
		],
		properties: triggerProperties,
	};

	async trigger(this: ITriggerFunctions): Promise<ITriggerResponse> {
		const eventName = this.getNodeParameter('event') as string;
		const definition = getEventDefinition(eventName);
		if (definition === undefined) {
			throw new NodeOperationError(this.getNode(), `Unknown Discord event "${eventName}"`);
		}
		const options = parseCredentials(
			await this.getCredentials('discordBotApi'),
			this.getNode().credentials?.discordBotApi?.id ?? undefined,
		);
		const settings = this.getNodeParameter('options', {}) as IDataObject;
		const rawFilters = this.getNodeParameter('filters', {}) as IDataObject;

		let filters: TriggerFilters;
		try {
			filters = parseFilters(rawFilters, definition.filters, settings.ignoreSelf !== false);
		} catch (error) {
			throw new NodeOperationError(
				this.getNode(),
				`Invalid content filter: ${describeError(error)}`,
				{
					description: 'Fix the regular expression in Filters → Content.',
				},
			);
		}

		const itemOptions = {
			downloadAttachments: settings.downloadAttachments === true,
			includeRaw: settings.includeRaw === true,
		};

		// Cleared by closeFunction so items still being built (attachment downloads) are dropped.
		let active = true;
		const reportFailure = (error: unknown): void =>
			this.saveFailedExecution(new NodeOperationError(this.getNode(), describeError(error)));

		let interactions: InteractionClaim | undefined;
		let command: CommandSettings | undefined;
		if (isInteractionEvent(definition.name)) {
			let interactionSettings: InteractionSettings;
			try {
				if (isCommandEvent(definition.name)) {
					command = readCommandSettings(this, definition.name);
				}
				interactionSettings = await readInteractionSettings(this, definition.name, settings);
			} catch (error) {
				throw new NodeOperationError(this.getNode(), describeError(error), {
					description: error instanceof DiscordInputError ? error.hint : undefined,
				});
			}
			const outputCount =
				interactionSettings.routes.outputCount + (command?.autocompleteOutput ? 1 : 0);
			const claimOptions = {
				settings: interactionSettings,
				testMode: this.getMode() === 'manual',
				scope: parseFilters(rawFilters, ['guild', 'channel', 'scope'], false),
				permissions: parseFilters(rawFilters, ['user', 'role'], false),
				emit: (output: number, item: INodeExecutionData) => {
					if (!active) {
						return;
					}
					try {
						this.emit(outputsWith(output, outputCount, item));
					} catch (error) {
						reportFailure(error);
					}
				},
			};
			interactions =
				command === undefined
					? createClaim(claimOptions)
					: createCommandClaim({ ...claimOptions, command });
		}

		// Registered before subscribing: a refused definition fails the activation and leaves no
		// gateway subscription or claim behind.
		let registered: RegisteredCommand[] = [];
		let releaseCommand: (() => void) | undefined;
		// Never delete from a test run or a command another active trigger also registers.
		let mayDelete = false;
		const registry = DiscordConnectionRegistry.global();
		const built = command?.built;
		if (command !== undefined && built !== undefined) {
			let failure: unknown;
			try {
				registered = await registry.withRest(
					options,
					async (rest) => await registerCommand(rest, built.body, command.guildIds),
				);
			} catch (error) {
				failure = error;
			}
			if (failure !== undefined) {
				throw toNodeError(this.getNode(), failure, 0);
			}
			// The test run of a command that is already active is not a duplicate.
			if (this.getMode() !== 'manual') {
				const claim = claimCommand(
					commandKeys(connectionKey(options.token), built.body, command.guildIds),
				);
				releaseCommand = claim.release;
					mayDelete = !claim.duplicate;
				if (claim.duplicate) {
					this.logger.warn(
						`Another active Discord Bot Trigger registers the same command "${command.name}"; only one of them receives its interactions`,
					);
				}
			}
		}

		const subscriber: Subscriber = {
			events: new Set([definition.name]),
			...(interactions ? { interactions } : {}),
			onEvent: (event, context) => {
				if (!matchesFilters(context, filters)) {
					return;
				}
				void buildTriggerItem(this.helpers, event, context, itemOptions).then((item) => {
					if (!active) {
						return;
					}
					try {
						this.emit([[item]]);
					} catch (error) {
						reportFailure(error);
					}
				}, reportFailure);
			},
			onFatalError: (error) =>
				this.emitError(
					new NodeOperationError(this.getNode(), error.message, { description: error.hint }),
				),
		};

		// Send and Wait clicks resume executions through the waiting webhook of this instance.
		DiscordConnectionRegistry.global().waits.setWaitingBaseUrl(
			fallbackWaitingBaseUrl(this.getInstanceBaseUrl()),
			false,
		);

		let unsubscribe: () => void = () => undefined;
		let subscribeFailure: unknown;
		try {
			unsubscribe = await registry.subscribe(options, subscriber);
		} catch (error) {
			subscribeFailure = error;
		}
		if (subscribeFailure !== undefined) {
			releaseCommand?.();
			throw connectionNodeError(this.getNode(), subscribeFailure);
		}

		return {
			closeFunction: async () => {
				active = false;
				unsubscribe();
				releaseCommand?.();
				if (mayDelete && command?.deleteOnDeactivate === true && registered.length > 0) {
					try {
						await registry.withRest(
							options,
							async (rest) => await unregisterCommands(rest, registered),
						);
					} catch (error) {
						this.logger.warn(
							`Could not delete the command "${command.name}" on deactivation: ${describeError(error)}`,
						);
					}
				}
			},
		};
	}
}
