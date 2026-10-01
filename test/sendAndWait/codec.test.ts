import { describe, expect, it } from 'vitest';
import {
	decodeWaitCustomId,
	encodeWaitCustomId,
	fallbackWaitingBaseUrl,
	parseResumeUrl,
	resumeUrl,
	waitKey,
} from '../../shared/sendAndWait/codec';

const HEX_64 = 'ab'.repeat(32);
const NODE_ID = '2b0e5c39-1f0e-4b8e-9a52-0c8a57f1c0de';
const target = { executionId: '123456789', nodeId: NODE_ID, signature: HEX_64 };

describe('Send and Wait custom IDs', () => {
	it('round-trips execution, node, choice and signature within 100 characters', () => {
		const customId = encodeWaitCustomId(target, '0');
		expect(customId.startsWith('n8nw:')).toBe(true);
		expect(customId.length).toBeLessThanOrEqual(100);
		expect(decodeWaitCustomId(customId)).toEqual({ ...target, choice: '0' });
	});

	it('keeps execution and node IDs of other shapes', () => {
		const odd = { executionId: 'abc-DEF', nodeId: 'Node 1', signature: HEX_64 };
		expect(decodeWaitCustomId(encodeWaitCustomId(odd, 'm'))).toEqual({ ...odd, choice: 'm' });
	});

	it('rejects foreign or damaged custom IDs', () => {
		expect(decodeWaitCustomId('vote:yes')).toBeUndefined();
		expect(decodeWaitCustomId('n8nw:1:2:3')).toBeUndefined();
		expect(decodeWaitCustomId(encodeWaitCustomId(target, '0').slice(0, -4))).toBeUndefined();
	});

	it('refuses choices Discord could not carry', () => {
		expect(() => encodeWaitCustomId(target, 'Approve!')).toThrow(
			'Invalid Send and Wait choice "Approve!"',
		);
	});
});

describe('resume URLs', () => {
	it('splits the signed URL of n8n and rebuilds it exactly', () => {
		const url = `https://n8n.example.com/base/webhook-waiting/123456789/${NODE_ID}?signature=${HEX_64}`;
		const parsed = parseResumeUrl(url);
		expect(parsed).toEqual({ baseUrl: 'https://n8n.example.com/base/webhook-waiting', target });
		expect(resumeUrl(parsed.baseUrl, parsed.target)).toBe(url);
		expect(waitKey(target)).toBe(`123456789:${NODE_ID}`);
	});

	it('refuses an unexpected resume URL', () => {
		expect(() => parseResumeUrl('https://n8n.example.com/webhook-waiting/1')).toThrow(
			'n8n returned an unexpected resume URL',
		);
	});

	it('guesses the waiting URL like n8n does', () => {
		expect(fallbackWaitingBaseUrl('http://localhost:5678/', {})).toBe(
			'http://localhost:5678/webhook-waiting',
		);
		expect(
			fallbackWaitingBaseUrl('http://localhost:5678/', {
				WEBHOOK_URL: '"https://hooks.example.com/"',
				N8N_ENDPOINT_WEBHOOK_WAIT: 'wait',
			}),
		).toBe('https://hooks.example.com/wait');
	});
});
