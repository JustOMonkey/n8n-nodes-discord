import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	Icon,
	INodeProperties,
} from 'n8n-workflow';

/**
 * Bot token used by the Discord Trigger and Discord Interaction nodes of this package. Its name is
 * unique on purpose: n8n credential names are global, and `discordBotApi` belongs to n8n's own
 * Discord node and `discordBotTriggerApi` to n8n-nodes-discord-trigger.
 */
export class JomDiscordBotApi implements ICredentialType {
	name = 'jomDiscordBotApi';

	displayName = 'JOM Discord Bot API';

	icon: Icon = { light: 'file:../icons/discord.svg', dark: 'file:../icons/discord.dark.svg' };

	documentationUrl = 'https://github.com/JustOMonkey/n8n-nodes-discord#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'Bot Token',
			name: 'token',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description:
				'Discord Developer Portal → your application → Bot → Reset Token. Turn on the Message Content intent there too.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bot {{$credentials.token}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://discord.com/api/v10',
			url: '/users/@me',
		},
	};
}
