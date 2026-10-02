import { describe, expect, it } from 'vitest';
import { readImage, sniffImageType } from '../../nodes/DiscordBot/rest/images';
import { fakeContext } from '../helpers/fakeContext';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const GIF = Buffer.from('GIF89a......');
const WEBP = Buffer.from('RIFF....WEBPVP8 ');
const PDF = Buffer.from('%PDF-1.7');

describe('sniffImageType', () => {
	it('recognises the four formats Discord accepts by their content', () => {
		expect(sniffImageType(PNG)).toBe('image/png');
		expect(sniffImageType(JPEG)).toBe('image/jpeg');
		expect(sniffImageType(GIF)).toBe('image/gif');
		expect(sniffImageType(WEBP)).toBe('image/webp');
		expect(sniffImageType(PDF)).toBeUndefined();
	});
});

describe('readImage', () => {
	it('clears the image when the value is empty', async () => {
		expect(await readImage(fakeContext({}), 0, '  ')).toBeNull();
	});

	it('keeps a data URI as it is', async () => {
		expect(await readImage(fakeContext({}), 0, 'data:image/png;base64,AAAA')).toBe(
			'data:image/png;base64,AAAA',
		);
	});

	it('reads a binary property and ignores a wrong mime type', async () => {
		const context = fakeContext({}, { files: { picture: { data: PNG, mimeType: 'text/plain' } } });
		expect(await readImage(context, 0, 'picture')).toBe(
			`data:image/png;base64,${PNG.toString('base64')}`,
		);
	});

	it('downloads an http(s) URL', async () => {
		const context = fakeContext({});
		(context.downloadFile as unknown as { mockResolvedValue(value: unknown): void }).mockResolvedValue({
			data: JPEG,
		});
		expect(await readImage(context, 0, 'https://example.com/a.jpg')).toBe(
			`data:image/jpeg;base64,${JPEG.toString('base64')}`,
		);
	});

	it('refuses a data URI that is not an image', async () => {
		await expect(readImage(fakeContext({}), 0, 'data:text/html;base64,PGI+')).rejects.toThrow(
			/data URI/,
		);
	});

	it('refuses a file over 10 MiB before encoding it', async () => {
		const big = Buffer.concat([PNG, Buffer.alloc(10 * 1024 * 1024)]);
		const context = fakeContext({}, { files: { huge: { data: big } } });
		await expect(readImage(context, 0, 'huge')).rejects.toThrow(/too large/);
	});

	it('refuses a file that is not a PNG, JPEG, GIF or WebP image', async () => {
		const context = fakeContext({}, { files: { doc: { data: PDF } } });
		await expect(readImage(context, 0, 'doc')).rejects.toThrow(/PNG, JPEG, GIF or WebP/);
	});
});
