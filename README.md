# n8n-nodes-discord

Discord nodes for [n8n](https://n8n.io): a **Discord Trigger** on messages, reactions, roles and
members, and a **Discord Interaction** node that shows the bot as typing and answers with a classic
message or a **Components V2** message (containers, sections, galleries…).

Version 1 is based on [n8n-nodes-discord-trigger](https://github.com/katerlol/n8n-discord-trigger)
by katerlol (MIT): same bot-in-n8n design and the same trigger, plus typing, replies and the message
builder of this package. Versions 0.1.x (Discord Bot / Discord Bot Trigger nodes) are replaced.

> **Self-hosted n8n only**, in regular mode (one n8n process). Install it from
> **Settings → Community Nodes** with `@justonemonkey/n8n-nodes-discord`.
> It uses the same credential type as n8n-nodes-discord-trigger (**Discord Bot Trigger API**), so
> the credentials made for it work here. Both packages can be installed together: each runs its own
> bot on its own IPC socket.

## Credentials

1. Create an application at <https://discord.com/developers/applications>, open **Bot**, then
   **Reset Token** and copy the token.
2. On the same page, turn on the three **Privileged Gateway Intents** (Server Members, Presence,
   Message Content): the bot asks for them at login.
3. Invite the bot with the `bot` scope and the permissions your workflows need (View Channels,
   Send Messages, Read Message History; Manage Messages / Manage Roles for the actions).
4. In n8n, create a **Discord Bot Trigger API** credential and paste the token (or reuse the one
   made for n8n-nodes-discord-trigger: only its Bot Token is used).

The bot logs in inside n8n the first time a node of this package uses the credential, and stays
online while n8n runs.

## Discord Trigger

| Type | Starts the workflow when |
|---|---|
| Message | a message is sent in a server channel the bot can read |
| Direct Message | a direct message is sent to the bot |
| Reaction Add / Remove | a reaction is added to or removed from a message |
| Role Add / Update / Delete | a role is created, changed or deleted |
| User Join / Leave / Update | a member joins, leaves or is updated |

Messages can be filtered by server, channel, role, a pattern (Bot Mention, Contains, Starts With,
Ends With, Equals, Regex, Every) and whether they reply to another message. Messages of other bots
are ignored unless **Trigger on Other Bot Input** is on.

A message item has `id`, `content`, `channelId`, `guildId`, `authorId`, `authorName`, `timestamp`,
the replied message (`referenceId`, `referenceContent`…) and `attachments`.

## Discord Interaction

| Type | What it does |
|---|---|
| **Typing** | **Start Typing** keeps "is typing…" on in the channel; **Stop Typing** ends it |
| **Message** | sends a message, or a reply when **Reply To Message ID** is set |
| **Confirmation** | sends a message with Yes / No buttons; outputs confirm, cancel or no response |
| **Action** | removes the last messages of a channel, or adds / removes roles of a member |

To answer a message of the trigger, set **Channel** to its `channelId` and **Reply To Message ID**
to its `id` (drag them from the input panel).

### Typing until the answer is sent

```
Discord Trigger → Interaction (Typing: Start) → your AI agent / HTTP calls → Interaction (Message)
```

Discord shows "is typing…" for about 10 seconds per call and cannot hide it on demand, so Start
Typing renews it every 8 seconds. It stops:

- when the same execution sends a message or a confirmation in that channel, which also hides the
  indicator at once;
- at **Stop Typing** on that channel in the same execution, for a branch that sends nothing (the
  indicator then fades within 10 seconds);
- after the **Maximum Duration** (120 s by default, 900 s at most), even if the workflow failed.

Typing is held per execution: when several messages of one channel are handled at once, the bot
keeps typing until each execution has answered, and one that fails only keeps it typing until its
own maximum duration. Typing passes the incoming item through, so the next nodes still see the
trigger data.

### Building messages

- **Build in the Editor**: content, up to 10 embeds, rows of buttons or select menus, a poll; or,
  with **Components V2**, a list of layout blocks (Container, Text, Section with a button or
  thumbnail, Media Gallery, Separator, Buttons, Select, File). A **Container** has its own Add Block
  list for the blocks inside it.
- **JSON**: paste a raw Discord message payload, e.g. from <https://discord.builders>.
- **Files**: from binary properties or URLs, referenced in embeds and blocks as
  `attachment://<file name>`.
- Discord limits (40 components, 5 rows, 10 embeds, 6000 embed characters…) are checked before
  sending, with the faulty block named in the error.
- Buttons and select menus you add are sent, but nothing in this package reacts to their clicks
  yet: link buttons work, and **Confirmation** is the way to wait for an answer.

## How it works

The Discord bot runs inside the main n8n process, one client per bot token. The nodes talk to it
over a local IPC socket of their own (`node-ipc`, appspace `justonemonkey-discord.`), and every
request gets exactly one answer, so parallel executions never mix their results.

## Credits

Based on [n8n-nodes-discord-trigger](https://github.com/katerlol/n8n-discord-trigger) by katerlol,
under the MIT license.

## License

[MIT](LICENSE.md)
