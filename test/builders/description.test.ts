import type { INodeProperties } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';
import { messageProperties } from '../../shared/builders/message/description';

const show = { resource: ['message'], operation: ['send'] };

describe('messageProperties', () => {
	const properties = messageProperties(show);
	const byName = (name: string): INodeProperties | undefined =>
		properties.find((property) => property.name === name);

	it('declares the builder parameters once', () => {
		expect(properties.map((property) => property.name)).toEqual([
			'messageMode',
			'componentsV2',
			'content',
			'embeds',
			'rows',
			'poll',
			'blocks',
			'messageJson',
			'files',
			'messageOptions',
		]);
	});

	it('shows every parameter only for the given operations', () => {
		for (const property of properties) {
			expect(property.displayOptions?.show).toMatchObject(show);
		}
	});

	it('hides the classic fields in Components V2 mode and the UI fields in JSON mode', () => {
		expect(byName('content')?.displayOptions?.show).toMatchObject({
			messageMode: ['ui'],
			componentsV2: [false],
		});
		expect(byName('blocks')?.displayOptions?.show).toMatchObject({
			messageMode: ['ui'],
			componentsV2: [true],
		});
		expect(byName('messageJson')?.displayOptions?.show).toMatchObject({ messageMode: ['json'] });
	});

	it('offers every block type', () => {
		const block = (byName('blocks')?.options ?? [])[0] as { values: INodeProperties[] };
		const blockType = block.values.find((value) => value.name === 'blockType');
		expect(
			(blockType?.options ?? []).map((option) => ('value' in option ? option.value : '')),
		).toEqual([
			'buttons',
			'container',
			'endContainer',
			'file',
			'mediaGallery',
			'section',
			'select',
			'separator',
			'text',
		]);
	});
});
