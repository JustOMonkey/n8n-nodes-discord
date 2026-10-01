import {
	NodeOperationError,
	type IDataObject,
	type INodeType,
	type INodeTypeDescription,
	type ITriggerFunctions,
	type ITriggerResponse,
} from 'n8n-workflow';
import type { Subscriber } from '../../shared/connection/DiscordConnection';
import { connectionNodeError, describeError } from '../../shared/connection/errors';
import { parseCredentials } from '../../shared/connection/options';
import { DiscordConnectionRegistry } from '../../shared/connection/registry';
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
		subtitle: '={{$parameter["event"]}}',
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

		const subscriber: Subscriber = {
			events: new Set([definition.name]),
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

		let unsubscribe: () => void;
		try {
			unsubscribe = await DiscordConnectionRegistry.global().subscribe(options, subscriber);
		} catch (error) {
			throw connectionNodeError(this.getNode(), error);
		}

		return {
			closeFunction: async () => {
				active = false;
				unsubscribe();
			},
		};
	}
}
