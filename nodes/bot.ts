/* eslint-disable @typescript-eslint/no-explicit-any, no-console -- forked from n8n-nodes-discord-trigger and kept close to it; console lines go to the n8n logs */
/*
 * Based on n8n-nodes-discord-trigger by katerlol (MIT), https://github.com/katerlol/n8n-discord-trigger.
 * Changes: own IPC instance and socket, token-only login, one answer per request, typing loops,
 * messages sent as raw REST bodies (classic or Components V2).
 */
import { createHash } from 'node:crypto';
import {
    Client, GatewayIntentBits, ChannelType,
    TextChannel,
    Partials,
    Routes,
    type Interaction,
    type RawFile,
    type Message,
    type Guild,
} from 'discord.js';

import { describeDiscordError } from '../shared/api/errors';
import { DEFAULT_TYPING_MAX_MS, TYPING_MAX_LIMIT_MS } from '../shared/typing/loops';
import { ANSWER_EVENT, getIpc } from './ipc';
import settings from './settings';
import type { IDiscordNodeActionParameters } from './DiscordInteraction/DiscordInteraction.node';

const BOT_STARTED = Symbol.for('justonemonkey.n8n-nodes-discord.botStarted');

/**
 * Starts the bot server once per n8n process, from whichever node of this package needs it first.
 * n8n runs node code in its own process, so there is no condition on how n8n was launched (the
 * original skipped the bot when `process.send` existed, which is true when n8n is started by a
 * parent process, and then nothing ever answered).
 */
export function ensureBotStarted(): void {
    if (Reflect.get(globalThis, BOT_STARTED) === true) {
        return;
    }
    Reflect.set(globalThis, BOT_STARTED, true);
    startBot();
}

export default function startBot(): void {
    const ipc = getIpc();

    function spawnClient(token: string) : Client {

        const client = new Client({
            intents: [
                GatewayIntentBits.Guilds,
                GatewayIntentBits.GuildMessages,
                GatewayIntentBits.GuildMembers,
                GatewayIntentBits.GuildPresences,
                GatewayIntentBits.GuildModeration,
                GatewayIntentBits.GuildMessageReactions,
                GatewayIntentBits.GuildMessageTyping,
                GatewayIntentBits.DirectMessages,
                GatewayIntentBits.DirectMessageReactions,
                GatewayIntentBits.MessageContent,
            ],
            allowedMentions: {
                parse: ['roles', 'users', 'everyone'],
            },
            partials: [Partials.Message, Partials.Channel, Partials.Reaction, Partials.User],
        });

        client.on('guildMemberAdd', (guildMember) => {
            const triggerMap = settings.triggerNodes[token];
            for (const [nodeId, parameters] of Object.entries(triggerMap) as [string, any]) {
                try {
                    if ('user-join' !== parameters.type)
                        continue;

                    if (parameters.guildIds.length && !parameters.guildIds.includes(guildMember.guild.id))
                        continue;

                    ipc.server.emit(parameters.socket, 'guildMemberAdd', {
                        guildMember: guildMember,
                        guild: guildMember.guild,
                        user: guildMember.user,
                        nodeId: nodeId
                    });

                } catch (e) {
                    console.log(e);
                }
            }
        });

        client.on('guildMemberRemove', (guildMember) => {
            const triggerMap = settings.triggerNodes[token];
            for (const [nodeId, parameters] of Object.entries(triggerMap) as [string, any]) {
                try {
                    if ('user-leave' !== parameters.type)
                        continue;

                    if (parameters.guildIds.length && !parameters.guildIds.includes(guildMember.guild.id))
                        continue;

                    ipc.server.emit(parameters.socket, 'guildMemberRemove', {
                        guildMember: guildMember,
                        guild: guildMember.guild,
                        user: guildMember.user,
                        nodeId: nodeId
                    });

                } catch (e) {
                    console.log(e);
                }
            }
        });

        client.on('guildMemberUpdate', (oldMember, newMember) => {
            const triggerMap = settings.triggerNodes[token];
            for (const [nodeId, parameters] of Object.entries(triggerMap) as [string, any]) {
                try {
                    if ('user-update' !== parameters.type)
                        continue;

                    if (parameters.guildIds.length && !parameters.guildIds.includes(oldMember.guild.id))
                        continue;

                    ipc.server.emit(parameters.socket, 'guildMemberUpdate', {
                        oldMember: oldMember,
                        newMember: newMember,
                        guild: oldMember.guild,
                        nodeId: nodeId
                    });

                } catch (e) {
                    console.log(e);
                }
            }
        });

        client.on('messageReactionAdd', async (messageReaction, user) => {
            let message : any = null;
            const triggerMap = settings.triggerNodes[token];
            for (const [nodeId, parameters] of Object.entries(triggerMap) as [string, any]) {
                try {
                    if ('message-reaction-add' !== parameters.type)
                        continue;

                    if (!message) {
                        // If the message this reaction belongs to was removed, the fetching might result in an API error which should be handled
                        try {
                            await messageReaction.fetch();
                            message = messageReaction.message;
                        } catch (error) {
                            console.error('Something went wrong when fetching the message:', error);
                            continue;
                        }
                    }

                    // ignore messageReactions of other bots
                    const triggerOnExternalBot = parameters.additionalFields?.externalBotTrigger || false;
                    if (!triggerOnExternalBot) {
                        if (user.bot || user.system) continue;
                    }
                    else if (user.id === message.client.user.id) continue;

                    if (parameters.guildIds.length && message.guild && !parameters.guildIds.includes(message.guild.id))
                        continue;

                    if (parameters.messageIds.length && !parameters.messageIds.includes(message.id))
                        continue;


                    // check if executed by the proper channel
                    if (parameters.channelIds.length) {
                        const isInChannel = parameters.channelIds.some((channelId: any) => message.channel.id?.includes(channelId));
                        if (!isInChannel) continue;
                    }

                    // check if executed by the proper role
                    const userRoles = message.member?.roles.cache.map((role: any) => role.id);
                    if (parameters.roleIds.length) {
                        const hasRole = parameters.roleIds.some((role: any) => userRoles?.includes(role));
                        if (!hasRole) continue;
                    }

                    ipc.server.emit(parameters.socket, 'messageReactionAdd', {
                        messageReaction: messageReaction,
                        message: message,
                        user: user,
                        guild: message.guild,
                        nodeId: nodeId
                    });

                } catch (e) {
                    console.log(e);
                }
            }
        });

        client.on('messageReactionRemove', async (messageReaction, user) => {
            let message : any = null;
            const triggerMap = settings.triggerNodes[token];
            for (const [nodeId, parameters] of Object.entries(triggerMap) as [string, any]) {
                try {
                    if ('message-reaction-remove' !== parameters.type)
                        continue;

                    if (!message) {
                        try {
                            await messageReaction.fetch();
                            message = messageReaction.message;
                        } catch (error) {
                            console.error('Something went wrong when fetching the message:', error);
                            continue;
                        }
                    }

                    // ignore messageReactions of other bots
                    const triggerOnExternalBot = parameters.additionalFields?.externalBotTrigger || false;
                    if (!triggerOnExternalBot) {
                        if (user.bot || user.system) continue;
                    }
                    else if (user.id === message.client.user.id) continue;

                    if (parameters.guildIds.length && message.guild && !parameters.guildIds.includes(message.guild.id))
                        continue;

                    if (parameters.messageIds.length && !parameters.messageIds.includes(message.id))
                        continue;

                    // check if executed by the proper channel
                    if (parameters.channelIds.length) {
                        const isInChannel = parameters.channelIds.some((channelId: any) => message.channel.id?.includes(channelId));
                        if (!isInChannel) continue;
                    }

                    // check if executed by the proper role
                    const userRoles = message.member?.roles.cache.map((role: any) => role.id);
                    if (parameters.roleIds.length) {
                        const hasRole = parameters.roleIds.some((role: any) => userRoles?.includes(role));
                        if (!hasRole) continue;
                    }
                    ipc.server.emit(parameters.socket, 'messageReactionRemove', {
                        messageReaction: messageReaction,
                        message: message,
                        user: user,
                        guild: message.guild,
                        nodeId: nodeId
                    });

                } catch (e) {
                    console.log(e);
                }
            }
        });

        client.on('roleCreate', (role) => {
            const triggerMap = settings.triggerNodes[token];
            for (const [nodeId, parameters] of Object.entries(triggerMap) as [string, any]) {
                try {
                    if ('role-create' !== parameters.type)
                        continue;

                    if (parameters.guildIds.length && !parameters.guildIds.includes(role.guild.id))
                        continue;

                    ipc.server.emit(parameters.socket, 'roleCreate', {
                        role: role,
                        guild: role.guild,
                        nodeId: nodeId
                    });

                } catch (e) {
                    console.log(e);
                }
            }
        });

        client.on('roleDelete', (role) => {
            const triggerMap = settings.triggerNodes[token];
            for (const [nodeId, parameters] of Object.entries(triggerMap) as [string, any]) {
                try {
                    if ('role-delete' !== parameters.type)
                        continue;

                    if (parameters.guildIds.length && !parameters.guildIds.includes(role.guild.id))
                        continue;

                    ipc.server.emit(parameters.socket, 'roleDelete', {
                        role: role,
                        guild: role.guild,
                        nodeId: nodeId
                    });

                } catch (e) {
                    console.log(e);
                }
            }
        });

        client.on('roleUpdate', (oldRole, newRole) => {
            if (
                oldRole.name === newRole.name &&
                oldRole.color === newRole.color &&
                oldRole.hoist === newRole.hoist &&
                oldRole.permissions.bitfield === newRole.permissions.bitfield &&
                oldRole.mentionable === newRole.mentionable &&
                oldRole.icon === newRole.icon &&
                oldRole.unicodeEmoji === newRole.unicodeEmoji
            ) {
                return; // Skip processing if no meaningful changes were made
            }

            const triggerMap = settings.triggerNodes[token];
            for (const [nodeId, parameters] of Object.entries(triggerMap) as [string, any]) {
                try {
                    if ('role-update' !== parameters.type)
                        continue;

                    if (parameters.guildIds.length && !parameters.guildIds.includes(oldRole.guild.id))
                        continue;

                    ipc.server.emit(parameters.socket, 'roleUpdate', {
                        oldRole,
                        newRole,
                        guild: oldRole.guild,
                        nodeId: nodeId
                    });

                } catch (e) {
                    console.log(e);
                }
            }
        });

        // whenever a message is created this listener is called
        const onMessageCreate = async (message: Message) => {

            console.log("message created", message.id, message.content);
            
            // resolve the message reference if it exists
            let messageReference: Message | null = null;
            let messageRerenceFetched = !(message.reference);

            // iterate through all nodes and see if we need to trigger some
            for (const [nodeId, parameters] of Object.entries(settings.triggerNodes[token]) as [string, any]) {
                try {
                    // Check if this is a direct message or a regular message type
                    const isDirectMessage = message.channel.type === ChannelType.DM;

                    // Skip if this node doesn't match the message type
                    if (parameters.type === 'direct-message' && !isDirectMessage) continue;
                    if (parameters.type === 'message' && isDirectMessage) continue;
                    if (parameters.type !== 'message' && parameters.type !== 'direct-message') continue;

                    const pattern = parameters.pattern;

                    const triggerOnExternalBot = parameters.additionalFields?.externalBotTrigger || false;
                    const onlyWithAttachments = parameters.additionalFields?.attachmentsRequired || false;

                    // ignore messages of other bots
                    if (!triggerOnExternalBot) {
                        if (message.author.bot || message.author.system) continue;
                    }
                    else if (message.author.id === message.client.user.id) continue;

                    // For guild messages, check guild ID filter (skip for direct messages)
                    if (!isDirectMessage && parameters.guildIds.length && message.guild && !parameters.guildIds.includes(message.guild.id))
                        continue;

                    // check if executed by the proper role (skip for direct messages)
                    const userRoles = !isDirectMessage ? message.member?.roles.cache.map((role: any) => role.id) : [];
                    if (!isDirectMessage && parameters.roleIds.length) {
                        const hasRole = parameters.roleIds.some((role: any) => userRoles?.includes(role));
                        if (!hasRole) continue;
                    }

                    // check if executed by the proper channel (skip for direct messages)
                    if (!isDirectMessage && parameters.channelIds.length) {
                        const isInChannel = parameters.channelIds.some((channelId: any) => message.channel.id?.includes(channelId));
                        if (!isInChannel) continue;
                    }

                    // check if the message has to have a message that was responded to
                    if (parameters.messageReferenceRequired && !message.reference) {
                        continue;
                    }

                    // fetch the message reference only once and only if needed, even if multiple triggers are installed
                    if (!messageRerenceFetched) {
                        messageReference = await message.fetchReference();
                        messageRerenceFetched = true;
                    }


                    // escape the special chars to properly trigger the message
                    const escapedTriggerValue = String(parameters.value)
                        .replace(/[|\\{}()[\]^$+*?.]/g, '\\$&')
                        .replace(/-/g, '\\x2d');

                    const clientId = client.user?.id;
                    const botMention = message.mentions.users.some((user: any) => user.id === clientId);

                    let regStr = `^${escapedTriggerValue}$`;

                    // return if we expect a bot mention, but bot is not mentioned
                    if (pattern === "botMention" && !botMention)
                        continue;

                    else if (pattern === "start" && message.content)
                        regStr = `^${escapedTriggerValue}`;
                    else if (pattern === 'end')
                        regStr = `${escapedTriggerValue}$`;
                    else if (pattern === 'contain')
                        regStr = `${escapedTriggerValue}`;
                    else if (pattern === 'regex')
                        regStr = `${parameters.value}`;
                    else if (pattern === 'every')
                        regStr = `(.*)`;

                    const reg = new RegExp(regStr, parameters.caseSensitive ? '' : 'i');

                    if ((pattern === "botMention" && botMention) || reg.test(message.content)) {
                        // Emit the message data to n8n

                        // message create Options
                        const messageCreateOptions : any = {
                            message,
                            messageReference,
                            guild: message?.guild,
                            referenceAuthor: messageReference?.author,
                            author: message.author,
                            nodeId: nodeId,
                        }

                        // check attachments
                        if (onlyWithAttachments && !message.attachments) continue;
                        messageCreateOptions.attachments = message.attachments;

                        console.log("about to emit messageCreate", message.id);
                        
                        ipc.server.emit(parameters.socket, 'messageCreate', messageCreateOptions);
                    }

                } catch (e) {
                    console.log(e);
                }
            }
        };

        client.once('ready', () => {
            client.on('messageCreate', onMessageCreate);
            if (client.user)
                console.log(`Discord bot (${client.user.id}) is ready and listening for messages`);
        });

        return client;
    }

    // The bot lives in the main n8n process; the trigger and interaction nodes talk to it over
    // this package's own IPC socket (see ipc.ts).
    ipc.serve(function () {
        console.log(`Discord (JOM) ipc bot server started`);

        /** Runs a request and answers it exactly once, on the requester's socket. */
        const answer = (
            socket: any,
            requestId: string,
            run: () => Promise<unknown>,
        ): void => {
            void run().then(
                (result) => {
                    ipc.server.emit(socket, ANSWER_EVENT, { requestId, ok: true, result });
                },
                (error: unknown) => {
                    const described = describeDiscordError(error);
                    ipc.server.emit(socket, ANSWER_EVENT, {
                        requestId,
                        ok: false,
                        error: described.message,
                        description: described.description,
                    });
                },
            );
        };

        const readyClient = (token: string): Client => {
            const client = settings.clientMap[token];
            if (!client || !settings.readyClients[token]) {
                throw new Error('The Discord bot is not logged in yet; retry in a few seconds');
            }
            return client;
        };

        ipc.server.on('triggerNodeRegistered', (data: any, socket: any) => {
            // set the specific node parameters for a later iteration when we get messages
            if (!settings.triggerNodes[data.token]) settings.triggerNodes[data.token] = {};
            settings.triggerNodes[data.token][data.nodeId] = {
                ...data.parameters, // deconscruct and add socket for later
                socket: socket,
            };
        });

        ipc.server.on('triggerNodeRemoved', (data: { nodeId: string }) => {
            // remove the specific node parameters because the node was removed
            console.log(`Removing trigger node: ${data.nodeId}`);
            for (const token in settings.triggerNodes) {
                delete settings.triggerNodes[token][data.nodeId];
            }
        });

        ipc.server.on('list:roles', (data: {guildIds: string[], token: string}, socket: any) => {
            try {
                 const client = settings.clientMap[data.token];
                if (!client || !settings.readyClients[data.token]) return;
                
                const guilds = client.guilds.cache.filter(guild => data.guildIds.includes(`${guild.id}`));
                const rolesList = [] as { name: string; value: string }[];

                for (const guild of guilds.values()) {
                    const roles = guild.roles.cache ?? ([]);
                    for (const role of roles.values()) {
                        rolesList.push({
                            name: role.name,
                            value: role.id,
                        })
                    }
                }

                ipc.server.emit(socket, 'list:roles', rolesList);
            } catch (e) {
                console.log(`${e}`);
            }
        });



        ipc.server.on('list:guilds', (data: { token: string }, socket: any) => {
            try {
                const client = settings.clientMap[data.token];
                if (!client || !settings.readyClients[data.token]) return;

                const guilds = client.guilds.cache ?? ([] as any);
                const guildsList = guilds.map((guild: Guild) => {
                    return {
                        name: guild.name,
                        value: guild.id,
                    };
                });

                ipc.server.emit(socket, 'list:guilds', guildsList);
            } catch (e) {
                console.log(`${e}`);
            }
        });



        ipc.server.on('list:channels', (data: {guildIds: string[], token: string}, socket: any) => {
            try {
                const client = settings.clientMap[data.token];
                if (!client || !settings.readyClients[data.token]) return;

                const guilds = client.guilds.cache.filter(guild => data.guildIds.includes(`${guild.id}`));
                const channelsList = [] as { name: string; value: string }[];

                for (const guild of guilds.values()) {
                    const channels = guild.channels.cache.filter((channel: any) => channel.type === ChannelType.GuildText) ?? ([] as any) as any;
                    for (const channel of channels.values()) {
                        channelsList.push({
                            name: channel.name,
                            value: channel.id,
                        })
                    }
                }

                console.log(channelsList);

                ipc.server.emit(socket, 'list:channels', channelsList);
            } catch (e) {
                console.log(`${e}`);
            }
        });




        ipc.server.on('credentials', (data: { token: string }, socket: any) => {
            const { token } = data;

            if (!token) {
                ipc.server.emit(socket, 'credentials', 'missing');
                return;
            }

            if (settings.readyClients[token]) {
                ipc.server.emit(socket, 'credentials', 'already');
                return;
            }

            if (settings.loginQueue[token]) {
                ipc.server.emit(socket, 'credentials', 'login');
                return;
            }

            settings.loginQueue[token] = true;
            try {
                const client = spawnClient(token);
                settings.clientMap[token] = client;
                if (!settings.triggerNodes[token]) settings.triggerNodes[token] = {};

                client.once('ready', () => {
                    settings.readyClients[token] = true;
                    settings.loginQueue[token] = false;
                    client.rest.setToken(token);
                    console.log(`Discord bot logged in as ${client.user?.tag} (${client.user?.id})`);
                    ipc.server.emit(socket, 'credentials', 'ready');
                });

                client.login(token).catch((err: unknown) => {
                    console.error('Discord refused the bot login', err);
                    settings.loginQueue[token] = false;
                    delete settings.clientMap[token];
                    void client.destroy();
                    ipc.server.emit(socket, 'credentials', 'error');
                });

                client.on('error', (err) => {
                    console.error('Discord client error', err);
                    settings.loginQueue[token] = false;
                    ipc.server.emit(socket, 'credentials', 'error');
                });
            } catch (err) {
                settings.loginQueue[token] = false;
                console.error('Failed to log the Discord bot in', err);
                ipc.server.emit(socket, 'credentials', 'error');
            }
        });

        // Sends a message built by the Discord Interaction node (classic or Components V2) through
        // the REST API, so the channel does not need to be in the cache. The typing loop of the
        // channel is released first: the message ends the indicator.
        ipc.server.on('request:send', (data: SendRequest, socket: any) => {
            answer(socket, data.requestId, async () => {
                const client = readyClient(data.token);
                await settings.typing.release(typingKey(data.token, data.channelId), data.executionId ?? '');
                return await client.rest.post(Routes.channelMessages(data.channelId), {
                    body: data.body,
                    ...filesOf(data.files),
                });
            });
        });

        ipc.server.on('request:typing:start', (data: TypingRequest, socket: any) => {
            answer(socket, data.requestId, async () => {
                const client = readyClient(data.token);
                const maxMs = Math.min(
                    Math.max(Number(data.maxMs) || DEFAULT_TYPING_MAX_MS, 10_000),
                    TYPING_MAX_LIMIT_MS,
                );
                await settings.typing.start(
                    typingKey(data.token, data.channelId),
                    data.executionId ?? '',
                    async () => await client.rest.post(Routes.channelTyping(data.channelId)),
                    maxMs,
                );
                return { channelId: data.channelId, typing: true, maxSeconds: maxMs / 1000 };
            });
        });

        ipc.server.on('request:typing:stop', (data: TypingRequest, socket: any) => {
            answer(socket, data.requestId, async () => {
                const wasTyping = await settings.typing.release(typingKey(data.token, data.channelId), data.executionId ?? '');
                return { channelId: data.channelId, wasTyping };
            });
        });

        ipc.server.on('request:action', (data: { token: string; requestId: string; nodeParameters: IDiscordNodeActionParameters }, socket: any) => {
            answer(socket, data.requestId, async () => {
                const client = readyClient(data.token);
                const nodeParameters = data.nodeParameters;

                // remove messages
                if (nodeParameters.actionType === 'removeMessages') {
                    const channel = await client.channels.fetch(nodeParameters.channelId);
                    if (!channel || !channel.isTextBased() || channel.isDMBased()) {
                        throw new Error('The channel was not found, or is not a server text channel');
                    }
                    await (channel as TextChannel).bulkDelete(nodeParameters.removeMessagesNumber, true);
                }

                // add or remove roles
                else if (['addRole', 'removeRole'].includes(nodeParameters.actionType)) {
                    const guild = await client.guilds.fetch(nodeParameters.guildId);
                    const guildMember = await guild.members.fetch(nodeParameters.userId as string);
                    const roles = guildMember.roles;

                    // Split the roles that are set in the parameters into individual ones or initialize as empty if no roles are set.
                    const roleUpdateIds = (typeof nodeParameters.roleUpdateIds === 'string' ? nodeParameters.roleUpdateIds.split(',') : nodeParameters.roleUpdateIds) ?? [];
                    for (const roleId of roleUpdateIds.map((id) => id.trim()).filter((id) => id !== '')) {
                        if (!roles.cache.has(roleId) && nodeParameters.actionType === 'addRole')
                            await roles.add(roleId);
                        else if (roles.cache.has(roleId) && nodeParameters.actionType === 'removeRole')
                            await roles.remove(roleId);
                    }
                }

                return { action: nodeParameters.actionType };
            });
        });

        // Sends the built message with Yes / No buttons and waits for a click on that message.
        ipc.server.on('request:confirmation', (data: ConfirmRequest, socket: any) => {
            answer(socket, data.requestId, async () => {
                const client = readyClient(data.token);
                await settings.typing.release(typingKey(data.token, data.channelId), data.executionId ?? '');

                const buttons = {
                    type: 1,
                    components: [
                        { type: 2, style: 3, custom_id: CONFIRM_YES, label: data.yesLabel || 'Yes' },
                        { type: 2, style: 4, custom_id: CONFIRM_NO, label: data.noLabel || 'No' },
                    ],
                };
                const components = Array.isArray(data.body.components) ? data.body.components : [];
                const sent = (await client.rest.post(Routes.channelMessages(data.channelId), {
                    body: { ...data.body, components: [...components, buttons] },
                    ...filesOf(data.files),
                })) as { id: string };

                const confirmed = await new Promise<boolean | null>((resolve) => {
                    const cleanup = (): void => {
                        clearTimeout(timer);
                        client.off('interactionCreate', onInteraction);
                    };
                    const onInteraction = (interaction: Interaction): void => {
                        if (!interaction.isButton() || interaction.message.id !== sent.id) return;
                        cleanup();
                        void interaction.deferUpdate().catch(() => undefined);
                        resolve(
                            interaction.customId === CONFIRM_YES
                                ? true
                                : interaction.customId === CONFIRM_NO
                                  ? false
                                  : null,
                        );
                    };
                    const timer = setTimeout(() => {
                        cleanup();
                        resolve(null); // no answer before the timeout
                    }, data.timeoutMs);
                    client.on('interactionCreate', onInteraction);
                });

                await client.rest
                    .delete(Routes.channelMessage(data.channelId, sent.id))
                    .catch(() => undefined);
                return { confirmed, messageId: sent.id };
            });
        });
    });

    ipc.server.on('error', (error: unknown) => {
        console.error('Discord (JOM) ipc bot server error', error);
    });
    ipc.server.start();
}

const CONFIRM_YES = 'jom-confirm:yes';
const CONFIRM_NO = 'jom-confirm:no';

interface OutgoingFile {
    name: string;
    data: string;
    contentType?: string;
}

interface SendRequest {
    token: string;
    requestId: string;
    /** The n8n execution: it releases its own Start Typing in the channel. */
    executionId?: string;
    channelId: string;
    body: Record<string, unknown>;
    files?: OutgoingFile[];
}

interface ConfirmRequest extends SendRequest {
    timeoutMs: number;
    yesLabel?: string;
    noLabel?: string;
}

interface TypingRequest {
    token: string;
    requestId: string;
    executionId?: string;
    channelId: string;
    maxMs?: number;
}

/** Files travel over IPC as base64. */
function filesOf(files: OutgoingFile[] | undefined): { files?: RawFile[] } {
    const raw = (files ?? []).map((file) => ({
        name: file.name,
        data: Buffer.from(file.data, 'base64'),
        ...(file.contentType ? { contentType: file.contentType } : {}),
    }));
    return raw.length > 0 ? { files: raw } : {};
}

/** Typing loops are per bot and channel; the token is hashed so it never sits in a map key. */
function typingKey(token: string, channelId: string): string {
    return `${createHash('sha256').update(token).digest('hex')}:${channelId}`;
}
