import { DiscordAPIError, HTTPError } from 'discord.js';
import { NodeApiError, NodeOperationError, type INode } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';
import { DiscordInputError, flattenFormErrors, toNodeError } from '../../shared/api/errors';
import { DiscordConnectionError } from '../../shared/connection/errors';

const node: INode = {
	id: 'n1',
	name: 'Discord Bot',
	type: '@justonemonkey/n8n-nodes-discord.discordBot',
	typeVersion: 1,
	position: [0, 0],
	parameters: {},
};

function apiError(code: number, message: string, status: number, errors?: object): DiscordAPIError {
	return new DiscordAPIError(
		{ code, message, ...(errors ? { errors } : {}) },
		code,
		status,
		'POST',
		'https://discord.com/api/v10/channels/1/messages',
		{ body: undefined, files: undefined },
	);
}

describe('flattenFormErrors (Review Focus 4)', () => {
	it('lists every invalid field with its path', () => {
		expect(
			flattenFormErrors({
				embeds: {
					'0': {
						fields: {
							'2': {
								value: {
									_errors: [{ code: 'BASE_TYPE_REQUIRED', message: 'This field is required' }],
								},
							},
						},
					},
				},
				content: {
					_errors: [{ code: 'BASE_TYPE_MAX_LENGTH', message: 'Must be 2000 or fewer in length.' }],
				},
			}),
		).toEqual([
			'embeds.0.fields.2.value: This field is required',
			'content: Must be 2000 or fewer in length.',
		]);
	});
});

describe('toNodeError', () => {
	it('explains Discord API errors with a hint and the HTTP status', () => {
		const error = toNodeError(node, apiError(50013, 'Missing Permissions', 403), 2);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('50013');
		expect(error.description).toContain('missing a permission');
		expect((error as NodeApiError).httpCode).toBe('403');
	});

	it('lists the invalid fields of a 50035 error', () => {
		const error = toNodeError(
			node,
			apiError(50035, 'Invalid Form Body', 400, {
				content: { _errors: [{ code: 'X', message: 'Must be 2000 or fewer in length.' }] },
			}),
			0,
		);
		expect(error.description).toContain('content: Must be 2000 or fewer in length.');
	});

	it('maps HTTP errors, input errors, connection errors and anything else', () => {
		expect(
			toNodeError(
				node,
				new HTTPError(502, 'Bad Gateway', 'GET', 'https://x', {
					body: undefined,
					files: undefined,
				}),
				0,
			),
		).toBeInstanceOf(NodeApiError);
		const input = toNodeError(
			node,
			new DiscordInputError('Channel must be a Discord ID', 'Copy the ID'),
			1,
		);
		expect(input).toBeInstanceOf(NodeOperationError);
		expect(input.message).toBe('Channel must be a Discord ID');
		expect(input.description).toBe('Copy the ID');
		const connection = toNodeError(
			node,
			new DiscordConnectionError('Discord rejected the bot token', 'close-4004', 'Reset it'),
			0,
		);
		expect(connection.description).toBe('Reset it');
		expect(toNodeError(node, 'boom', 0).message).toBe('boom');
	});
});
