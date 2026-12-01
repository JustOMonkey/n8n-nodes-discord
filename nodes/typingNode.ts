import {
    type IExecuteFunctions,
    type INodeExecutionData,
    type INodeProperties,
    NodeOperationError,
} from 'n8n-workflow';
import { botRequest, connection, ICredentials } from './helper';

export const channelIdOption: INodeProperties = {
    displayName: 'Channel ID',
    name: 'channelId',
    type: 'string',
    required: true,
    default: '={{ $json.channelId }}',
    description: 'The channel (server channel, thread or direct message) where the bot types. The Discord Trigger gives it as channelId.',
};

/** Runs typing:start or typing:stop for every item, and passes the items through with the result. */
export async function runTyping(
    context: IExecuteFunctions,
    type: 'typing:start' | 'typing:stop',
): Promise<INodeExecutionData[][]> {
    const credentials = (await context.getCredentials('discordBotTriggerApi')) as unknown as ICredentials;
    await connection(credentials).catch((error) => {
        throw new NodeOperationError(context.getNode(), `The Discord bot could not log in: ${error}`);
    });

    const items = context.getInputData();
    const returnData: INodeExecutionData[] = [];

    for (let itemIndex = 0; itemIndex < items.length; itemIndex++) {
        try {
            const channelId = `${context.getNodeParameter('channelId', itemIndex, '')}`.trim();
            if (!channelId) throw new Error('No channel ID given');

            const payload: Record<string, unknown> = { token: credentials.token, channelId };
            if (type === 'typing:start') payload.maxSeconds = context.getNodeParameter('maxSeconds', itemIndex, 120);

            const result = await botRequest(type, payload);
            returnData.push({ json: { ...items[itemIndex].json, typing: result }, pairedItem: { item: itemIndex } });
        } catch (error) {
            if (!context.continueOnFail()) throw new NodeOperationError(context.getNode(), error as Error, { itemIndex });
            returnData.push({ json: { ...items[itemIndex].json, error: (error as Error).message }, pairedItem: { item: itemIndex } });
        }
    }

    return [returnData];
}
