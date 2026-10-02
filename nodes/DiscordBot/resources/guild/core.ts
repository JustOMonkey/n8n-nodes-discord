import { GuildSystemChannelFlags, Routes } from 'discord.js';
import type { INodeProperties } from 'n8n-workflow';
import { getString, type JsonObject } from '../../../../shared/events/json';
import { guildLocator, requireGuildId } from '../../locators';
import {
	dateTimeField,
	fieldsSpec,
	idField,
	imageField,
	plain,
	type BodyField,
} from '../../rest/fields';
import { listOperation, restOperation } from '../../rest/operation';
import type { OperationDefinition } from '../../types';

const GUILD_PAGE = 200;

const WITH_COUNTS: INodeProperties = {
	displayName: 'Include Counts',
	name: 'withCounts',
	type: 'boolean',
	default: false,
	description: 'Whether to include the approximate member and presence counts',
};

const SYSTEM_FLAGS = [
	{ name: 'Hide Join Notifications', value: GuildSystemChannelFlags.SuppressJoinNotifications },
	{
		name: 'Hide Boost Notifications',
		value: GuildSystemChannelFlags.SuppressPremiumSubscriptions,
	},
	{ name: 'Hide Setup Tips', value: GuildSystemChannelFlags.SuppressGuildReminderNotifications },
	{
		name: 'Hide Join Sticker Replies',
		value: GuildSystemChannelFlags.SuppressJoinNotificationReplies,
	},
	{
		name: 'Hide Role Subscription Notifications',
		value: GuildSystemChannelFlags.SuppressRoleSubscriptionPurchaseNotifications,
	},
	{
		name: 'Hide Role Subscription Sticker Replies',
		value: GuildSystemChannelFlags.SuppressRoleSubscriptionPurchaseNotificationReplies,
	},
];

const GUILD_FIELDS: BodyField[] = [
	plain({ displayName: 'Name', name: 'name', type: 'string', default: '' }),
	plain(
		{
			displayName: 'Description',
			name: 'description',
			type: 'string',
			default: '',
			description: 'Empty removes the description',
		},
		'description',
		true,
	),
	imageField('icon', 'Icon', 'icon'),
	imageField(
		'banner',
		'Banner',
		'banner',
		'Binary property, image URL or data URI (needs a boosted server)',
	),
	imageField('splash', 'Invite Splash', 'splash'),
	imageField('discoverySplash', 'Discovery Splash', 'discovery_splash'),
	idField('afkChannelId', 'AFK Channel ID', 'afk_channel_id', 'Empty removes the AFK channel'),
	{
		property: {
			displayName: 'AFK Timeout',
			name: 'afkTimeout',
			type: 'options',
			options: [
				{ name: '1 Minute', value: 60 },
				{ name: '5 Minutes', value: 300 },
				{ name: '15 Minutes', value: 900 },
				{ name: '30 Minutes', value: 1800 },
				{ name: '1 Hour', value: 3600 },
			],
			default: 300,
		},
		key: 'afk_timeout',
	},
	idField(
		'systemChannelId',
		'System Channel ID',
		'system_channel_id',
		'Channel of the join and boost messages; empty removes it',
	),
	{
		property: {
			displayName: 'System Channel Messages',
			name: 'systemChannelFlags',
			type: 'multiOptions',
			options: SYSTEM_FLAGS,
			default: [],
			description: 'The system messages to hide',
		},
		write: (body, value) => {
			body.system_channel_flags = (Array.isArray(value) ? value : []).reduce(
				(sum: number, flag) => sum | Number(flag),
				0,
			);
		},
	},
	idField('rulesChannelId', 'Rules Channel ID', 'rules_channel_id'),
	idField('publicUpdatesChannelId', 'Public Updates Channel ID', 'public_updates_channel_id'),
	idField('safetyAlertsChannelId', 'Safety Alerts Channel ID', 'safety_alerts_channel_id'),
	{
		property: {
			displayName: 'Verification Level',
			name: 'verificationLevel',
			type: 'options',
			options: [
				{ name: 'None', value: 0 },
				{ name: 'Low (Verified Email)', value: 1 },
				{ name: 'Medium (Registered 5+ Minutes)', value: 2 },
				{ name: 'High (Member 10+ Minutes)', value: 3 },
				{ name: 'Very High (Verified Phone)', value: 4 },
			],
			default: 0,
		},
		key: 'verification_level',
	},
	{
		property: {
			displayName: 'Explicit Content Filter',
			name: 'explicitContentFilter',
			type: 'options',
			options: [
				{ name: 'Disabled', value: 0 },
				{ name: 'Members Without Roles', value: 1 },
				{ name: 'All Members', value: 2 },
			],
			default: 0,
		},
		key: 'explicit_content_filter',
	},
	{
		property: {
			displayName: 'Default Notifications',
			name: 'defaultMessageNotifications',
			type: 'options',
			options: [
				{ name: 'All Messages', value: 0 },
				{ name: 'Only Mentions', value: 1 },
			],
			default: 0,
		},
		key: 'default_message_notifications',
	},
	plain(
		{
			displayName: 'Preferred Locale',
			name: 'preferredLocale',
			type: 'string',
			default: 'en-US',
			description: 'A Discord locale such as en-US or fr',
		},
		'preferred_locale',
	),
	plain(
		{
			displayName: 'Show Boost Progress Bar',
			name: 'premiumProgressBarEnabled',
			type: 'boolean',
			default: false,
		},
		'premium_progress_bar_enabled',
	),
];

const UPDATE = fieldsSpec('updateFields', 'Update Fields', GUILD_FIELDS);

const INCIDENT = fieldsSpec('fields', 'Fields', [
	dateTimeField(
		'invitesDisabledUntil',
		'Invites Disabled Until',
		'invites_disabled_until',
		'Up to 24 hours from now; empty enables invites again',
	),
	dateTimeField(
		'dmsDisabledUntil',
		'DMs Disabled Until',
		'dms_disabled_until',
		'Up to 24 hours from now; empty enables DMs again',
	),
]);

const IN_GUILD: INodeProperties[] = [guildLocator(true)];

const get = restOperation({
	value: 'get',
	name: 'Get',
	action: 'Get a server',
	description: 'Get a server the bot is in',
	properties: [...IN_GUILD, WITH_COUNTS],
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guild(requireGuildId(context, itemIndex)),
		query: {
			with_counts: context.getNodeParameter('withCounts', itemIndex, false) === true ? true : undefined,
		},
	}),
});

function guildCursor(page: JsonObject[]): string | undefined {
	return getString(page[page.length - 1], 'id');
}

const getMany = listOperation({
	value: 'getMany',
	name: 'Get Many',
	action: 'Get many servers',
	description: 'List the servers the bot is in',
	properties: [WITH_COUNTS],
	pageSize: GUILD_PAGE,
	page: (context, itemIndex, cursor, size) => ({
		method: 'GET',
		route: Routes.userGuilds(),
		query: {
			limit: size,
			after: cursor,
			with_counts:
				context.getNodeParameter('withCounts', itemIndex, false) === true ? true : undefined,
		},
	}),
	nextCursor: guildCursor,
});

const getPreview = restOperation({
	value: 'getPreview',
	name: 'Get Preview',
	action: 'Get the preview of a server',
	description: 'Get the public preview of a discoverable server',
	properties: IN_GUILD,
	request: (context, itemIndex) => ({
		method: 'GET',
		route: Routes.guildPreview(requireGuildId(context, itemIndex)),
	}),
});

const update = restOperation({
	value: 'update',
	name: 'Update',
	action: 'Update a server',
	description: 'Change the name, images, channels or moderation settings of a server',
	audit: true,
	properties: [...IN_GUILD, UPDATE.property],
	request: async (context, itemIndex) => ({
		method: 'PATCH',
		route: Routes.guild(requireGuildId(context, itemIndex)),
		body: await UPDATE.read(context, itemIndex),
	}),
});

const setMfaLevel = restOperation({
	value: 'setMfaLevel',
	name: 'Set MFA Level',
	action: 'Set the MFA requirement of a server',
	description: 'Require two-factor authentication for moderators (the bot must own the server)',
	audit: true,
	properties: [
		...IN_GUILD,
		{
			displayName: 'MFA Level',
			name: 'mfaLevel',
			type: 'options',
			options: [
				{ name: 'None', value: 0 },
				{ name: 'Elevated (Moderators Need 2FA)', value: 1 },
			],
			default: 1,
		},
	],
	request: (context, itemIndex) => ({
		method: 'POST',
		route: Routes.guildMFA(requireGuildId(context, itemIndex)),
		body: { level: Number(context.getNodeParameter('mfaLevel', itemIndex, 1)) },
	}),
});

const leave = restOperation({
	value: 'leave',
	name: 'Leave',
	action: 'Leave a server',
	description: 'Make the bot leave a server',
	properties: IN_GUILD,
	request: (context, itemIndex) => {
		const id = requireGuildId(context, itemIndex);
		return { method: 'DELETE', route: Routes.userGuild(id), ids: { id } };
	},
});

const remove = restOperation({
	value: 'delete',
	name: 'Delete',
	action: 'Delete a server',
	description: 'Delete a server for good; only works when the bot owns it',
	properties: IN_GUILD,
	request: (context, itemIndex) => {
		const id = requireGuildId(context, itemIndex);
		return { method: 'DELETE', route: Routes.guild(id), ids: { id } };
	},
});

const updateIncidentActions = restOperation({
	value: 'updateIncidentActions',
	name: 'Update Incident Actions',
	action: 'Pause invites or direct messages',
	description: 'Temporarily disable invites or member DMs after a raid',
	properties: [...IN_GUILD, INCIDENT.property],
	request: async (context, itemIndex) => ({
		method: 'PUT',
		route: Routes.guildIncidentActions(requireGuildId(context, itemIndex)),
		body: await INCIDENT.read(context, itemIndex),
	}),
});

export const CORE_OPERATIONS: OperationDefinition[] = [
	get,
	getMany,
	getPreview,
	update,
	setMfaLevel,
	leave,
	remove,
	updateIncidentActions,
];
