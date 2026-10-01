import { describe, expect, it } from 'vitest';
import { buildMessage } from '../../shared/builders/message/build';
import { emptyMessageOptions, type MessageInput } from '../../shared/builders/message/types';

const classic = (overrides: Partial<Extract<MessageInput, { mode: 'classic' }>>): MessageInput => ({
	mode: 'classic',
	embeds: [],
	rows: [],
	files: [],
	options: emptyMessageOptions(),
	...overrides,
});

describe('buildMessage: classic', () => {
	it('builds content, embeds, rows and a poll', () => {
		const { body, files } = buildMessage(
			classic({
				content: 'Vote now',
				embeds: [{ title: 'Question', fields: [] }],
				rows: [
					{
						type: 'buttons',
						buttons: [
							{ style: 'success', label: 'Yes', customId: 'vote:yes' },
							{ style: 'danger', label: 'No', customId: 'vote:no' },
						],
					},
				],
				poll: {
					question: 'Lunch?',
					answers: [{ text: 'Pizza', emoji: '🍕' }, { text: 'Sushi' }],
					durationHours: 24,
					allowMultiselect: false,
				},
			}),
		);
		expect(files).toEqual([]);
		expect(body).toEqual({
			content: 'Vote now',
			embeds: [{ title: 'Question' }],
			components: [
				{
					type: 1,
					components: [
						{ type: 2, style: 3, label: 'Yes', custom_id: 'vote:yes' },
						{ type: 2, style: 4, label: 'No', custom_id: 'vote:no' },
					],
				},
			],
			poll: {
				question: { text: 'Lunch?' },
				answers: [
					{ poll_media: { text: 'Pizza', emoji: { name: '🍕' } } },
					{ poll_media: { text: 'Sushi' } },
				],
				duration: 24,
				allow_multiselect: false,
				layout_type: 1,
			},
		});
	});

	it('enforces the message limits', () => {
		expect(() => buildMessage(classic({ content: 'x'.repeat(2001) }))).toThrow(
			'Content: 2001 characters, maximum 2000',
		);
		expect(() =>
			buildMessage(
				classic({ embeds: Array.from({ length: 11 }, () => ({ title: 't', fields: [] })) }),
			),
		).toThrow('Embeds: 11 embeds, maximum 10');
		expect(() =>
			buildMessage(
				classic({
					embeds: [
						{ description: 'x'.repeat(4096), fields: [] },
						{ description: 'y'.repeat(2000), fields: [] },
					],
				}),
			),
		).toThrow('Embeds: 6096 characters in total, maximum 6000');
		const row = {
			type: 'buttons' as const,
			buttons: [{ style: 'primary' as const, label: 'a', customId: 'a' }],
		};
		expect(() => buildMessage(classic({ rows: Array.from({ length: 6 }, () => row) }))).toThrow(
			'Rows: 6 rows, maximum 5',
		);
	});

	it('applies the message options', () => {
		const { body } = buildMessage(
			classic({
				content: 'hi',
				options: {
					tts: true,
					silent: true,
					suppressEmbeds: true,
					allowedMentions: {
						parse: ['users', 'roles'],
						users: ['123456789012345678'],
						roles: [],
						repliedUser: false,
					},
					stickerIds: ['223456789012345678'],
					nonce: 'order-42',
				},
			}),
		);
		expect(body).toEqual({
			content: 'hi',
			tts: true,
			flags: 4 | 4096,
			allowed_mentions: {
				parse: ['roles'],
				users: ['123456789012345678'],
				roles: [],
				replied_user: false,
			},
			sticker_ids: ['223456789012345678'],
			nonce: 'order-42',
			enforce_nonce: true,
		});
		expect(() =>
			buildMessage(
				classic({
					content: 'x',
					options: { ...emptyMessageOptions(), stickerIds: ['1', '2', '3', '4'] },
				}),
			),
		).toThrow('Stickers: 4 stickers, maximum 3');
	});

	it('attaches files with descriptions and spoilers', () => {
		const { body, files } = buildMessage(
			classic({
				content: 'Report',
				files: [
					{
						name: 'chart.png',
						data: Buffer.from('png'),
						contentType: 'image/png',
						description: 'Chart',
						spoiler: false,
					},
					{ name: 'secret.txt', data: Buffer.from('txt'), spoiler: true },
				],
			}),
		);
		expect(body.attachments).toEqual([
			{ id: 0, filename: 'chart.png', description: 'Chart' },
			{ id: 1, filename: 'SPOILER_secret.txt' },
		]);
		expect(files).toEqual([
			{ name: 'chart.png', data: Buffer.from('png'), contentType: 'image/png' },
			{ name: 'SPOILER_secret.txt', data: Buffer.from('txt') },
		]);
	});
});

describe('buildMessage: json', () => {
	it('sends the payload as is, plus files and options', () => {
		const { body, files } = buildMessage({
			mode: 'json',
			payload: { content: 'raw', attachments: [{ id: '999999999999999999' }] },
			files: [{ name: 'a.txt', data: Buffer.from('a'), spoiler: false }],
			options: { ...emptyMessageOptions(), silent: true },
		});
		expect(body).toEqual({
			content: 'raw',
			flags: 4096,
			attachments: [{ id: '999999999999999999' }, { id: 0, filename: 'a.txt' }],
		});
		expect(files).toHaveLength(1);
	});
});
