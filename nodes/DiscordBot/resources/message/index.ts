import type { ResourceDefinition } from '../../types';
import {
	crosspost,
	endPoll,
	getPins,
	getPollVoters,
	getReactionUsers,
	pin,
	react,
	removeAttachments,
	removeReaction,
	sendTyping,
	sendVoiceMessage,
	startThread,
	stopTyping,
	suppressEmbeds,
	unpin,
} from './manage';
import { get, getMany, search } from './read';
import { sendAndWait } from './sendAndWait/execute';
import { deleteMany, edit, forward, remove, reply, send } from './write';

export const messageResource: ResourceDefinition = {
	value: 'message',
	name: 'Message',
	operations: [
		send,
		reply,
		forward,
		edit,
		remove,
		deleteMany,
		get,
		getMany,
		search,
		crosspost,
		pin,
		unpin,
		getPins,
		react,
		removeReaction,
		getReactionUsers,
		suppressEmbeds,
		removeAttachments,
		startThread,
		endPoll,
		getPollVoters,
		sendTyping,
		stopTyping,
		sendVoiceMessage,
		sendAndWait,
	],
};
