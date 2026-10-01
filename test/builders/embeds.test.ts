import { describe, expect, it } from 'vitest';
import { buildEmbed, embedLength, parseColor } from '../../shared/builders/message/embeds';

describe('parseColor', () => {
	it('accepts hex colors with or without hash and decimal numbers', () => {
		expect(parseColor('#5865F2', 'Embed')).toBe(0x5865f2);
		expect(parseColor('5865f2', 'Embed')).toBe(0x5865f2);
		expect(parseColor('16711680', 'Embed')).toBe(16711680);
		expect(() => parseColor('blurple', 'Embed 1')).toThrow('Embed 1: "blurple" is not a color');
	});
});

describe('buildEmbed', () => {
	it('maps every embed part to the API format', () => {
		expect(
			buildEmbed(
				{
					title: 'Ticket',
					description: 'Opened',
					url: 'https://example.com',
					color: '#ff0000',
					timestamp: '2026-10-01T12:00:00.000Z',
					authorName: 'Bot',
					authorUrl: 'https://example.com/bot',
					authorIconUrl: 'https://example.com/bot.png',
					footerText: 'Footer',
					footerIconUrl: 'https://example.com/f.png',
					imageUrl: 'attachment://chart.png',
					thumbnailUrl: 'https://example.com/t.png',
					fields: [{ name: 'Status', value: 'Open', inline: true }],
				},
				'Embed 1',
			),
		).toEqual({
			title: 'Ticket',
			description: 'Opened',
			url: 'https://example.com',
			color: 0xff0000,
			timestamp: '2026-10-01T12:00:00.000Z',
			author: {
				name: 'Bot',
				url: 'https://example.com/bot',
				icon_url: 'https://example.com/bot.png',
			},
			footer: { text: 'Footer', icon_url: 'https://example.com/f.png' },
			image: { url: 'attachment://chart.png' },
			thumbnail: { url: 'https://example.com/t.png' },
			fields: [{ name: 'Status', value: 'Open', inline: true }],
		});
	});

	it('rejects empty embeds and author details without a name', () => {
		expect(() => buildEmbed({ fields: [] }, 'Embed 2')).toThrow('Embed 2: the embed is empty');
		expect(() => buildEmbed({ authorUrl: 'https://x.y', fields: [] }, 'Embed 3')).toThrow(
			'Embed 3: an author needs a name',
		);
		expect(() => buildEmbed({ title: 'x', timestamp: 'yesterday', fields: [] }, 'Embed 4')).toThrow(
			'Embed 4: "yesterday" is not a valid date',
		);
	});

	it('counts the characters Discord limits to 6000 per message', () => {
		expect(
			embedLength({
				title: 'ab',
				description: 'cde',
				author: { name: 'f' },
				footer: { text: 'gh' },
				fields: [{ name: 'i', value: 'jk' }],
			}),
		).toBe(11);
	});
});
