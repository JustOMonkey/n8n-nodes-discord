import { DiscordInputError } from '../../../shared/api/errors';
import type { LoadedFile } from '../../../shared/builders/params';
import type { OperationContext } from '../context';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The image type from the first bytes: Discord only accepts PNG, JPEG, GIF and WebP. */
export function sniffImageType(data: Buffer): string | undefined {
	if (data.length >= 8 && data.subarray(0, 8).equals(PNG)) return 'image/png';
	if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
		return 'image/jpeg';
	}
	const head = data.subarray(0, 6).toString('latin1');
	if (head === 'GIF87a' || head === 'GIF89a') return 'image/gif';
	if (
		data.length >= 12 &&
		data.subarray(0, 4).toString('latin1') === 'RIFF' &&
		data.subarray(8, 12).toString('latin1') === 'WEBP'
	) {
		return 'image/webp';
	}
	return undefined;
}

/**
 * An image as a data URI: a binary property name, an http(s) URL or a data URI. Empty means
 * "remove the image" (null).
 */
export async function readImage(
	context: OperationContext,
	itemIndex: number,
	value: unknown,
): Promise<string | null> {
	const raw = String(value ?? '').trim();
	if (raw === '') {
		return null;
	}
	if (raw.startsWith('data:')) {
		return raw;
	}
	const file: LoadedFile = /^https?:\/\//i.test(raw)
		? await context.downloadFile(raw)
		: await context.binaryFile(itemIndex, raw);
	const type = sniffImageType(file.data);
	if (type === undefined) {
		throw new DiscordInputError(
			`"${raw}" is not a PNG, JPEG, GIF or WebP image`,
			'Discord only accepts these formats for icons, avatars, banners and emojis',
		);
	}
	return `data:${type};base64,${file.data.toString('base64')}`;
}
