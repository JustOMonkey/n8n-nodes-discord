import { WAIT_INDEFINITELY } from 'n8n-workflow';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { messageResource } from '../../nodes/DiscordBot/resources/message';
import type { ItemOutput, OperationDefinition } from '../../nodes/DiscordBot/types';
import { decodeWaitCustomId } from '../../shared/sendAndWait/codec';
import { SendAndWaitState } from '../../shared/sendAndWait/state';
import { fakeContext } from '../helpers/fakeContext';
import { FakeRest } from '../helpers/fakeRest';

const HEX_64 = 'ab'.repeat(32);
const NODE_ID = '2b0e5c39-1f0e-4b8e-9a52-0c8a57f1c0de';
const RESUME_URL = `http://localhost:5678/webhook-waiting/42/${NODE_ID}?signature=${HEX_64}`;
const CHANNEL = '222222222222222222';
const KEY = `42:${NODE_ID}`;

interface SentBody {
	content?: string;
	components: Array<{ components: Array<{ custom_id: string; label?: string }> }>;
}

const sendAndWait = (): OperationDefinition => {
	const found = messageResource.operations.find((candidate) => candidate.value === 'sendAndWait');
	if (found === undefined) throw new Error('missing sendAndWait');
	return found;
};

function setup(parameters: Record<string, unknown>, rest = new FakeRest(), type?: string) {
	const waits = new SendAndWaitState(vi.fn());
	const putExecutionToWait = vi.fn(async () => undefined);
	const context = fakeContext(
		{
			target: 'channel',
			channel: { __rl: true, mode: 'id', value: CHANNEL },
			messageMode: 'ui',
			content: 'Deploy?',
			...parameters,
		},
		{
			rest,
			waits,
			items: [{ order: 1 }, { order: 2 }],
			functions: { getSignedResumeUrl: () => RESUME_URL, putExecutionToWait },
			...(type === undefined ? {} : { node: { type } }),
		},
	);
	return { context, waits, rest, putExecutionToWait };
}

afterEach(() => {
	vi.useRealTimers();
});

describe('Message → Send and Wait', () => {
	it('sends the question with its answer buttons and waits (model B)', async () => {
		const { context, waits, rest, putExecutionToWait } = setup({});
		const output = (await sendAndWait().execute(context, 0)) as ItemOutput;
		expect(output.json).toEqual({ order: 1 });
		expect(rest.calls[0].route).toBe(`/channels/${CHANNEL}/messages`);
		const body = rest.calls[0].body as SentBody;
		expect(body.content).toBe('Deploy?');
		expect(body.components[0].components.map((button) => button.label)).toEqual([
			'Approve',
			'Decline',
		]);
		expect(decodeWaitCustomId(body.components[0].components[1].custom_id)).toEqual({
			executionId: '42',
			nodeId: NODE_ID,
			signature: HEX_64,
			choice: '1',
		});
		expect(putExecutionToWait).toHaveBeenCalledWith(WAIT_INDEFINITELY);
		expect(context.sendAndWait.hold).toHaveBeenCalledWith(KEY, undefined);
		expect(waits.waitingBaseUrl()).toBe('http://localhost:5678/webhook-waiting');
	});

	it('waits until the time limit and keeps the gateway that long', async () => {
		vi.useFakeTimers({ now: 1_000 });
		const { context, putExecutionToWait } = setup({
			limitWaitTime: true,
			waitAmount: 30,
			waitUnit: 'minutes',
		});
		await sendAndWait().execute(context, 0);
		const until = new Date(1_000 + 30 * 60_000);
		expect(putExecutionToWait).toHaveBeenCalledWith(until);
		expect(context.sendAndWait.hold).toHaveBeenCalledWith(KEY, until);
	});

	it('remembers the form shown by the Respond button', async () => {
		const { context, waits, rest } = setup({
			responseType: 'form',
			formButtonLabel: 'Fill in',
			modalMode: 'ui',
			modalTitle: 'Deploy',
			'modalFields.field': [
				{ kind: 'shortText', label: 'Reason', customId: 'reason', required: true },
			],
		});
		await sendAndWait().execute(context, 0);
		const button = (rest.calls[0].body as SentBody).components[0].components[0];
		expect(decodeWaitCustomId(button.custom_id)?.choice).toBe('f');
		const form = waits.form(KEY);
		expect(form?.modal).toMatchObject({ title: 'Deploy' });
		expect(decodeWaitCustomId(String(form?.modal.custom_id))?.choice).toBe('m');
	});

	it('opens a DM to ask a user', async () => {
		const rest = new FakeRest().respond('POST', '/users/@me/channels', {
			id: '444444444444444444',
		});
		const { context } = setup({ target: 'user', userId: '<@123456789012345678>' }, rest);
		await sendAndWait().execute(context, 0);
		expect(rest.calls.map((call) => call.route)).toEqual([
			'/users/@me/channels',
			'/channels/444444444444444444/messages',
		]);
	});

	it('sends the message written for the AI agent when used as a Human in the Loop tool (final review)', async () => {
		const { context, rest } = setup(
			{ content: '', message: 'The agent wants to refund order 42' },
			new FakeRest(),
			'@justonemonkey/n8n-nodes-discord.discordBotHitlTool',
		);
		await sendAndWait().execute(context, 0);
		expect((rest.calls[0].body as SentBody).content).toBe('The agent wants to refund order 42');
	});

	it('asks once, for the first item only', async () => {
		const { context, rest } = setup({});
		expect(await sendAndWait().execute(context, 1)).toEqual([]);
		expect(rest.calls).toEqual([]);
	});

	it('releases the gateway when the message cannot be sent', async () => {
		const rest = new FakeRest().respond(
			'POST',
			`/channels/${CHANNEL}/messages`,
			new Error('Missing Access'),
		);
		const { context, waits, putExecutionToWait } = setup({}, rest);
		await expect(sendAndWait().execute(context, 0)).rejects.toThrow('Missing Access');
		expect(waits.holdCount).toBe(0);
		expect(putExecutionToWait).not.toHaveBeenCalled();
	});
});
