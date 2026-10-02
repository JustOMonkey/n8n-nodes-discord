import { describe, expect, it } from 'vitest';
import { buildCommand, type CommandInput } from '../../shared/commands/definition';
import {
	claimCommand,
	commandKeys,
	registerCommand,
	unregisterCommands,
} from '../../shared/commands/register';
import { FakeRest } from '../helpers/fakeRest';

const input = (overrides: Partial<CommandInput> = {}): CommandInput => ({
	kind: 'slash',
	name: 'ping',
	description: 'Ping',
	options: [],
	contexts: [],
	integrationTypes: [],
	nsfw: false,
	...overrides,
});

const body = buildCommand(input()).body;

function rest(live: unknown[] = []) {
	return new FakeRest()
		.respond('GET', '/applications/@me', { id: 'app' })
		.respond('GET', '/applications/app/commands', live)
		.respond('POST', '/applications/app/commands', { id: 'new1' });
}

describe('registerCommand', () => {
	it('creates a missing global command', async () => {
		const fake = rest();
		const result = await registerCommand(fake as never, body, []);
		expect(result).toEqual([{ applicationId: 'app', id: 'new1', created: true }]);
		expect(fake.calls.filter((call) => call.method === 'POST')).toEqual([
			{ method: 'POST', route: '/applications/app/commands', body },
		]);
	});

	it('asks for the localizations so a translated command can match', async () => {
		const fake = rest();
		await registerCommand(fake as never, body, []);
		expect(fake.calls.find((call) => call.method === 'GET' && call.route.endsWith('/commands'))?.query).toEqual({
			with_localizations: 'true',
		});
	});

	it('does not touch a command that already matches', async () => {
		const live = {
			id: 'old1',
			application_id: 'app',
			version: '9',
			type: 1,
			name: 'ping',
			description: 'Ping',
			nsfw: false,
			contexts: [0, 1, 2],
			default_member_permissions: null,
		};
		const fake = rest([live]);
		const result = await registerCommand(fake as never, body, []);
		expect(result).toEqual([{ applicationId: 'app', id: 'old1', created: false }]);
		expect(fake.calls.some((call) => call.method === 'POST')).toBe(false);
	});

	it('posts again when the definition changed', async () => {
		const live = { id: 'old1', type: 1, name: 'ping', description: 'Old description' };
		const fake = rest([live]);
		await registerCommand(fake as never, body, []);
		expect(fake.calls.filter((call) => call.method === 'POST')).toHaveLength(1);
	});

	it('matches by name and type: a user command named like a slash command is another command', async () => {
		const live = { id: 'ctx1', type: 2, name: 'ping' };
		const fake = rest([live]);
		const result = await registerCommand(fake as never, body, []);
		expect(result[0]).toMatchObject({ id: 'new1', created: true });
	});

	it('registers in every listed server', async () => {
		const fake = new FakeRest()
			.respond('GET', '/applications/@me', { id: 'app' })
			.respond('GET', /\/applications\/app\/guilds\/\d+\/commands/, [])
			.respond('POST', /\/applications\/app\/guilds\/\d+\/commands/, { id: 'g-cmd' });
		const result = await registerCommand(fake as never, body, ['111', '222']);
		expect(result.map((entry) => entry.guildId)).toEqual(['111', '222']);
		expect(fake.calls.filter((call) => call.method === 'POST').map((call) => call.route)).toEqual([
			'/applications/app/guilds/111/commands',
			'/applications/app/guilds/222/commands',
		]);
	});

	it('fails when Discord does not give the application', async () => {
		const fake = new FakeRest().respond('GET', '/applications/@me', {});
		await expect(registerCommand(fake as never, body, [])).rejects.toThrow(/application ID/);
	});

	it('lets Discord errors reach the caller', async () => {
		const fake = rest().respond('POST', '/applications/app/commands', new Error('boom'));
		await expect(registerCommand(fake as never, body, [])).rejects.toThrow('boom');
	});
});

describe('unregisterCommands', () => {
	it('deletes each registered command in its scope', async () => {
		const fake = new FakeRest();
		await unregisterCommands(fake as never, [
			{ applicationId: 'app', id: 'c1', created: true },
			{ applicationId: 'app', guildId: '111', id: 'c2', created: false },
		]);
		expect(fake.calls).toEqual([
			{ method: 'DELETE', route: '/applications/app/commands/c1' },
			{ method: 'DELETE', route: '/applications/app/guilds/111/commands/c2' },
		]);
	});
});

describe('claimCommand', () => {
	it('warns when the same command is claimed twice and frees it on release', () => {
		const keys = commandKeys('token-1', body, []);
		const first = claimCommand(keys);
		const second = claimCommand(keys);
		expect(first.duplicate).toBe(false);
		expect(second.duplicate).toBe(true);
		first.release();
		second.release();
		second.release();
		expect(claimCommand(keys).duplicate).toBe(false);
	});

	it('tells scopes and types apart', () => {
		const global = claimCommand(commandKeys('t', body, []));
		const guild = claimCommand(commandKeys('t', body, ['111']));
		const userCommand = claimCommand(
			commandKeys('t', buildCommand(input({ kind: 'user', name: 'ping' })).body, []),
		);
		expect([global.duplicate, guild.duplicate, userCommand.duplicate]).toEqual([false, false, false]);
		for (const claim of [global, guild, userCommand]) claim.release();
	});
});
