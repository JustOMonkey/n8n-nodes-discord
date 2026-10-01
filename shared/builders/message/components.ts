import {
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyle,
	ChannelSelectMenuBuilder,
	MentionableSelectMenuBuilder,
	RoleSelectMenuBuilder,
	StringSelectMenuBuilder,
	StringSelectMenuOptionBuilder,
	UserSelectMenuBuilder,
	type MessageActionRowComponentBuilder,
} from 'discord.js';
import { parseEmoji } from '../../api/resolvers';
import { attempt, MessageBuildError } from './errors';
import type { ButtonInput, ButtonStyleName, RowInput, SelectInput } from './types';

const MAX_BUTTONS_PER_ROW = 5;

const BUTTON_STYLES: Readonly<Record<ButtonStyleName, ButtonStyle>> = {
	primary: ButtonStyle.Primary,
	secondary: ButtonStyle.Secondary,
	success: ButtonStyle.Success,
	danger: ButtonStyle.Danger,
	link: ButtonStyle.Link,
	premium: ButtonStyle.Premium,
};

export type AnySelectMenuBuilder =
	| StringSelectMenuBuilder
	| UserSelectMenuBuilder
	| RoleSelectMenuBuilder
	| MentionableSelectMenuBuilder
	| ChannelSelectMenuBuilder;

function required(value: string | undefined, location: string, message: string): string {
	if (value === undefined || value.trim() === '') {
		throw new MessageBuildError(location, message);
	}
	return value.trim();
}

export function buildButton(input: ButtonInput, location: string): ButtonBuilder {
	return attempt(location, () => {
		const button = new ButtonBuilder().setStyle(BUTTON_STYLES[input.style]);
		if (input.label) {
			button.setLabel(input.label);
		}
		const emoji = input.emoji ? parseEmoji(input.emoji) : undefined;
		if (emoji) {
			button.setEmoji(emoji);
		}
		if (input.style === 'link') {
			button.setURL(required(input.url, location, 'link buttons need a URL'));
		} else if (input.style === 'premium') {
			button.setSKUId(required(input.skuId, location, 'premium buttons need a SKU ID'));
		} else {
			button.setCustomId(required(input.customId, location, 'a custom ID is required'));
		}
		if (input.disabled) {
			button.setDisabled(true);
		}
		// Validate now so a problem is reported at this button, not at send time.
		button.toJSON();
		return button;
	});
}

function createSelect(input: SelectInput, location: string): AnySelectMenuBuilder {
	switch (input.kind) {
		case 'string': {
			if (input.options.length === 0) {
				throw new MessageBuildError(location, 'add at least one option');
			}
			return new StringSelectMenuBuilder().addOptions(
				input.options.map((option) => {
					const built = new StringSelectMenuOptionBuilder()
						.setLabel(option.label)
						.setValue(option.value);
					if (option.description) built.setDescription(option.description);
					const emoji = option.emoji ? parseEmoji(option.emoji) : undefined;
					if (emoji) built.setEmoji(emoji);
					if (option.isDefault) built.setDefault(true);
					return built;
				}),
			);
		}
		case 'user': {
			const menu = new UserSelectMenuBuilder();
			return input.defaultValues.length > 0 ? menu.setDefaultUsers(input.defaultValues) : menu;
		}
		case 'role': {
			const menu = new RoleSelectMenuBuilder();
			return input.defaultValues.length > 0 ? menu.setDefaultRoles(input.defaultValues) : menu;
		}
		case 'mentionable':
			return new MentionableSelectMenuBuilder();
		case 'channel': {
			const menu = new ChannelSelectMenuBuilder();
			if (input.channelTypes.length > 0) menu.setChannelTypes(input.channelTypes);
			return input.defaultValues.length > 0 ? menu.setDefaultChannels(input.defaultValues) : menu;
		}
	}
}

export function buildSelect(input: SelectInput, location: string): AnySelectMenuBuilder {
	return attempt(location, () => {
		const menu = createSelect(input, location);
		menu.setCustomId(required(input.customId, location, 'a custom ID is required'));
		if (input.placeholder) menu.setPlaceholder(input.placeholder);
		if (input.minValues !== undefined) menu.setMinValues(input.minValues);
		if (input.maxValues !== undefined) menu.setMaxValues(input.maxValues);
		if (input.disabled) menu.setDisabled(true);
		menu.toJSON();
		return menu;
	});
}

export function buildRow(
	row: RowInput,
	location: string,
): ActionRowBuilder<MessageActionRowComponentBuilder> {
	if (row.type === 'select') {
		return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
			buildSelect(row.select, `${location} › Select`),
		);
	}
	if (row.buttons.length === 0) {
		throw new MessageBuildError(location, 'add at least one button');
	}
	if (row.buttons.length > MAX_BUTTONS_PER_ROW) {
		throw new MessageBuildError(
			location,
			`${row.buttons.length} buttons, maximum ${MAX_BUTTONS_PER_ROW}`,
		);
	}
	return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
		row.buttons.map((button, index) => buildButton(button, `${location} › Button ${index + 1}`)),
	);
}
