# n8n-nodes-discord

Discord bot nodes for [n8n](https://n8n.io) built on [discord.js](https://discord.js.org) 14.27.0.
Every gateway event of a bot is available as a trigger, and all triggers of a bot token share
**one** gateway connection.

> **Self-hosted n8n only.** The package depends on discord.js, so it cannot be verified for n8n
> Cloud. Install it from **Settings → Community Nodes** with `@justonemonkey/n8n-nodes-discord`.
> Supported deployment: regular mode (one n8n process).

## Credentials

1. Create an application at <https://discord.com/developers/applications>, open **Bot**, then
   **Reset Token** and copy the token.
2. Invite the bot with the `bot` scope and the permissions your workflows need
   (View Channels, Read Message History; View Audit Log for audit log events).
3. In n8n, create a **Discord Bot API** credential and paste the token.
4. Privileged intents (Server Members, Presence, Message Content) must be enabled **both** in the
   credential and in the Developer Portal (**Bot → Privileged Gateway Intents**). If they differ,
   Discord refuses the connection and the workflow activation shows which one to fix.

The credential also sets the bot status shown at login and the message cache used to include the
previous version of edited or deleted messages.

## Discord Bot Trigger

Choose one of 95 events, grouped by category: messages, members, server, roles, channels, threads,
voice, stage, expressions, invites, scheduled events, AutoMod, monetization, bot connection status,
plus **Raw: Any Gateway Event** for any packet.

Derived events save filtering work: **Member: Role Added / Role Removed / Timed Out / Started
Boosting / Stopped Boosting / Nickname Changed**, **Voice: Member Joined / Left / Moved Channel**,
**Voice: Stream Started / Ended**, **Message: Bot Mentioned**, **Message: Direct Message Received**.

Filters adapt to the selected event: servers, channels (threads and categories included), users,
roles, bots, webhooks, system messages, DM or server only, content (contains, equals, starts with,
regular expression), mention of the bot, attachments, emojis, audit log action types, channel types,
connection statuses, gateway event types. Events caused by the bot itself are ignored by default.

### Output

Data follows the [Discord API format](https://discord.com/developers/docs) (snake_case):

| Field | Content |
|---|---|
| `event` | Event name, e.g. `messageUpdate` |
| `data` | Payload sent by Discord |
| `old` | Previous state for updates and deletions (`null` when it was not cached) |
| `changes` | Top-level fields that changed in an update |
| `partial` | `true` when the previous state was unknown |
| `guild_id`, `channel_id` | Where the event happened |
| `raw` | Unmodified gateway packet (option **Include Raw Packet**) |

## Discord Bot (actions)

The **Discord Bot** node appears in the nodes panel together with the trigger, under one
**Discord Bot** entry with its actions and triggers.

| Resource | Operations |
|---|---|
| Message | Send (channel, thread or DM), Reply, Forward, Edit, Delete, Delete Many, Get, Get Many, Search, Crosspost, Pin, Unpin, Get Pins, React, Remove Reaction, Get Reaction Users, Suppress Embeds, Remove Attachments, Start Thread, End Poll, Get Poll Voters, Send Typing, Send Voice Message |
| Bot | Set Presence, Get Bot User, Update Bot Profile, Get Application, Get Gateway Info, Get Connection Status |
| Utility | Format Mention, Format Timestamp, Format Text, Escape Markdown, Decode Snowflake, Build / Parse Message Link, Calculate Permissions, Build CDN URL (no credential needed) |

### Building messages

- **Build in the Editor**: content, up to 10 embeds, rows of buttons or select menus, a poll —
  or, with **Components V2**, a list of layout blocks (Container, Text, Section with a button or
  thumbnail, Media Gallery, Separator, Buttons, Select, File).
- **JSON**: paste a raw Discord message payload, e.g. from <https://discord.builders>.
- **Files**: from binary properties or URLs, referenced in embeds and blocks as
  `attachment://<file name>`.
- Discord limits (40 components, 5 rows, 10 embeds, 6000 embed characters…) are checked before
  sending, with the faulty block named in the error.

Button and select **Custom IDs** are what the Discord Bot Trigger routes on (Phase 2b).

Channels, servers and messages can be picked from a list, typed as IDs, or pasted as Discord links
(right-click → Copy Message Link).

## How the connection works

- One gateway session per bot token, shared by every trigger, whatever the credential used.
- The bot comes online when the first trigger activates and goes offline 30 seconds after the last
  one stops (saving a workflow does not reconnect it).
- Activate a workflow with **Bot: Connection Status Changed** to keep the bot online and be notified
  of reconnections and errors.
- Editing the credential (intents, status, cache) reconnects the bot with the new settings; the other
  active workflows using that credential are reactivated automatically by n8n.
- With the Server Members intent, the bot loads every member of each server after connecting, so
  member events (role added, timeout, nickname…) include the previous state from the first change.
- Actions use the REST API and do not connect the gateway, except **Bot → Set Presence**: without an
  active trigger, the bot goes offline a minute later and the presence is lost (`kept_online: false`).
  Each such call opens a new gateway session, and Discord resets the token after 1000 sessions a day:
  keep a trigger active instead of setting the presence on a short schedule.

## Roadmap

Interactions (button, select and modal routing in the trigger, Send & Wait), slash commands,
full REST coverage and voice. See `docs/superpowers/specs/2026-10-01-discord-bot-nodes-design.md`.

## License

[MIT](LICENSE.md)
