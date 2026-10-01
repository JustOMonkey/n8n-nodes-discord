export type ModalFieldKind =
	| 'shortText'
	| 'paragraph'
	| 'stringSelect'
	| 'userSelect'
	| 'roleSelect'
	| 'mentionableSelect'
	| 'channelSelect'
	| 'fileUpload'
	| 'radioGroup'
	| 'checkboxGroup'
	| 'checkbox'
	| 'textDisplay';

export interface ModalChoiceInput {
	label: string;
	value: string;
	description?: string;
	isDefault?: boolean;
}

export interface ModalFieldInput {
	kind: ModalFieldKind;
	label?: string;
	description?: string;
	customId?: string;
	required: boolean;
	placeholder?: string;
	minLength?: number;
	maxLength?: number;
	/** Pre-filled text of a text input. */
	value?: string;
	minValues?: number;
	maxValues?: number;
	choices: ModalChoiceInput[];
	channelTypes: number[];
	/** Text Display content. */
	content?: string;
	/** Checkbox ticked by default. */
	checked?: boolean;
}

export interface ModalInput {
	title: string;
	customId: string;
	fields: ModalFieldInput[];
}

export const MODAL_FIELD_LABELS: Readonly<Record<ModalFieldKind, string>> = {
	shortText: 'Short Text',
	paragraph: 'Paragraph',
	stringSelect: 'String Select',
	userSelect: 'User Select',
	roleSelect: 'Role Select',
	mentionableSelect: 'Mentionable Select',
	channelSelect: 'Channel Select',
	fileUpload: 'File Upload',
	radioGroup: 'Radio Group',
	checkboxGroup: 'Checkbox Group',
	checkbox: 'Checkbox',
	textDisplay: 'Text Display',
};
