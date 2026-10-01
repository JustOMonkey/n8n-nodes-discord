import {
	NodeConnectionTypes,
	type IExecuteFunctions,
	type INodeExecutionData,
	type INodeType,
	type INodeTypeDescription,
} from 'n8n-workflow';
import { searchChannels, searchGuilds } from './listSearch';
import { RESOURCES } from './resources';
import { sendAndWaitOutputs } from './resources/message/sendAndWait/description';
import { resourceProperties, runOperations } from './router';

export class DiscordBot implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Discord Bot',
		name: 'discordBot',
		icon: { light: 'file:../../icons/discord.svg', dark: 'file:../../icons/discord.dark.svg' },
		group: ['output'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Send messages and manage a Discord bot built on discord.js',
		defaults: {
			name: 'Discord Bot',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: `={{(${sendAndWaitOutputs})($parameter)}}`,
		credentials: [
			{
				name: 'discordBotApi',
				required: true,
				displayOptions: { hide: { resource: ['utility'] } },
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [...RESOURCES]
					.sort((a, b) => a.name.localeCompare(b.name))
					.map((resource) => ({ name: resource.name, value: resource.value })),
				default: 'message',
			},
			...RESOURCES.flatMap((resource) => resourceProperties(resource)),
		],
	};

	methods = {
		listSearch: {
			searchGuilds,
			searchChannels,
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		return await runOperations(this, RESOURCES);
	}
}
