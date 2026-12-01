import {
    type IExecuteFunctions,
    type INodeExecutionData,
    type INodeType,
    type INodeTypeDescription,
    NodeConnectionType,
} from 'n8n-workflow';
import { channelIdOption, runTyping } from '../typingNode';

export class DiscordStartTyping implements INodeType {
    description: INodeTypeDescription = {
        displayName: 'Discord Start Typing',
        name: 'discordStartTyping',
        group: ['discord'],
        version: 1,
        description: 'Shows "is typing…" in a Discord channel until Stop Typing or the next message the bot sends there',
        defaults: {
            name: 'Discord Start Typing',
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
        properties: [
            channelIdOption,
            {
                displayName: 'Maximum Duration (Seconds)',
                name: 'maxSeconds',
                type: 'number',
                typeOptions: {
                    minValue: 10,
                    maxValue: 900,
                },
                default: 120,
                description: 'The bot stops typing by itself after this time, if nothing stopped it before (10 to 900 seconds)',
            },
        ],
    };

    async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
        return await runTyping(this, 'typing:start');
    }
}
