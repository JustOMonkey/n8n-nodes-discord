import { describe, expect, it, vi } from 'vitest';
import type { BuilderReadContext } from '../../shared/builders/params';
import { readMessageInput } from '../../shared/builders/message/read';

function context(parameters: Record<string, unknown>): BuilderReadContext {
	return {
		getNodeParameter: (name: string, _itemIndex: number, fallback?: unknown) =>
			name in parameters ? parameters[name] : fallback,
		binaryFile: vi.fn(async (_itemIndex: number, property: string) => ({
			data: Buffer.from(property),
			fileName: 'chart.png',
			mimeType: 'image/png',
		})),
		downloadFile: vi.fn(async () => ({ data: Buffer.from('pdf'), mimeType: 'application/pdf' })),
	};
}

describe('readMessageInput', () => {
	it('reads a classic message', async () => {
		const input = await readMessageInput(
			context({
				messageMode: 'ui',
				componentsV2: false,
				content: 'Vote',
				'embeds.embed': [
					{
						title: 'Question',
						color: '#ff0000',
						fields: { field: [{ name: 'A', value: 'B', inline: true }] },
					},
				],
				'rows.row': [
					{
						rowType: 'buttons',
						buttons: {
							button: [{ style: 'success', label: 'Yes', customId: 'vote:yes', emoji: '👍' }],
						},
					},
					{
						rowType: 'select',
						selectKind: 'channel',
						selectCustomId: 'where',
						defaultValues: '123456789012345678',
						channelTypes: [0],
					},
				],
				'poll.settings': {
					question: 'Lunch?',
					durationHours: 4,
					allowMultiselect: true,
					answers: { answer: [{ text: 'Pizza' }] },
				},
				messageOptions: {
					silent: true,
					mentionUsers: '223456789012345678',
					mentionParse: ['users'],
				},
			}),
			0,
		);
		expect(input).toEqual({
			mode: 'classic',
			content: 'Vote',
			embeds: [
				{ title: 'Question', color: '#ff0000', fields: [{ name: 'A', value: 'B', inline: true }] },
			],
			rows: [
				{
					type: 'buttons',
					buttons: [
						{ style: 'success', label: 'Yes', customId: 'vote:yes', emoji: '👍', disabled: false },
					],
				},
				{
					type: 'select',
					select: {
						kind: 'channel',
						customId: 'where',
						disabled: false,
						options: [],
						defaultValues: ['123456789012345678'],
						channelTypes: [0],
					},
				},
			],
			poll: {
				question: 'Lunch?',
				answers: [{ text: 'Pizza' }],
				durationHours: 4,
				allowMultiselect: true,
			},
			files: [],
			options: {
				tts: false,
				silent: true,
				suppressEmbeds: false,
				stickerIds: [],
				allowedMentions: {
					parse: ['users'],
					users: ['223456789012345678'],
					roles: [],
					repliedUser: true,
				},
			},
		});
	});

	it('ignores classic fields left in the parameters of a Components V2 message (Review Focus 5)', async () => {
		const input = await readMessageInput(
			context({
				messageMode: 'ui',
				componentsV2: true,
				content: 'left over',
				'embeds.embed': [{ title: 'left over' }],
				'blocks.block': [
					{
						blockType: 'container',
						accentColor: '#5865F2',
						spoiler: false,
						children: {
							block: [
								{ blockType: 'text', textContent: '## Hello' },
								{
									blockType: 'section',
									sectionText1: 'First',
									sectionText2: 'Second',
									accessoryType: 'thumbnail',
									thumbnailUrl: 'https://x.y/a.png',
								},
								{ blockType: 'separator', divider: true, spacing: 'large' },
								{
									blockType: 'mediaGallery',
									items: { item: [{ url: 'https://x.y/b.png', spoiler: true }] },
								},
							],
						},
					},
					{ blockType: 'text', textContent: 'After the container' },
				],
			}),
			0,
		);
		expect(input).toEqual({
			mode: 'componentsV2',
			blocks: [
				{
					type: 'container',
					accentColor: '#5865F2',
					spoiler: false,
					children: [
						{ type: 'text', content: '## Hello' },
						{
							type: 'section',
							texts: ['First', 'Second'],
							accessory: { type: 'thumbnail', url: 'https://x.y/a.png', spoiler: false },
						},
						{ type: 'separator', divider: true, spacing: 'large' },
						{ type: 'mediaGallery', items: [{ url: 'https://x.y/b.png', spoiler: true }] },
					],
				},
				{ type: 'text', content: 'After the container' },
			],
			files: [],
			options: { tts: false, silent: false, suppressEmbeds: false, stickerIds: [] },
		});
	});

	it('reads a JSON payload given as text or as an object', async () => {
		const fromText = await readMessageInput(
			context({ messageMode: 'json', messageJson: '{"content":"raw"}' }),
			0,
		);
		expect(fromText).toMatchObject({ mode: 'json', payload: { content: 'raw' } });
		const fromObject = await readMessageInput(
			context({ messageMode: 'json', messageJson: { content: 'obj' } }),
			0,
		);
		expect(fromObject).toMatchObject({ mode: 'json', payload: { content: 'obj' } });
		await expect(
			readMessageInput(context({ messageMode: 'json', messageJson: '{oops' }), 0),
		).rejects.toThrow(/^JSON: /);
	});

	it('loads files from binary properties and URLs', async () => {
		const input = await readMessageInput(
			context({
				messageMode: 'ui',
				content: 'Files',
				'files.file': [
					{ source: 'binary', binaryProperty: 'data', description: 'Chart', spoiler: false },
					{ source: 'url', url: 'https://example.com/docs/report.pdf?x=1', spoiler: true },
					{ source: 'binary', binaryProperty: 'other', fileName: 'renamed.png', spoiler: false },
				],
			}),
			0,
		);
		expect(input.files).toEqual([
			{
				name: 'chart.png',
				data: Buffer.from('data'),
				contentType: 'image/png',
				description: 'Chart',
				spoiler: false,
			},
			{
				name: 'report.pdf',
				data: Buffer.from('pdf'),
				contentType: 'application/pdf',
				spoiler: true,
			},
			{ name: 'renamed.png', data: Buffer.from('other'), contentType: 'image/png', spoiler: false },
		]);
	});

	it('keeps notifying the replied user unless that option is turned off (final review)', async () => {
		const input = await readMessageInput(
			context({
				messageMode: 'ui',
				content: 'Hi',
				messageOptions: { mentionRoles: '323456789012345678' },
			}),
			0,
		);
		expect(input.options.allowedMentions).toEqual({
			parse: ['users', 'roles', 'everyone'],
			users: [],
			roles: ['323456789012345678'],
			repliedUser: true,
		});
	});
});

describe('readMessageInput: containers', () => {
	const read = (blocks: unknown[]) =>
		readMessageInput(context({ messageMode: 'ui', componentsV2: true, 'blocks.block': blocks }), 0);

	it('reads an empty container as one without blocks, which building then refuses', async () => {
		expect(await read([{ blockType: 'container' }])).toMatchObject({
			blocks: [{ type: 'container', spoiler: false, children: [] }],
		});
	});

	it('refuses a container among the blocks of a container', async () => {
		await expect(
			read([{ blockType: 'container', children: { block: [{ blockType: 'container' }] } }]),
		).rejects.toThrow('a container cannot hold another container');
	});
});
