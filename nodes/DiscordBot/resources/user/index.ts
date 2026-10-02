import { Routes } from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { readId } from '../../locators';
import { restOperation } from '../../rest/operation';
import type { ResourceDefinition } from '../../types';

const USER_ID: INodeProperties = {
	displayName: 'User ID',
	name: 'userId',
	type: 'string',
	required: true,
	default: '',
	description: 'The user ID, or a mention such as &lt;@123…&gt;',
};

const get = restOperation({
	value: 'get',
	name: 'Get',
	action: 'Get a user',
	description: 'Get the public profile of a user',
	properties: [USER_ID],
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.user(readId(context, itemIndex, 'userId', 'User')),
	}),
});

const getCurrent = restOperation({
	value: 'getCurrent',
	name: 'Get Current',
	action: 'Get the bot user',
	description: 'Get the user of the bot itself',
	request: () => ({ method: 'GET', route: Routes.user() }),
});

const createDm = restOperation({
	value: 'createDm',
	name: 'Create DM',
	action: 'Open a direct message channel',
	description:
		'Open (or find) the direct message channel with a user; send into it with Message → Send',
	properties: [USER_ID],
	request: (context, itemIndex) => ({
		method: 'POST',
		route: Routes.userChannels(),
		body: { recipient_id: readId(context, itemIndex, 'userId', 'User') },
	}),
});

export const userResource: ResourceDefinition = {
	value: 'user',
	name: 'User',
	defaultOperation: 'get',
	operations: [get, getCurrent, createDm],
};
