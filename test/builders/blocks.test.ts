import { describe, expect, it } from 'vitest';
import { buildBlocks, countComponents } from '../../shared/builders/message/blocks';
import { buildMessage } from '../../shared/builders/message/build';
import { emptyMessageOptions, type BlockInput } from '../../shared/builders/message/types';

const text = (content: string): BlockInput => ({ type: 'text', content });

describe('buildBlocks', () => {
	it('builds every block type inside a container', () => {
		expect(
			buildBlocks([
				{
					type: 'container',
					accentColor: '#5865F2',
					spoiler: false,
					children: [
						text('## New request'),
						{
							type: 'section',
							texts: ['Requested by <@123456789012345678>'],
							accessory: {
								type: 'thumbnail',
								url: 'https://cdn.example/avatar.png',
								description: 'Avatar',
								spoiler: false,
							},
						},
						{
							type: 'mediaGallery',
							items: [{ url: 'attachment://chart.png', description: 'Chart', spoiler: false }],
						},
						{ type: 'separator', divider: true, spacing: 'small' },
						{
							type: 'buttons',
							buttons: [
								{ style: 'success', label: 'Yes', customId: 'vote:yes' },
								{ style: 'danger', label: 'No', customId: 'vote:no' },
							],
						},
						{ type: 'file', url: 'attachment://report.pdf', spoiler: false },
					],
				},
			]),
		).toEqual([
			{
				type: 17,
				accent_color: 0x5865f2,
				components: [
					{ type: 10, content: '## New request' },
					{
						type: 9,
						components: [{ type: 10, content: 'Requested by <@123456789012345678>' }],
						accessory: {
							type: 11,
							media: { url: 'https://cdn.example/avatar.png' },
							description: 'Avatar',
						},
					},
					{ type: 12, items: [{ media: { url: 'attachment://chart.png' }, description: 'Chart' }] },
					{ type: 14, divider: true, spacing: 1 },
					{
						type: 1,
						components: [
							{ type: 2, style: 3, label: 'Yes', custom_id: 'vote:yes' },
							{ type: 2, style: 4, label: 'No', custom_id: 'vote:no' },
						],
					},
					{ type: 13, file: { url: 'attachment://report.pdf' } },
				],
			},
		]);
	});

	it('keeps the order of top-level blocks and containers', () => {
		const types = buildBlocks([
			text('before'),
			{ type: 'container', spoiler: false, children: [text('inside')] },
			{ type: 'separator', divider: false, spacing: 'large' },
			{ type: 'container', spoiler: true, children: [text('second')] },
		]).map((component) => component.type);
		expect(types).toEqual([10, 17, 14, 17]);
	});

	it('puts the blocks of a container inside it and the others next to it', () => {
		const [container, after] = buildBlocks([
			{ type: 'container', spoiler: false, children: [text('a'), text('b')] },
			text('c'),
		]);
		expect(container.components).toEqual([
			{ type: 10, content: 'a' },
			{ type: 10, content: 'b' },
		]);
		expect(after).toEqual({ type: 10, content: 'c' });
	});

	it('refuses a container inside a container, saying where', () => {
		const nested = {
			type: 'container',
			spoiler: false,
			children: [{ type: 'container', spoiler: false, children: [text('x')] }],
		} as unknown as BlockInput;
		expect(() => buildBlocks([nested])).toThrow(
			'Block 1 (Container) › Block 1 (Container): a container cannot hold another container',
		);
	});

	it('locates an error of a block inside a container', () => {
		expect(() =>
			buildBlocks([
				text('ok'),
				{ type: 'container', spoiler: false, children: [text('fine'), text('  ')] },
			]),
		).toThrow('Block 2 (Container) › Block 2 (Text): the text is empty');
	});

	it('locates block errors', () => {
		expect(() =>
			buildBlocks([
				{
					type: 'section',
					texts: ['a', 'b', 'c', 'd'],
					accessory: { type: 'thumbnail', url: 'https://x.y/z.png', spoiler: false },
				},
			]),
		).toThrow('Block 1 (Section): 4 texts, between 1 and 3 required');
		expect(() =>
			buildBlocks([
				text('ok'),
				{
					type: 'mediaGallery',
					items: Array.from({ length: 11 }, () => ({ url: 'https://x.y/z.png', spoiler: false })),
				},
			]),
		).toThrow('Block 2 (Media Gallery): 11 items, between 1 and 10 required');
		expect(() =>
			buildBlocks([{ type: 'file', url: 'https://x.y/report.pdf', spoiler: false }]),
		).toThrow('Block 1 (File): use attachment://<file name> of a file uploaded with this message');
		expect(() =>
			buildBlocks([{ type: 'container', spoiler: false, children: [] }]),
		).toThrow('Block 1 (Container): the container is empty');
		expect(() => buildBlocks([])).toThrow('Blocks: add at least one block');
	});

	it('enforces the 40 components limit', () => {
		expect(() =>
			buildBlocks(Array.from({ length: 41 }, (_, index) => text(String(index)))),
		).toThrow('Blocks: 41 components, maximum 40');
	});

	it('counts nested components', () => {
		expect(
			countComponents([
				{
					type: 17,
					components: [
						{ type: 9, components: [{ type: 10 }], accessory: { type: 11 } },
						{ type: 1, components: [{ type: 2 }, { type: 2 }] },
					],
				},
			]),
		).toBe(7);
	});
});

describe('buildMessage: Components V2', () => {
	it('sets the Components V2 flag together with the other flags', () => {
		const { body, files } = buildMessage({
			mode: 'componentsV2',
			blocks: [text('Hello'), { type: 'file', url: 'attachment://a.txt', spoiler: false }],
			files: [{ name: 'a.txt', data: Buffer.from('a'), spoiler: false }],
			options: { ...emptyMessageOptions(), silent: true },
		});
		expect(body).toEqual({
			components: [
				{ type: 10, content: 'Hello' },
				{ type: 13, file: { url: 'attachment://a.txt' } },
			],
			flags: (1 << 15) | 4096,
			attachments: [{ id: 0, filename: 'a.txt' }],
		});
		expect(files).toHaveLength(1);
	});
});
