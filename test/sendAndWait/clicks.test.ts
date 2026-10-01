import { describe, expect, it, vi } from 'vitest';
import { parseCredentials } from '../../shared/connection/options';
import { DiscordConnectionRegistry } from '../../shared/connection/registry';
import { InteractionStateStore } from '../../shared/interactions/store';
import {
	EXPIRED_MESSAGE,
	handleWaitInteraction,
	UNREACHABLE_MESSAGE,
} from '../../shared/sendAndWait/clicks';
import { encodeWaitCustomId, waitKey } from '../../shared/sendAndWait/codec';
import { SendAndWaitState, type PostResult } from '../../shared/sendAndWait/state';
import { FakeGatewayClient } from '../helpers/fakeClient';
import { FakeRest } from '../helpers/fakeRest';
import {
	buttonInteraction,
	CODE,
	interactionPacket,
	modalInteraction,
} from '../helpers/interactions';

const HEX_64 = 'ab'.repeat(32);
const NODE_ID = '2b0e5c39-1f0e-4b8e-9a52-0c8a57f1c0de';
const target = { executionId: '42', nodeId: NODE_ID, signature: HEX_64 };
const BASE = 'http://localhost:5678/webhook-waiting';
const CALLBACK = `/interactions/i1/${CODE}/callback`;
const FOLLOW_UP = `/webhooks/app/${CODE}`;
const ORIGINAL = `/webhooks/app/${CODE}/messages/%40original`;
const logger = () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() });
const json = (body: object, status = 200): PostResult => ({
	status,
	contentType: 'application/json; charset=utf-8',
	body,
});
const ephemeral = (content: string) => ({ content, allowed_mentions: { parse: [] }, flags: 64 });

function setup(reply: PostResult | Error) {
	const rest = new FakeRest();
	const store = new InteractionStateStore();
	const post = vi.fn(async () => {
		if (reply instanceof Error) throw reply;
		return reply;
	});
	const waits = new SendAndWaitState(post);
	waits.setWaitingBaseUrl(BASE, true);
	const release = vi.fn();
	waits.hold(waitKey(target), release);
	return {
		rest,
		store,
		post,
		waits,
		release,
		deps: { rest: rest as never, store, waits, logger: logger() },
	};
}

function click(choice: string) {
	const customId = encodeWaitCustomId(target, choice);
	return { customId, interaction: buttonInteraction(customId) };
}

const followUps = (rest: FakeRest) =>
	rest.calls.filter((call) => call.route === FOLLOW_UP).map((call) => call.body);

describe('Send and Wait clicks', () => {
	it('defers, resumes the execution and frees the gateway (model B)', async () => {
		const { deps, rest, post, release, store } = setup(json({ accepted: true }));
		const { customId, interaction } = click('0');
		await handleWaitInteraction(interaction, customId, deps);
		expect(rest.calls).toEqual([{ method: 'POST', route: CALLBACK, body: { type: 6 } }]);
		expect(post).toHaveBeenCalledWith(`${BASE}/42/${NODE_ID}?signature=${HEX_64}`, {
			choice: '0',
			interaction,
		});
		expect(store.get('i1')).toMatchObject({ token: CODE, ack: 'deferred_update' });
		expect(release).toHaveBeenCalledTimes(1);
	});

	it('tells refused people privately and keeps waiting', async () => {
		const { deps, rest, release } = setup(json({ accepted: false, message: 'Managers only' }));
		const { customId, interaction } = click('0');
		await handleWaitInteraction(interaction, customId, deps);
		expect(followUps(rest)).toEqual([ephemeral('Managers only')]);
		expect(release).not.toHaveBeenCalled();
	});

	it('closes a request that was already answered or has expired (Review Focus 2)', async () => {
		const replies: PostResult[] = [
			json({ message: 'running' }, 409),
			{ status: 200, contentType: 'text/html', body: '<html>' },
		];
		for (const reply of replies) {
			const { deps, rest, release } = setup(reply);
			const { customId, interaction } = click('1');
			await handleWaitInteraction(interaction, customId, deps);
			const edit = rest.calls.find((call) => call.method === 'PATCH');
			expect(edit?.route).toBe(ORIGINAL);
			expect(edit?.body).toMatchObject({
				components: [{ type: 1, components: [{ disabled: true }] }],
			});
			expect(followUps(rest)).toEqual([ephemeral(EXPIRED_MESSAGE)]);
			expect(release).toHaveBeenCalledTimes(1);
		}
	});

	it('keeps the request open when n8n cannot be reached', async () => {
		const { deps, rest, release } = setup(new Error('ECONNREFUSED'));
		const { customId, interaction } = click('0');
		await handleWaitInteraction(interaction, customId, deps);
		expect(followUps(rest)).toEqual([ephemeral(UNREACHABLE_MESSAGE)]);
		expect(rest.calls.some((call) => call.method === 'PATCH')).toBe(false);
		expect(release).not.toHaveBeenCalled();
	});

	it('opens the remembered form for people allowed to answer', async () => {
		const { deps, rest, waits } = setup(json({ accepted: true }));
		const modal = { title: 'Deploy', custom_id: encodeWaitCustomId(target, 'm'), components: [] };
		waits.rememberForm(waitKey(target), {
			modal,
			allowedUserIds: ['u1'],
			allowedRoleIds: [],
			notAllowedMessage: 'No',
		});
		const { customId, interaction } = click('f');
		await handleWaitInteraction(interaction, customId, deps);
		expect(rest.calls).toEqual([
			{ method: 'POST', route: CALLBACK, body: { type: 9, data: modal } },
		]);
		const other = buttonInteraction(customId, {
			id: 'i2',
			member: { user: { id: 'u2' }, roles: [] },
		});
		await handleWaitInteraction(other, customId, deps);
		expect(rest.calls[1].body).toEqual({ type: 4, data: ephemeral('No') });
	});

	it('says a form is expired after a restart of n8n', async () => {
		const { deps, rest } = setup(json({ accepted: true }));
		const { customId, interaction } = click('f');
		await handleWaitInteraction(interaction, customId, deps);
		expect(rest.calls[0].body).toEqual({ type: 4, data: ephemeral(EXPIRED_MESSAGE) });
	});

	it('resumes with the submitted form', async () => {
		const { deps, post } = setup(json({ accepted: true }));
		const customId = encodeWaitCustomId(target, 'm');
		const submitted = modalInteraction(customId, [
			{ type: 18, component: { type: 4, custom_id: 'reason', value: 'Hotfix' } },
		]);
		await handleWaitInteraction(submitted, customId, deps);
		expect(post).toHaveBeenCalledWith(expect.stringContaining('/42/'), {
			choice: 'm',
			interaction: submitted,
		});
	});
});

describe('Send and Wait through the connection', () => {
	it('handles a click even when no trigger listens', async () => {
		const post = vi.fn(async () => json({ accepted: true }));
		const waits = new SendAndWaitState(post);
		waits.setWaitingBaseUrl(BASE, true);
		const client = new FakeGatewayClient(new FakeRest() as never);
		const registry = new DiscordConnectionRegistry({
			createClient: () => client,
			waits,
			logger: logger(),
		});
		const holding = registry.holdGateway(parseCredentials({ botToken: 'token' }), waitKey(target));
		await vi.waitFor(() => expect(client.loginCalls).toBe(1));
		client.emitReady();
		await holding;
		client.emitPacket(interactionPacket(click('0').interaction));
		await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
		await registry.closeAll();
	});
});
