import { GatewayIntentBits } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { computeIntents, NON_PRIVILEGED_INTENTS } from '../../shared/connection/intents';

const NONE = { guildMembers: false, guildPresences: false, messageContent: false };

describe('computeIntents', () => {
	it('enables every non-privileged intent by default', () => {
		expect(computeIntents(NONE)).toBe(53575421);
	});

	it('never enables a privileged intent unless asked', () => {
		const bits = computeIntents(NONE);
		for (const intent of [
			GatewayIntentBits.GuildMembers,
			GatewayIntentBits.GuildPresences,
			GatewayIntentBits.MessageContent,
		]) {
			expect(bits & intent).toBe(0);
		}
	});

	it('adds each privileged intent independently', () => {
		const withContent = computeIntents({ ...NONE, messageContent: true });
		expect(withContent & GatewayIntentBits.MessageContent).toBe(GatewayIntentBits.MessageContent);
		expect(withContent & GatewayIntentBits.GuildMembers).toBe(0);
		expect(computeIntents({ guildMembers: true, guildPresences: true, messageContent: true })).toBe(
			53608447,
		);
	});

	it('lists 18 distinct non-privileged intents', () => {
		expect(new Set(NON_PRIVILEGED_INTENTS).size).toBe(18);
	});
});
