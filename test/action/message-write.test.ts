import { describe, expect, it } from 'vitest';
import { messageResource } from '../../nodes/DiscordBot/resources/message';
import type { ItemOutput, OperationDefinition } from '../../nodes/DiscordBot/types';
import { fakeContext } from '../helpers/fakeContext';
import { FakeRest } from '../helpers/fakeRest';

const operation = (value: string): OperationDefinition => {
	const found = messageResource.operations.find((candidate) => candidate.value === value);
	if (found === undefined) throw new Error(`missing ${value}`);
	return found;
};

const rl = (value: string, mode = 'id') => ({ __rl: true, mode, value });
const CHANNEL = '222222222222222222';
const MESSAGE = '333333333333333333';
const recentId = (): string => (BigInt(Date.now() - 1420070400000) << 22n).toString();
const oldId = (): string =>
	(BigInt(Date.now() - 15 * 24 * 3600 * 1000 - 1420070400000) << 22n).toString();

async function run(value: string, parameters: Record<string, unknown>, fake = new FakeRest()) {
	const output = await operation(value).execute(fakeContext(parameters, { rest: fake }), 0);
	return { fake, output: (Array.isArray(output) ? output : [output]) as ItemOutput[] };
}

describe('message write operations', () => {
	it('sends a message to a channel', async () => {
		const fake = new FakeRest().respond('POST', `/channels/${CHANNEL}/messages`, {
			id: MESSAGE,
			content: 'Hi',
		});
		const { output } = await run(
			'send',
			{ target: 'channel', channel: rl(CHANNEL), messageMode: 'ui', content: 'Hi' },
			fake,
		);
		expect(fake.calls).toEqual([
			{ method: 'POST', route: `/channels/${CHANNEL}/messages`, body: { content: 'Hi' } },
		]);
		expect(output[0].json).toEqual({ id: MESSAGE, content: 'Hi' });
	});

	it('opens a DM channel to message a user', async () => {
		const fake = new FakeRest().respond('POST', '/users/@me/channels', {
			id: '444444444444444444',
		});
		await run(
			'send',
			{ target: 'user', userId: '<@123456789012345678>', messageMode: 'ui', content: 'Hi' },
			fake,
		);
		expect(fake.calls.map((call) => [call.method, call.route, call.body])).toEqual([
			['POST', '/users/@me/channels', { recipient_id: '123456789012345678' }],
			['POST', '/channels/444444444444444444/messages', { content: 'Hi' }],
		]);
	});

	it('uploads files with the message', async () => {
		const fake = new FakeRest();
		const context = fakeContext(
			{
				target: 'channel',
				channel: rl(CHANNEL),
				messageMode: 'ui',
				content: 'Report',
				'files.file': [{ source: 'binary', binaryProperty: 'data', spoiler: false }],
			},
			{
				rest: fake,
				files: {
					data: { data: Buffer.from('pdf'), fileName: 'report.pdf', mimeType: 'application/pdf' },
				},
			},
		);
		await operation('send').execute(context, 0);
		expect(fake.calls[0].files).toEqual([
			{ name: 'report.pdf', data: Buffer.from('pdf'), contentType: 'application/pdf' },
		]);
		expect(fake.calls[0].body).toEqual({
			content: 'Report',
			attachments: [{ id: 0, filename: 'report.pdf' }],
		});
	});

	it('replies to a message', async () => {
		const { fake } = await run('reply', {
			channel: rl(CHANNEL),
			message: rl(MESSAGE),
			messageMode: 'ui',
			content: 'Answer',
			failIfNotExists: false,
		});
		expect(fake.calls[0].body).toEqual({
			content: 'Answer',
			message_reference: { message_id: MESSAGE, channel_id: CHANNEL, fail_if_not_exists: false },
		});
	});

	it('forwards a message to another channel', async () => {
		const { fake } = await run('forward', {
			channel: rl(CHANNEL),
			message: rl(MESSAGE),
			targetChannel: rl('555555555555555555'),
		});
		expect(fake.calls).toEqual([
			{
				method: 'POST',
				route: '/channels/555555555555555555/messages',
				body: { message_reference: { type: 1, message_id: MESSAGE, channel_id: CHANNEL } },
			},
		]);
	});

	it('edits a message and keeps its attachments', async () => {
		const fake = new FakeRest().respond('GET', `/channels/${CHANNEL}/messages/${MESSAGE}`, {
			id: MESSAGE,
			attachments: [{ id: '777777777777777777', filename: 'old.png' }],
		});
		const context = fakeContext(
			{
				channel: rl(CHANNEL),
				message: rl(MESSAGE),
				messageMode: 'ui',
				content: 'Edited',
				keepAttachments: true,
				'files.file': [{ source: 'binary', binaryProperty: 'data', spoiler: false }],
			},
			{ rest: fake, files: { data: { data: Buffer.from('n'), fileName: 'new.png' } } },
		);
		await operation('edit').execute(context, 0);
		expect(fake.calls[1]).toMatchObject({
			method: 'PATCH',
			route: `/channels/${CHANNEL}/messages/${MESSAGE}`,
			body: {
				content: 'Edited',
				attachments: [{ id: '777777777777777777' }, { id: 0, filename: 'new.png' }],
			},
		});
	});

	it('deletes a message', async () => {
		const { fake, output } = await run('delete', { channel: rl(CHANNEL), message: rl(MESSAGE) });
		expect(fake.calls).toEqual([
			{ method: 'DELETE', route: `/channels/${CHANNEL}/messages/${MESSAGE}` },
		]);
		expect(output[0].json).toEqual({ success: true, id: MESSAGE });
	});

	it('bulk deletes recent messages and deletes a single one directly (Review Focus 3)', async () => {
		const [a, b] = [recentId(), (BigInt(recentId()) + 1n).toString()];
		const many = await run('deleteMany', { channel: rl(CHANNEL), messageIds: `${a}, ${b}` });
		expect(many.fake.calls).toEqual([
			{
				method: 'POST',
				route: `/channels/${CHANNEL}/messages/bulk-delete`,
				body: { messages: [a, b] },
			},
		]);
		expect(many.output[0].json).toEqual({ success: true, channel_id: CHANNEL, deleted: [a, b] });
		const single = await run('deleteMany', { channel: rl(CHANNEL), messageIds: a });
		expect(single.fake.calls).toEqual([
			{ method: 'DELETE', route: `/channels/${CHANNEL}/messages/${a}` },
		]);
		const old = oldId();
		await expect(
			run('deleteMany', { channel: rl(CHANNEL), messageIds: `${a}, ${old}` }),
		).rejects.toThrow(`Messages older than 14 days cannot be bulk deleted: ${old}`);
		const tooMany = Array.from({ length: 101 }, (_, index) =>
			(BigInt(a) + BigInt(index)).toString(),
		).join(',');
		await expect(run('deleteMany', { channel: rl(CHANNEL), messageIds: tooMany })).rejects.toThrow(
			'Delete Many accepts at most 100 message IDs, got 101',
		);
	});
});
