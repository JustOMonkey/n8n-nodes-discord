import {
	ChannelSelectMenuBuilder,
	CheckboxBuilder,
	CheckboxGroupBuilder,
	CheckboxGroupOptionBuilder,
	FileUploadBuilder,
	LabelBuilder,
	MentionableSelectMenuBuilder,
	ModalBuilder,
	RadioGroupBuilder,
	RadioGroupOptionBuilder,
	RoleSelectMenuBuilder,
	StringSelectMenuBuilder,
	StringSelectMenuOptionBuilder,
	TextDisplayBuilder,
	TextInputBuilder,
	TextInputStyle,
	UserSelectMenuBuilder,
} from 'discord.js';
import { toJson, type JsonObject } from '../../events/json';
import { attempt, MessageBuildError } from '../message/errors';
import {
	MODAL_FIELD_LABELS,
	type ModalChoiceInput,
	type ModalFieldInput,
	type ModalInput,
} from './types';

const MAX_FIELDS = 5;

function required(value: string | undefined, location: string, message: string): string {
	if (value === undefined || value.trim() === '') {
		throw new MessageBuildError(location, message);
	}
	return value.trim();
}

function requireChoices(field: ModalFieldInput, location: string): ModalChoiceInput[] {
	if (field.choices.length === 0) {
		throw new MessageBuildError(location, 'add at least one choice');
	}
	return field.choices;
}

function textInput(field: ModalFieldInput, customId: string): TextInputBuilder {
	const input = new TextInputBuilder()
		.setCustomId(customId)
		.setStyle(field.kind === 'paragraph' ? TextInputStyle.Paragraph : TextInputStyle.Short)
		.setRequired(field.required);
	if (field.placeholder) input.setPlaceholder(field.placeholder);
	if (field.minLength !== undefined) input.setMinLength(field.minLength);
	if (field.maxLength !== undefined) input.setMaxLength(field.maxLength);
	if (field.value) input.setValue(field.value);
	return input;
}

function fillLabel(label: LabelBuilder, field: ModalFieldInput, location: string): void {
	const customId = required(field.customId, location, 'a custom ID is required');
	switch (field.kind) {
		case 'shortText':
		case 'paragraph':
			label.setTextInputComponent(textInput(field, customId));
			return;
		case 'stringSelect': {
			const menu = new StringSelectMenuBuilder()
				.setCustomId(customId)
				.setRequired(field.required)
				.addOptions(
					requireChoices(field, location).map((choice) => {
						const option = new StringSelectMenuOptionBuilder()
							.setLabel(choice.label)
							.setValue(choice.value);
						if (choice.description) option.setDescription(choice.description);
						if (choice.isDefault) option.setDefault(true);
						return option;
					}),
				);
			if (field.placeholder) menu.setPlaceholder(field.placeholder);
			if (field.minValues !== undefined) menu.setMinValues(field.minValues);
			if (field.maxValues !== undefined) menu.setMaxValues(field.maxValues);
			label.setStringSelectMenuComponent(menu);
			return;
		}
		case 'userSelect':
			label.setUserSelectMenuComponent(
				new UserSelectMenuBuilder().setCustomId(customId).setRequired(field.required),
			);
			return;
		case 'roleSelect':
			label.setRoleSelectMenuComponent(
				new RoleSelectMenuBuilder().setCustomId(customId).setRequired(field.required),
			);
			return;
		case 'mentionableSelect':
			label.setMentionableSelectMenuComponent(
				new MentionableSelectMenuBuilder().setCustomId(customId).setRequired(field.required),
			);
			return;
		case 'channelSelect': {
			const menu = new ChannelSelectMenuBuilder().setCustomId(customId).setRequired(field.required);
			if (field.channelTypes.length > 0) menu.setChannelTypes(field.channelTypes);
			label.setChannelSelectMenuComponent(menu);
			return;
		}
		case 'fileUpload': {
			const upload = new FileUploadBuilder().setCustomId(customId).setRequired(field.required);
			if (field.minValues !== undefined) upload.setMinValues(field.minValues);
			if (field.maxValues !== undefined) upload.setMaxValues(field.maxValues);
			label.setFileUploadComponent(upload);
			return;
		}
		case 'radioGroup':
			label.setRadioGroupComponent(
				new RadioGroupBuilder()
					.setCustomId(customId)
					.setRequired(field.required)
					.addOptions(
						requireChoices(field, location).map((choice) => {
							const option = new RadioGroupOptionBuilder()
								.setLabel(choice.label)
								.setValue(choice.value);
							if (choice.description) option.setDescription(choice.description);
							if (choice.isDefault) option.setDefault(true);
							return option;
						}),
					),
			);
			return;
		case 'checkboxGroup': {
			const group = new CheckboxGroupBuilder()
				.setCustomId(customId)
				.setRequired(field.required)
				.addOptions(
					requireChoices(field, location).map((choice) => {
						const option = new CheckboxGroupOptionBuilder()
							.setLabel(choice.label)
							.setValue(choice.value);
						if (choice.description) option.setDescription(choice.description);
						if (choice.isDefault) option.setDefault(true);
						return option;
					}),
				);
			if (field.minValues !== undefined) group.setMinValues(field.minValues);
			if (field.maxValues !== undefined) group.setMaxValues(field.maxValues);
			label.setCheckboxGroupComponent(group);
			return;
		}
		case 'checkbox':
			label.setCheckboxComponent(
				new CheckboxBuilder().setCustomId(customId).setDefault(field.checked === true),
			);
			return;
		case 'textDisplay':
			return;
	}
}

export function buildModal(input: ModalInput): JsonObject {
	if (input.fields.length === 0) {
		throw new MessageBuildError('Modal', 'add at least one field');
	}
	if (input.fields.length > MAX_FIELDS) {
		throw new MessageBuildError('Modal', `${input.fields.length} fields, maximum ${MAX_FIELDS}`);
	}
	const modal = attempt('Modal', () =>
		new ModalBuilder()
			.setTitle(required(input.title, 'Modal', 'a title is required'))
			.setCustomId(required(input.customId, 'Modal', 'a custom ID is required')),
	);
	input.fields.forEach((field, index) => {
		const location = `Field ${index + 1} (${MODAL_FIELD_LABELS[field.kind]})`;
		attempt(location, () => {
			if (field.kind === 'textDisplay') {
				modal.addTextDisplayComponents(
					new TextDisplayBuilder().setContent(
						required(field.content, location, 'the text is empty'),
					),
				);
				return;
			}
			const label = new LabelBuilder().setLabel(
				required(field.label, location, 'a label is required'),
			);
			if (field.description) label.setDescription(field.description);
			fillLabel(label, field, location);
			label.toJSON();
			modal.addLabelComponents(label);
		});
	});
	return toJson(attempt('Modal', () => modal.toJSON()));
}
