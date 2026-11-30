import type { Client } from 'discord.js';
import { TypingLoops } from '../shared/typing/loops';

/** State of the bot server (main n8n process), shared by every node of this package. */
interface BotSettings {
	readyClients: { [token: string]: boolean };
	loginQueue: { [token: string]: boolean };
	clientMap: { [token: string]: Client };
	// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the trigger node parameters as registered
	triggerNodes: { [token: string]: { [nodeId: string]: any } };
	/** "Keep typing" loops started by the Discord Interaction node. */
	typing: TypingLoops;
}

const SETTINGS_KEY = Symbol.for('justonemonkey.n8n-nodes-discord.settings');

function createSettings(): BotSettings {
	return {
		readyClients: {},
		loginQueue: {},
		clientMap: {},
		triggerNodes: {},
		typing: new TypingLoops(undefined, (error) => {
			// eslint-disable-next-line no-console -- goes to the n8n logs
			console.warn('Stopped keeping the Discord bot typing:', error);
		}),
	};
}

/** Kept on globalThis so a second load of this module (hot reload) still sees the same bots. */
const existing: unknown = Reflect.get(globalThis, SETTINGS_KEY);
const settings: BotSettings = (existing as BotSettings | undefined) ?? createSettings();
Reflect.set(globalThis, SETTINGS_KEY, settings);

export default settings;
