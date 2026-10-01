import { describe, expect, it, vi } from 'vitest';
import { messageResource } from '../../nodes/DiscordBot/resources/message';
import type { ItemOutput, OperationDefinition } from '../../nodes/DiscordBot/types';
import { fakeContext } from '../helpers/fakeContext';
import { FakeRest, type RecordedCall } from '../helpers/fakeRest';

const operation = (value: string): OperationDefinition => {
	const found = messageResource.operations.find((candidate) => candidate.value === value);
	if (found === undefined) throw new Error(`missing ${value}`);
	return found;
};
const rl = (value: string, mode = 'id') => ({ __rl: true, mode, value });
const CHANNEL = '222222222222222222';
const WRITER_ID = '123456789012345678';

async function run(
	value: string,
	parameters: Record<string, unknown>,
	fake: FakeRest,
	helpers?: Record<string, unknown>,
) {
	const output = await operation(value).execute(
		fakeContext(parameters, { rest: fake, helpers }),
		0,
	);
	return (Array.isArray(output) ? output : [output]) as ItemOutput[];
}

/**
 * 250 messages with IDs 1000..1249. Like Discord, `before` returns the closest older messages
 * and `after` the closest newer ones, both sorted newest first.
 */
function channelHistory() {
	const ids = Array.from({ length: 250 }, (_, index) => 1000 + index);
	return (call: RecordedCall) => {
		const limit = Number(call.query?.limit ?? 50);
		const newestFirst = (list: number[]) =>
			[...list].sort((a, b) => b - a).map((id) => ({ id: String(id) }));
		if (call.query?.after) {
			const after = Number(call.query.after);
			return newestFirst(ids.filter((id) => id > after).slice(0, limit));
		}
		const before = call.query?.before ? Number(call.query.before) : Infinity;
		return newestFirst(ids.filter((id) => id < before)).slice(0, limit);
	};
}

describe('message read operations', () => {
	it('gets a message from its link and downloads its attachments', async () => {
		const fake = new FakeRest().respond('GET', `/channels/${CHANNEL}/messages/333333333333333333`, {
			id: '333333333333333333',
			attachments: [
				{ url: 'https://cdn.discordapp.com/a.png', filename: 'a.png', content_type: 'image/png' },
			],
		});
		const helpers = {
			httpRequest: vi.fn(async () => Buffer.from('png')),
			prepareBinaryData: vi.fn(async (data: Buffer, fileName?: string, mimeType?: string) => ({
				data: data.toString('base64'),
				fileName,
				mimeType,
			})),
		};
		const [item] = await run(
			'get',
			{
				message: rl(
					'https://discord.com/channels/111111111111111111/222222222222222222/333333333333333333',
					'url',
				),
				downloadAttachments: true,
			},
			fake,
			helpers,
		);
		expect(item.json.id).toBe('333333333333333333');
		expect(item.binary?.attachment_0).toMatchObject({ fileName: 'a.png', mimeType: 'image/png' });
	});

	it('pages through the latest messages', async () => {
		const fake = new FakeRest().respond('GET', `/channels/${CHANNEL}/messages`, channelHistory());
		const items = await run(
			'getMany',
			{ channel: rl(CHANNEL), returnAll: false, limit: 150, position: 'latest' },
			fake,
		);
		expect(items).toHaveLength(150);
		expect(items[0].json.id).toBe('1249');
		expect(items[149].json.id).toBe('1100');
		expect(fake.calls.map((call) => call.query)).toEqual([
			{ limit: '100' },
			{ limit: '50', before: '1150' },
		]);
	});

	it('pages forward from a message with after', async () => {
		const fake = new FakeRest().respond('GET', `/channels/${CHANNEL}/messages`, channelHistory());
		const items = await run(
			'getMany',
			{ channel: rl(CHANNEL), returnAll: true, position: 'after', referenceMessageId: '1100' },
			fake,
		);
		expect(items).toHaveLength(149);
		expect(fake.calls[0].query).toEqual({ limit: '100', after: '1100' });
		expect(fake.calls[1].query).toEqual({ limit: '100', after: '1200' });
	});

	it('gets the messages around one message in a single call', async () => {
		const fake = new FakeRest().respond('GET', `/channels/${CHANNEL}/messages`, [{ id: '1' }]);
		await run(
			'getMany',
			{ channel: rl(CHANNEL), returnAll: true, position: 'around', referenceMessageId: '1100' },
			fake,
		);
		expect(fake.calls).toEqual([
			{
				method: 'GET',
				route: `/channels/${CHANNEL}/messages`,
				query: { limit: '100', around: '1100' },
			},
		]);
	});

	it('searches a server with offsets and flattens the results', async () => {
		const fake = new FakeRest().respond(
			'GET',
			'/guilds/111111111111111111/messages/search',
			(call: RecordedCall) => {
				const offset = Number(call.query?.offset);
				const count = offset === 0 ? 25 : 5;
				return {
					total_results: 30,
					messages: Array.from({ length: count }, (_, index) => [{ id: String(offset + index) }]),
				};
			},
		);
		const items = await run(
			'search',
			{
				guild: rl('111111111111111111'),
				content: 'bug',
				authorIds: WRITER_ID,
				has: ['image'],
				returnAll: true,
			},
			fake,
		);
		expect(items).toHaveLength(30);
		expect(fake.calls.map((call) => call.query)).toEqual([
			{ content: 'bug', author_id: WRITER_ID, has: 'image', limit: '25', offset: '0' },
			{ content: 'bug', author_id: WRITER_ID, has: 'image', limit: '25', offset: '25' },
		]);
	});

	it('explains that the search index is still building', async () => {
		const fake = new FakeRest().respond('GET', '/guilds/111111111111111111/messages/search', {
			code: 110000,
			message: 'Index not yet available',
			retry_after: 2.4,
		});
		await expect(
			run(
				'search',
				{ guild: rl('111111111111111111'), content: 'x', returnAll: false, limit: 5 },
				fake,
			),
		).rejects.toThrow('Discord is still indexing the messages of this server, retry in 3 seconds');
	});
});
