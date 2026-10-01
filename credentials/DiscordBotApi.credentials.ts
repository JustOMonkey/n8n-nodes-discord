import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class DiscordBotApi implements ICredentialType {
	name = 'discordBotApi';

	displayName = 'Discord Bot API';

	icon: Icon = { light: 'file:../icons/discord.svg', dark: 'file:../icons/discord.dark.svg' };

	documentationUrl = 'https://github.com/JustOMonkey/n8n-nodes-discord#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'Bot Token',
			name: 'botToken',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description: 'Discord Developer Portal → your application → Bot → Reset Token',
		},
		{
			displayName:
				'Privileged intents must also be enabled in the Discord Developer Portal (Bot → Privileged Gateway Intents), otherwise Discord refuses the connection',
			name: 'intentsNotice',
			type: 'notice',
			default: '',
		},
		{
			displayName: 'Server Members Intent',
			name: 'intentGuildMembers',
			type: 'boolean',
			default: false,
			description: 'Whether to receive member join, leave and update events',
		},
		{
			displayName: 'Presence Intent',
			name: 'intentGuildPresences',
			type: 'boolean',
			default: false,
			description: 'Whether to receive status and activity updates of members',
		},
		{
			displayName: 'Message Content Intent',
			name: 'intentMessageContent',
			type: 'boolean',
			default: false,
			description:
				'Whether to receive the content, embeds, attachments and components of server messages',
		},
		{
			displayName: 'Initial Status',
			name: 'presenceStatus',
			type: 'options',
			options: [
				{ name: 'Do Not Disturb', value: 'dnd' },
				{ name: 'Idle', value: 'idle' },
				{ name: 'Invisible', value: 'invisible' },
				{ name: 'Online', value: 'online' },
			],
			default: 'online',
		},
		{
			displayName: 'Initial Activity Type',
			name: 'activityType',
			type: 'options',
			options: [
				{ name: 'Competing', value: 'competing' },
				{ name: 'Custom Status', value: 'custom' },
				{ name: 'Listening', value: 'listening' },
				{ name: 'None', value: 'none' },
				{ name: 'Playing', value: 'playing' },
				{ name: 'Streaming', value: 'streaming' },
				{ name: 'Watching', value: 'watching' },
			],
			default: 'none',
		},
		{
			displayName: 'Initial Activity Text',
			name: 'activityName',
			type: 'string',
			default: '',
			displayOptions: { hide: { activityType: ['none'] } },
		},
		{
			displayName: 'Stream URL',
			name: 'activityUrl',
			type: 'string',
			default: '',
			placeholder: 'https://twitch.tv/your-channel',
			displayOptions: { show: { activityType: ['streaming'] } },
		},
		{
			displayName: 'Message Cache Size',
			name: 'messageCacheSize',
			type: 'number',
			typeOptions: { minValue: 0 },
			default: 100,
			description:
				'Messages kept per channel so that edit and delete events include the previous version',
		},
		{
			displayName: 'Message Cache Lifetime (Seconds)',
			name: 'messageCacheLifetime',
			type: 'number',
			typeOptions: { minValue: 0 },
			default: 3600,
			description: 'How long a cached message is kept; 0 keeps it until evicted by the size limit',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bot {{$credentials.botToken}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://discord.com/api/v10',
			url: '/users/@me',
			method: 'GET',
		},
	};
}
