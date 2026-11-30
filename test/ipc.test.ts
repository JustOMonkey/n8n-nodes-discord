import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ANSWER_EVENT, BotRequestError, getIpc, requestBot } from '../nodes/ipc';

describe('requestBot over the package IPC socket', () => {
	const ipc = getIpc();

	beforeAll(async () => {
		// A distinct socket so a running n8n on this machine is never touched.
		ipc.config.appspace = `jom-discord-test-${process.pid}.`;
		await new Promise<void>((resolve) => {
			ipc.serve(() => {
				// Answers in the reverse order of arrival: each request must still get its own answer.
				ipc.server.on('echo', (data: { requestId: string; value: string; delayMs: number }, socket) => {
					setTimeout(() => {
						ipc.server.emit(socket, ANSWER_EVENT, {
							requestId: data.requestId,
							ok: true,
							result: data.value,
						});
					}, data.delayMs);
				});
				ipc.server.on('fail', (data: { requestId: string }, socket) => {
					ipc.server.emit(socket, ANSWER_EVENT, {
						requestId: data.requestId,
						ok: false,
						error: 'Discord API error 50013: Missing Permissions',
						description: 'The bot is missing a permission in this channel',
					});
				});
				resolve();
			});
			ipc.server.start();
		});
	});

	afterAll(() => {
		ipc.disconnect('bot');
		ipc.server.stop();
	});

	it('gives every concurrent request its own answer', async () => {
		const [slow, fast] = await Promise.all([
			requestBot<string>('echo', { value: 'slow', delayMs: 200 }),
			requestBot<string>('echo', { value: 'fast', delayMs: 10 }),
		]);
		expect(slow).toBe('slow');
		expect(fast).toBe('fast');
	});

	it('rejects with the error and hint answered by the bot', async () => {
		const failure = requestBot('fail', {});
		await expect(failure).rejects.toBeInstanceOf(BotRequestError);
		await expect(failure).rejects.toMatchObject({
			message: 'Discord API error 50013: Missing Permissions',
			description: 'The bot is missing a permission in this channel',
		});
	});

	it('times out when nothing answers', async () => {
		await expect(requestBot('nobody-listens', {}, 300)).rejects.toThrow(
			'The Discord bot did not answer within 0 s',
		);
	});
});
