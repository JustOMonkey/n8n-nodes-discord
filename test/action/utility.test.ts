import { describe, expect, it } from 'vitest';
import { utilityResource } from '../../nodes/DiscordBot/resources/utility';
import type { OperationDefinition } from '../../nodes/DiscordBot/types';
import { fakeContext } from '../helpers/fakeContext';

const operation = (value: string): OperationDefinition => {
	const found = utilityResource.operations.find((candidate) => candidate.value === value);
	if (found === undefined) throw new Error(`missing ${value}`);
	return found;
};

async function run(
	value: string,
	parameters: Record<string, unknown>,
	input: Record<string, unknown> = {},
) {
	const result = await operation(value).execute(
		fakeContext({ outputField: 'result', ...parameters }, { items: [input] }),
		0,
	);
	return Array.isArray(result) ? result[0].json : result.json;
}

describe('utility resource', () => {
	it('keeps the input fields and adds the result', async () => {
		expect(
			await run('formatMention', { mentionType: 'user', id: '123456789012345678' }, { keep: 1 }),
		).toEqual({
			keep: 1,
			result: '<@123456789012345678>',
		});
	});

	it('formats every mention type', async () => {
		expect(
			(await run('formatMention', { mentionType: 'role', id: '123456789012345678' })).result,
		).toBe('<@&123456789012345678>');
		expect(
			(await run('formatMention', { mentionType: 'channel', id: '<#123456789012345678>' })).result,
		).toBe('<#123456789012345678>');
		expect(
			(
				await run('formatMention', {
					mentionType: 'slashCommand',
					id: '123456789012345678',
					commandName: 'ticket',
					subcommandName: 'close',
				})
			).result,
		).toBe('</ticket close:123456789012345678>');
	});

	it('formats timestamps', async () => {
		expect(
			(await run('formatTimestamp', { date: '2026-10-01T12:00:00.000Z', style: 'R' })).result,
		).toBe('<t:1790856000:R>');
	});

	it('applies text styles in a stable order', async () => {
		expect((await run('formatText', { text: 'Hi', styles: ['italic', 'bold'] })).result).toBe(
			'_**Hi**_',
		);
		expect(
			(await run('formatText', { text: 'Docs', styles: [], url: 'https://n8n.io' })).result,
		).toBe('[Docs](https://n8n.io)');
		expect(
			(await run('formatText', { text: 'x = 1', styles: ['codeBlock'], language: 'js' })).result,
		).toBe('```js\nx = 1\n```');
		expect((await run('formatText', { text: 'Title', styles: ['heading2'] })).result).toBe(
			'## Title',
		);
		expect((await run('formatText', { text: 'small', styles: ['subtext'] })).result).toBe(
			'-# small',
		);
	});

	it('escapes markdown', async () => {
		expect((await run('escapeMarkdown', { text: '*bold* _it_' })).result).toBe(
			'\\*bold\\* \\_it\\_',
		);
	});

	it('decodes snowflakes', async () => {
		expect((await run('decodeSnowflake', { id: '175928847299117063' })).result).toEqual({
			id: '175928847299117063',
			created_at: '2016-04-30T11:18:25.796Z',
			timestamp_ms: 1462015105796,
			worker_id: 1,
			process_id: 0,
			increment: 7,
		});
	});

	it('builds and parses message links', async () => {
		expect(
			(
				await run('buildMessageLink', {
					guildId: '111111111111111111',
					channelId: '222222222222222222',
					messageId: '333333333333333333',
				})
			).result,
		).toBe('https://discord.com/channels/111111111111111111/222222222222222222/333333333333333333');
		expect(
			(
				await run('parseMessageLink', {
					link: 'https://discord.com/channels/111111111111111111/222222222222222222/333333333333333333',
				})
			).result,
		).toEqual({
			guild_id: '111111111111111111',
			channel_id: '222222222222222222',
			message_id: '333333333333333333',
		});
		await expect(run('parseMessageLink', { link: 'nope' })).rejects.toThrow(
			'"nope" is not a Discord message link',
		);
	});

	it('converts permissions both ways', async () => {
		expect(
			(
				await run('calculatePermissions', {
					mode: 'toBitfield',
					permissions: ['SendMessages', 'ViewChannel'],
				})
			).result,
		).toBe('3072');
		expect(
			(await run('calculatePermissions', { mode: 'toNames', bitfield: '3072' })).result,
		).toEqual(['ViewChannel', 'SendMessages']);
	});

	it('builds CDN URLs', async () => {
		expect(
			(
				await run('buildCdnUrl', {
					kind: 'userAvatar',
					id: '123456789012345678',
					hash: 'abc',
					size: 256,
					extension: 'png',
				})
			).result,
		).toBe('https://cdn.discordapp.com/avatars/123456789012345678/abc.png?size=256');
		// Animated hashes (a_…) are served as GIF by Discord's CDN helper.
		expect(
			(
				await run('buildCdnUrl', {
					kind: 'userAvatar',
					id: '123456789012345678',
					hash: 'a_abc',
					size: 256,
					extension: 'png',
				})
			).result,
		).toBe('https://cdn.discordapp.com/avatars/123456789012345678/a_abc.gif?size=256');
		expect(
			(
				await run('buildCdnUrl', {
					kind: 'emoji',
					id: '123456789012345678',
					size: 64,
					extension: 'png',
				})
			).result,
		).toBe('https://cdn.discordapp.com/emojis/123456789012345678.png?size=64');
	});

	it('needs no credential', () => {
		expect(utilityResource.operations.every((candidate) => !candidate.needsCredentials)).toBe(true);
	});
});
