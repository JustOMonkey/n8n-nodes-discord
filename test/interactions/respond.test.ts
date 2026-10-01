import { describe, expect, it } from 'vitest';
import {
	deferReplyResponse,
	deferUpdateResponse,
	deleteFollowUp,
	deleteOriginal,
	editFollowUp,
	editOriginal,
	getOriginal,
	modalResponse,
	replyResponse,
	sendFollowUp,
	sendInteractionResponse,
	updateResponse,
} from '../../shared/interactions/respond';
import { FakeRest } from '../helpers/fakeRest';
import { CODE } from '../helpers/interactions';

describe('interaction responses', () => {
	it('builds the response bodies', () => {
		expect(deferUpdateResponse()).toEqual({ type: 6 });
		expect(deferReplyResponse(false)).toEqual({ type: 5 });
		expect(deferReplyResponse(true)).toEqual({ type: 5, data: { flags: 64 } });
		expect(replyResponse({ content: 'Hi', flags: 4096 }, true)).toEqual({
			type: 4,
			data: { content: 'Hi', flags: 4096 | 64 },
		});
		expect(updateResponse({ content: 'Done' })).toEqual({ type: 7, data: { content: 'Done' } });
		const modal = { title: 'T', custom_id: 'm', components: [] };
		expect(modalResponse(modal)).toEqual({ type: 9, data: modal });
	});

	it('calls the interaction and webhook routes', async () => {
		const rest = new FakeRest();
		const message = { body: { content: 'Hi' }, files: [] };
		await sendInteractionResponse(rest as never, 'i1', CODE, deferUpdateResponse());
		await editOriginal(rest as never, 'app', CODE, message);
		await getOriginal(rest as never, 'app', CODE);
		await deleteOriginal(rest as never, 'app', CODE);
		await sendFollowUp(rest as never, 'app', CODE, message, true);
		await editFollowUp(rest as never, 'app', CODE, 'm2', message);
		await deleteFollowUp(rest as never, 'app', CODE, 'm2');
		expect(rest.calls.map((call) => [call.method, call.route, call.body ?? null])).toEqual([
			['POST', `/interactions/i1/${CODE}/callback`, { type: 6 }],
			['PATCH', `/webhooks/app/${CODE}/messages/%40original`, { content: 'Hi' }],
			['GET', `/webhooks/app/${CODE}/messages/%40original`, null],
			['DELETE', `/webhooks/app/${CODE}/messages/%40original`, null],
			['POST', `/webhooks/app/${CODE}`, { content: 'Hi', flags: 64 }],
			['PATCH', `/webhooks/app/${CODE}/messages/m2`, { content: 'Hi' }],
			['DELETE', `/webhooks/app/${CODE}/messages/m2`, null],
		]);
	});

	it('uploads files with a reply', async () => {
		const rest = new FakeRest();
		const file = { name: 'a.txt', data: Buffer.from('a') };
		await sendInteractionResponse(
			rest as never,
			'i1',
			CODE,
			replyResponse({ content: 'File' }, false),
			[file],
		);
		expect(rest.calls[0].files).toEqual([file]);
	});
});
