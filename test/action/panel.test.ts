import { describe, expect, it } from 'vitest';
import { DiscordBot } from '../../nodes/DiscordBot/DiscordBot.node';
import { DiscordBotTrigger } from '../../nodes/DiscordBotTrigger/DiscordBotTrigger.node';

describe('nodes panel', () => {
	it('merges the trigger into the Discord Bot app (n8n strips "Trigger" from the trigger name)', () => {
		expect(new DiscordBotTrigger().description.name.replace('Trigger', '')).toBe(
			new DiscordBot().description.name,
		);
	});

	it('defaults the resource to an existing one', () => {
		const description = new DiscordBot().description;
		const resource = description.properties.find((property) => property.name === 'resource');
		const values = (resource?.options ?? []).map((option) =>
			'value' in option ? option.value : undefined,
		);
		expect(values).toContain(resource?.default);
	});
});
