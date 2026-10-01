import { describe, expect, it, vi } from 'vitest';
import { downloadFile } from '../../shared/builders/files';

describe('downloadFile', () => {
	it('returns the bytes and the content type of the full response', async () => {
		const httpRequest = vi.fn(async () => ({
			body: Buffer.from('pdf'),
			headers: { 'content-type': 'application/pdf; charset=binary' },
		}));
		expect(await downloadFile({ httpRequest } as never, 'https://x.y/a.pdf')).toEqual({
			data: Buffer.from('pdf'),
			mimeType: 'application/pdf',
		});
		expect(httpRequest).toHaveBeenCalledWith({
			url: 'https://x.y/a.pdf',
			encoding: 'arraybuffer',
			json: false,
			returnFullResponse: true,
		});
	});
});
