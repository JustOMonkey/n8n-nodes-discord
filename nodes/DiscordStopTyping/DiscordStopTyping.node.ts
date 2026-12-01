import {
    type IExecuteFunctions,
    type INodeExecutionData,
    type INodeType,
    type INodeTypeDescription,
    NodeConnectionType,
} from 'n8n-workflow';
import { channelIdOption, runTyping } from '../typingNode';

export class DiscordStopTyping implements INodeType {
    description: INodeTypeDescription = {
        displayName: 'Discord Stop Typing',
        name: 'discordStopTyping',
        group: ['discord'],
        version: 1,
        description: 'Stops the "is typing…" indicator started by Discord Start Typing in a channel',
        defaults: {
            name: 'Discord Stop Typing',
        },
        icon: 'file:discord-logo.svg',
        inputs: [NodeConnectionType.Main],
        outputs: [NodeConnectionType.Main],
        credentials: [
            {
                name: 'discordBotTriggerApi',
                required: true,
            },
        ],
        properties: [channelIdOption],
    };

    async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
        return await runTyping(this, 'typing:stop');
    }
}
