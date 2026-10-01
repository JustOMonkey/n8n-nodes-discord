import { describe, expect, it } from 'vitest';
import {
	DiscordConnectionError,
	describeError,
	fatalCloseError,
	loginError,
	settle,
	toConnectionError,
} from '../../shared/connection/errors';

describe('connection errors', () => {
	it('maps the unrecoverable gateway close codes', () => {
		for (const code of [4004, 4010, 4011, 4012, 4013, 4014]) {
			expect(fatalCloseError(code)?.code).toBe(`close-${code}`);
		}
		expect(fatalCloseError(4014)?.hint).toContain('Developer Portal');
		expect(fatalCloseError(1006)).toBeUndefined();
		expect(fatalCloseError(4000)).toBeUndefined();
	});

	it('maps an invalid token at login to the authentication error', () => {
		const error = loginError(
			Object.assign(new Error('An invalid token was provided.'), { code: 'TokenInvalid' }),
		);
		expect(error.code).toBe('close-4004');
	});

	it('keeps other login failures readable', () => {
		const error = loginError(new Error('getaddrinfo ENOTFOUND discord.com'));
		expect(error.code).toBe('login-failed');
		expect(error.message).toContain('ENOTFOUND');
	});

	it('wraps unknown errors and keeps connection errors as they are', () => {
		const original = new DiscordConnectionError('x', 'y', 'z');
		expect(toConnectionError(original)).toBe(original);
		expect(toConnectionError('boom')).toMatchObject({ code: 'unexpected', message: 'boom' });
		expect(describeError(new Error('a'))).toBe('a');
		expect(describeError(42)).toBe('42');
	});

	it('settles promises without throwing', async () => {
		await expect(settle(Promise.resolve(1))).resolves.toEqual({ ok: true });
		const failed = await settle(Promise.reject(new Error('nope')));
		expect(failed.ok).toBe(false);
	});
});
