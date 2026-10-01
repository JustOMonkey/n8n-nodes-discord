import { describe, expect, it, vi } from 'vitest';
import {
	buildTriggerItem,
	buildTriggerJson,
	downloadAttachments,
	type DownloadHelpers,
} from '../../nodes/DiscordBotTrigger/output';
import type { FilterContext } from '../../shared/events/context';
import type { NormalizedEvent } from '../../shared/events/types';

const context: FilterContext = {
	gatewayType: 'MESSAGE_UPDATE',
	guildId: 'g1',
	channelIds: ['c1', 'cat1'],
	roleIds: [],
	isBot: false,
	isWebhook: false,
	isSystem: false,
	isSelf: false,
	isDm: false,
	attachmentCount: 0,
	mentionsBot: false,
};

const update: NormalizedEvent = {
	name: 'messageUpdate',
	gatewayType: 'MESSAGE_UPDATE',
	data: { id: 'm1', content: 'new' },
	source: { id: 'm1', content: 'new' },
	old: { id: 'm1', content: 'old' },
	changes: ['content'],
};

function fakeHelpers() {
	return {
		httpRequest: vi.fn(),
		prepareBinaryData: vi.fn(async (data: Buffer, fileName?: string, mimeType?: string) => ({
			data: data.toString('base64'),
			fileName,
			mimeType: mimeType ?? 'application/octet-stream',
		})),
	};
}

describe('buildTriggerJson', () => {
	it('builds the documented shape', () => {
		expect(buildTriggerJson(update, context, false)).toEqual({
			event: 'messageUpdate',
			data: { id: 'm1', content: 'new' },
			old: { id: 'm1', content: 'old' },
			changes: ['content'],
			guild_id: 'g1',
			channel_id: 'c1',
		});
	});

	it('adds the raw packet on demand and flags partial updates', () => {
		const json = buildTriggerJson(
			{ ...update, old: null, changes: null, partial: true },
			context,
			true,
		);
		expect(json).toMatchObject({ old: null, changes: null, partial: true });
		expect(json.raw).toEqual({ t: 'MESSAGE_UPDATE', d: { id: 'm1', content: 'new' } });
	});

	it('omits what an event does not have', () => {
		const json = buildTriggerJson(
			{
				name: 'typingStart',
				gatewayType: 'TYPING_START',
				data: { user_id: 'u1' },
				source: { user_id: 'u1' },
			},
			{ ...context, guildId: undefined, channelIds: [] },
			false,
		);
		expect(json).toEqual({ event: 'typingStart', data: { user_id: 'u1' } });
	});
});

describe('attachments', () => {
	it('downloads each attachment and reports failures per file', async () => {
		const helpers = fakeHelpers();
		helpers.httpRequest
			.mockResolvedValueOnce(Buffer.from('png'))
			.mockRejectedValueOnce(new Error('404'));
		const result = await downloadAttachments(helpers as unknown as DownloadHelpers, {
			attachments: [
				{ url: 'https://cdn.discordapp.com/a.png', filename: 'a.png', content_type: 'image/png' },
				{ url: 'https://cdn.discordapp.com/b.png', filename: 'b.png' },
				{ filename: 'no-url.txt' },
			],
		});
		expect(Object.keys(result.binary)).toEqual(['attachment_0']);
		expect(result.binary.attachment_0).toMatchObject({ fileName: 'a.png', mimeType: 'image/png' });
		expect(result.errors).toEqual(['b.png: 404']);
		expect(helpers.httpRequest).toHaveBeenCalledWith(
			expect.objectContaining({ url: 'https://cdn.discordapp.com/a.png', encoding: 'arraybuffer' }),
		);
	});

	it('only downloads when asked', async () => {
		const helpers = fakeHelpers();
		const event = { ...update, data: { attachments: [{ url: 'https://x/y', filename: 'y' }] } };
		const plain = await buildTriggerItem(helpers as unknown as DownloadHelpers, event, context, {
			downloadAttachments: false,
			includeRaw: false,
		});
		expect(plain.binary).toBeUndefined();
		expect(helpers.httpRequest).not.toHaveBeenCalled();

		helpers.httpRequest.mockRejectedValueOnce(new Error('gone'));
		const failed = await buildTriggerItem(helpers as unknown as DownloadHelpers, event, context, {
			downloadAttachments: true,
			includeRaw: false,
		});
		expect(failed.binary).toBeUndefined();
		expect(failed.json.attachment_errors).toEqual(['y: gone']);
	});
});
