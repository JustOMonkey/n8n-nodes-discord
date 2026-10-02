import {
	NodeConnectionTypes,
	type IExecuteFunctions,
	type INodeExecutionData,
	type INodeType,
	type INodeTypeDescription,
	type IWebhookFunctions,
	type IWebhookResponseData,
} from 'n8n-workflow';
import { searchChannels, searchGuilds, searchMembers, searchRoles } from './listSearch';
import { RESOURCES } from './resources';
import { sendAndWaitOutputs } from './resources/message/sendAndWait/description';
import { sendAndWaitWebhook } from './resources/message/sendAndWait/webhook';
import { resourceProperties, runOperations } from './router';

// Its only webhook is the waiting webhook of Send and Wait (restartWebhook): n8n resumes it and
// never registers it with a third party, so the trigger lifecycle methods do not apply.
// eslint-disable-next-line @n8n/community-nodes/webhook-lifecycle-complete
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
		// Waiting webhook resumed by the interaction router (Message → Send and Wait).
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				responseData: '',
				path: '={{ $nodeId }}',
				restartWebhook: true,
				isFullPath: true,
			},
		],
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
			searchRoles,
			searchMembers,
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		return await runOperations(this, RESOURCES);
	}

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		return await sendAndWaitWebhook(this);
	}
}
