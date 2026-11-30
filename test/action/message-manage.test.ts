import { describe, expect, it, vi } from 'vitest';
import { messageResource } from '../../nodes/DiscordBot/resources/message';
import type { ItemOutput, OperationDefinition } from '../../nodes/DiscordBot/types';
import { TypingLoops } from '../../shared/typing/loops';
import { fakeContext } from '../helpers/fakeContext';
import { FakeRest, type RecordedCall } from '../helpers/fakeRest';

const operation = (value: string): OperationDefinition => {
	const found = messageResource.operations.find((candidate) => candidate.value === value);
	if (found === undefined) throw new Error(`missing ${value}`);
	return found;
};
const rl = (value: string, mode = 'id') => ({ __rl: true, mode, value });
const C = '222222222222222222';
const M = '333333333333333333';
const REF = { channel: rl(C), message: rl(M) };

async function run(
	value: string,
	parameters: Record<string, unknown>,
	fake = new FakeRest(),
	files = {},
) {
	const output = await operation(value).execute(fakeContext(parameters, { rest: fake, files }), 0);
	return { fake, items: (Array.isArray(output) ? output : [output]) as ItemOutput[] };
}

const shape = (calls: RecordedCall[]) =>
	calls.map((call) => [call.method, call.route, call.body ?? null]);

describe('message management operations', () => {
	it('crossposts, pins, unpins, ends polls, types and starts threads', async () => {
		expect(shape((await run('crosspost', REF)).fake.calls)).toEqual([
			['POST', `/channels/${C}/messages/${M}/crosspost`, null],
		]);
		expect(shape((await run('pin', REF)).fake.calls)).toEqual([
			['PUT', `/channels/${C}/messages/pins/${M}`, null],
		]);
		expect(shape((await run('unpin', REF)).fake.calls)).toEqual([
			['DELETE', `/channels/${C}/messages/pins/${M}`, null],
		]);
		expect(shape((await run('endPoll', REF)).fake.calls)).toEqual([
			['POST', `/channels/${C}/polls/${M}/expire`, null],
		]);
		expect(shape((await run('sendTyping', { channel: rl(C) })).fake.calls)).toEqual([
			['POST', `/channels/${C}/typing`, null],
		]);
		expect(
			shape(
				(
					await run('startThread', {
						...REF,
						threadName: 'Discussion',
						autoArchiveMinutes: 1440,
						slowmodeSeconds: 0,
					})
				).fake.calls,
			),
		).toEqual([
			[
				'POST',
				`/channels/${C}/messages/${M}/threads`,
				{ name: 'Discussion', auto_archive_duration: 1440 },
			],
		]);
	});

	it('keeps typing until the bot sends a message in the channel', async () => {
		vi.useFakeTimers();
		try {
			const fake = new FakeRest();
			const typing = new TypingLoops();
			const context = fakeContext(
				{ channel: rl(C), keepTyping: true, maxTypingSeconds: 60 },
				{ rest: fake, typing },
			);
			expect(await operation('sendTyping').execute(context, 0)).toEqual({
				json: { success: true, channel_id: C, keep_typing: true, max_seconds: 60 },
			});
			await vi.advanceTimersByTimeAsync(16_000);
			expect(fake.calls.filter((call) => call.route === `/channels/${C}/typing`)).toHaveLength(3);
			await context.withRest(
				async (rest) => await rest.post(`/channels/${C}/messages`, { body: { content: 'ok' } }),
			);
			expect(typing.isActive(C)).toBe(false);
			await vi.advanceTimersByTimeAsync(30_000);
			expect(shape(fake.calls).slice(-1)).toEqual([
				['POST', `/channels/${C}/messages`, { content: 'ok' }],
			]);
		} finally {
			vi.useRealTimers();
		}
	});

	it('stops a Keep Typing loop on Stop Typing', async () => {
		vi.useFakeTimers();
		try {
			const typing = new TypingLoops();
			const context = fakeContext(
				{ channel: rl(C), keepTyping: true, maxTypingSeconds: 60 },
				{ typing },
			);
			await operation('sendTyping').execute(context, 0);
			expect(await operation('stopTyping').execute(context, 0)).toEqual({
				json: { success: true, channel_id: C, was_typing: true },
			});
			expect(await operation('stopTyping').execute(context, 0)).toEqual({
				json: { success: true, channel_id: C, was_typing: false },
			});
		} finally {
			vi.useRealTimers();
		}
	});

	it('pages through pinned messages with their pin date', async () => {
		const fake = new FakeRest().respond(
			'GET',
			`/channels/${C}/messages/pins`,
			(call: RecordedCall) =>
				call.query?.before === undefined
					? {
							items: Array.from({ length: 50 }, (_, index) => ({
								pinned_at: `2026-09-${String(30 - Math.floor(index / 2)).padStart(2, '0')}T00:00:${String(index % 60).padStart(2, '0')}.000Z`,
								message: { id: String(index) },
							})),
							has_more: true,
						}
					: {
							items: [{ pinned_at: '2026-01-01T00:00:00.000Z', message: { id: 'last' } }],
							has_more: false,
						},
		);
		const { items } = await run('getPins', { channel: rl(C), returnAll: true }, fake);
		expect(items).toHaveLength(51);
		expect(items[50].json).toEqual({ id: 'last', pinned_at: '2026-01-01T00:00:00.000Z' });
		expect(fake.calls[1].query?.before).toBe(String(items[49].json.pinned_at));
	});

	it('reacts and removes reactions in every mode', async () => {
		expect(
			shape((await run('react', { ...REF, emoji: '<:party:123456789012345678>' })).fake.calls),
		).toEqual([
			['PUT', `/channels/${C}/messages/${M}/reactions/party%3A123456789012345678/@me`, null],
		]);
		const removal = async (mode: string) =>
			(
				await run('removeReaction', {
					...REF,
					removeMode: mode,
					emoji: '👍',
					userId: '444444444444444444',
				})
			).fake.calls[0].route;
		const emoji = encodeURIComponent('👍');
		expect(await removal('own')).toBe(`/channels/${C}/messages/${M}/reactions/${emoji}/@me`);
		expect(await removal('user')).toBe(
			`/channels/${C}/messages/${M}/reactions/${emoji}/444444444444444444`,
		);
		expect(await removal('emoji')).toBe(`/channels/${C}/messages/${M}/reactions/${emoji}`);
		expect(await removal('all')).toBe(`/channels/${C}/messages/${M}/reactions`);
	});

	it('lists the users of a reaction page by page', async () => {
		const fake = new FakeRest().respond('GET', /\/reactions\//, (call: RecordedCall) =>
			call.query?.after === undefined
				? Array.from({ length: 100 }, (_, index) => ({ id: String(1000 + index) }))
				: [{ id: '2000' }],
		);
		const { items } = await run(
			'getReactionUsers',
			{ ...REF, emoji: '👍', burst: true, returnAll: true },
			fake,
		);
		expect(items).toHaveLength(101);
		expect(fake.calls.map((call) => call.query)).toEqual([
			{ type: '1', limit: '100' },
			{ type: '1', limit: '100', after: '1099' },
		]);
	});

	it('lists the voters of a poll answer', async () => {
		const fake = new FakeRest().respond('GET', `/channels/${C}/polls/${M}/answers/2`, {
			users: [{ id: '1' }, { id: '2' }],
		});
		const { items } = await run(
			'getPollVoters',
			{ ...REF, answerId: 2, returnAll: false, limit: 10 },
			fake,
		);
		expect(items.map((item) => item.json.id)).toEqual(['1', '2']);
	});

	it('suppresses embeds while keeping the other flags', async () => {
		const fake = new FakeRest().respond('GET', `/channels/${C}/messages/${M}`, {
			id: M,
			flags: 1 << 15,
		});
		await run('suppressEmbeds', { ...REF, suppress: true }, fake);
		expect(fake.calls[1]).toMatchObject({ method: 'PATCH', body: { flags: (1 << 15) | 4 } });
		const restore = new FakeRest().respond('GET', `/channels/${C}/messages/${M}`, {
			id: M,
			flags: 4,
		});
		await run('suppressEmbeds', { ...REF, suppress: false }, restore);
		expect(restore.calls[1]).toMatchObject({ body: { flags: 0 } });
	});

	it('removes attachments except the ones to keep', async () => {
		const fake = new FakeRest().respond('GET', `/channels/${C}/messages/${M}`, {
			id: M,
			attachments: [{ id: '555555555555555555' }, { id: '666666666666666666' }],
		});
		await run('removeAttachments', { ...REF, keepIds: '666666666666666666' }, fake);
		expect(fake.calls[1]).toMatchObject({
			method: 'PATCH',
			body: { attachments: [{ id: '666666666666666666' }] },
		});
	});

	it('sends a voice message from an OGG file', async () => {
		const { fake } = await run(
			'sendVoiceMessage',
			{ channel: rl(C), binaryProperty: 'audio', durationSeconds: 3.5, waveform: '' },
			new FakeRest(),
			{ audio: { data: Buffer.from('ogg'), fileName: 'memo.ogg', mimeType: 'audio/ogg' } },
		);
		const [call] = fake.calls;
		expect(call.route).toBe(`/channels/${C}/messages`);
		expect(call.files).toEqual([
			{ name: 'voice-message.ogg', data: Buffer.from('ogg'), contentType: 'audio/ogg' },
		]);
		expect(call.body).toEqual({
			flags: 1 << 13,
			attachments: [
				{
					id: 0,
					filename: 'voice-message.ogg',
					duration_secs: 3.5,
					waveform: Buffer.alloc(64, 128).toString('base64'),
				},
			],
		});
	});

	it('lists every message operation once', () => {
		const values = messageResource.operations.map((candidate) => candidate.value);
		expect(new Set(values).size).toBe(values.length);
		expect(values).toHaveLength(25);
	});
});
