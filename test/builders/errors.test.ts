import { describe, expect, it } from 'vitest';
import { buildBlocks } from '../../shared/builders/message/blocks';
import { buildEmbed } from '../../shared/builders/message/embeds';
import { buildModal } from '../../shared/builders/modal/build';

describe('builder errors say what to fix (final review)', () => {
	it('asks for the thumbnail URL of a section', () => {
		expect(() =>
			buildBlocks([
				{
					type: 'section',
					texts: ['Hello'],
					accessory: { type: 'thumbnail', url: '', spoiler: false },
				},
			]),
		).toThrow('Block 1 (Section): a thumbnail URL is required, or pick the Button accessory');
	});

	it('names the invalid property and the expected value of discord.js validation errors', () => {
		expect(() => buildEmbed({ title: 'x'.repeat(300), fields: [] }, 'Embed 1')).toThrow(
			'Embed 1: Invalid string length (expected.length <= 256)',
		);
		expect(() =>
			buildBlocks([{ type: 'mediaGallery', items: [{ url: 'not a url', spoiler: false }] }]),
		).toThrow(
			'Block 1 (Media Gallery): url: Invalid protocol for media URL. Must be http:, https:, or attachment: (expected to match a URL)',
		);
		expect(() =>
			buildModal({
				title: 'T',
				customId: 'm',
				fields: [
					{
						kind: 'radioGroup',
						label: 'Pick',
						customId: 'p',
						required: true,
						choices: [{ label: 'A', value: 'a' }],
						channelTypes: [],
					},
				],
			}),
		).toThrow('Field 1 (Radio Group): options: Invalid Array length (expected.length >= 2)');
	});
});
