import { DiscordAPIError, HTTPError } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { DiscordInputError, describeDiscordError, flattenFormErrors } from '../../shared/api/errors';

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

describe('describeDiscordError', () => {
	it('explains Discord API errors with a hint', () => {
		const error = describeDiscordError(apiError(50013, 'Missing Permissions', 403));
		expect(error.message).toBe('Discord API error 50013: Missing Permissions');
		expect(error.description).toContain('missing a permission');
	});

	it('lists the invalid fields of a 50035 error', () => {
		const error = describeDiscordError(
			apiError(50035, 'Invalid Form Body', 400, {
				content: { _errors: [{ code: 'X', message: 'Must be 2000 or fewer in length.' }] },
			}),
		);
		expect(error.description).toContain('content: Must be 2000 or fewer in length.');
	});

	it('maps HTTP errors, input errors and anything else', () => {
		expect(
			describeDiscordError(
				new HTTPError(502, 'Bad Gateway', 'GET', 'https://x', { body: undefined, files: undefined }),
			).message,
		).toBe('Discord HTTP error 502: Bad Gateway');
		expect(
			describeDiscordError(new DiscordInputError('Channel must be a Discord ID', 'Copy the ID')),
		).toEqual({ message: 'Channel must be a Discord ID', description: 'Copy the ID' });
		expect(describeDiscordError('boom')).toEqual({ message: 'boom' });
	});
});
