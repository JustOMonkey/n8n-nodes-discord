import { PermissionFlagsBits, PermissionsBitField } from 'discord.js';

const NAMES = Object.keys(PermissionFlagsBits).sort((a, b) => a.localeCompare(b));

export const PERMISSION_OPTIONS = NAMES.map((name) => ({
	name: name.replace(/([a-z])([A-Z])/g, '$1 $2'),
	value: name,
}));

/** Permission names → the bit field string Discord expects; unknown names are ignored. */
export function permissionsBitfield(value: unknown): string {
	const names = (Array.isArray(value) ? value.map(String) : []).filter(
		(name) => name in PermissionFlagsBits,
	);
	return new PermissionsBitField(
		names.map((name) => PermissionFlagsBits[name as keyof typeof PermissionFlagsBits]),
	).bitfield.toString();
}
