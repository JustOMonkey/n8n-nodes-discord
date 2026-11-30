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

Pick one **Event** in a single list sorted by category ("Message: Created", "Server: Member Joined"…).
The categories follow the
[gateway events of the Discord documentation](https://docs.discord.com/developers/events/gateway-events#receive-events):

| Category | Events |
|---|---|
| Bot | Ready, Resumed, Reconnecting, Disconnected, Invalid Session, Error, Rate Limited, Any Gateway Event |
| Application Command | Permissions Updated |
| Auto Moderation | Rule Created / Updated / Deleted, Action Executed |
| Channel | Created, Updated, Deleted, Pins Updated, Info |
| Entitlement | Created, Updated, Deleted |
| Server | Bot Added / Removed, Updated, Available Again, Unavailable, Audit Log Entry Created, Member Banned / Unbanned, Integrations Updated, Members Chunk Received, Member Joined / Updated / Left, Member Role Added / Removed, Member Timed Out, Member Started / Stopped Boosting, Member Nickname Changed, Role Created / Updated / Deleted, Emoji and Sticker Created / Updated / Deleted |
| Scheduled Event | Created, Updated, Deleted, User Subscribed / Unsubscribed |
| Soundboard | Sound Created / Updated / Deleted, Sounds Updated, Sounds Received |
| Integration | Created, Updated, Deleted |
| Interaction | Button Clicked, Select Menu Used, Modal Submitted, Slash Command, User Context Command, Message Context Command |
| Invite | Created, Deleted |
| Message | Created, Updated, Deleted, Bulk Deleted, Reaction Added / Removed, All Reactions Removed, Emoji Reactions Removed, Poll Vote Added / Removed, Bot Mentioned, Direct Message Received |
| Presence | Presence Updated |
| Stage Instance | Started, Updated, Ended |
| Subscription | Created, Updated, Deleted |
| Thread | Created, Updated, Deleted, List Synced, Bot Membership Updated, Members Updated |
| Typing | Typing Started |
| User | Profile Updated |
| Voice | State Updated, Server Updated, Effect Sent, Channel Status Updated, Channel Start Time Updated, Member Joined / Left / Moved Channel, Stream Started / Ended |
| Webhooks | Updated |

That is 108 events. 76 are one Discord gateway packet each, under the name Discord gives it. The 25
labelled **(derived)** are computed by this package to save you filtering: Message → Bot Mentioned,
Direct Message Received; Server → Available Again, Unavailable, the Member role, timeout, boost and
nickname events, Emoji and Sticker events; Voice → Member Joined / Left / Moved Channel, Stream
Started / Ended; Bot → Reconnecting, Disconnected, Invalid Session, Error. The 6 Interaction events
are kinds of the `INTERACTION_CREATE` packet. **Bot → Any Gateway Event** passes every packet,
including types added by Discord later.

Filters adapt to the selected event: servers, channels (threads and categories included), users,
roles, bots, webhooks, system messages, DM or server only, content (contains, equals, starts with,
regular expression), mention of the bot, attachments, emojis, audit log action types, channel types,
gateway event types. Events caused by the bot itself are ignored by default.

### Buttons, select menus and modals

The **Interaction: Button Clicked / Select Menu Used / Modal Submitted** events receive the
components of messages sent by the bot.

- **Routing → Rules**: one output per rule on the custom ID — equals, starts with, template
  (`vote:{choice}:{id}` fills `$json.params.choice` and `$json.params.id`) or regular expression —
  plus an optional Fallback output. One Yes/No message can drive two different branches.
- **Acknowledge**: Discord needs an answer within 3 seconds, sent by the bot before the workflow
  runs — Defer Update (default, silent), Defer Reply, Reply with a message, Show Modal, or Workflow
  Responds (the workflow answers with the **Interaction** actions; the bot defers automatically
  after 2.5 seconds otherwise). Rules can override it.
- Each interaction goes to **one** trigger only: a workflow listening for a test event first, then
  the most specific rule (equals, template, starts with, regular expression, fallback).
- User and role filters refuse an interaction with an optional private message (Options → Not
  Allowed Reply).

### Commands

The **Command: Slash / User Context / Message Context** events handle the application commands of
the bot. One trigger handles one command.

- **Register Command** creates or updates the command when the workflow is activated: the trigger
  compares it with the one on Discord and sends it only if it changed. If Discord refuses the
  definition, the activation fails with Discord's message. **Existing Command** registers nothing and
  only routes the command you name.
- Define flat options (text, number, user, channel, role, attachment…) in the editor, with choices,
  limits and autocomplete. Turn on **Advanced Mode** to build subcommands and subcommand groups in
  the editor instead: each entry is a Subcommand (with its options) or a Subcommand Group (with its
  subcommands). Deeply nested forms are cramped in n8n; **Options Mode → JSON** accepts raw Discord
  option objects, and `n8n_suggestions` on an autocomplete option gives static suggestions.
- **Scope**: global (takes a moment to appear) or a list of servers (instant). **Delete on
  Deactivation** removes the command from Discord when the workflow stops; it is off by default, and
  saving a workflow also deactivates it.
- **Routing → Rules** match the command path (`config set`), like custom IDs for buttons. The default
  **Acknowledge** is Defer Reply; Show Modal opens a form whose submission arrives through an
  **Interaction: Modal Submitted** trigger.
- **Autocomplete**: suggestions written in the option are filtered by the bot as the user types.
  Options without suggestions need **Autocomplete Output**: they go to an extra output and the
  workflow answers with **Interaction → Autocomplete Choices**. After 2.5 seconds without an answer the
  bot sends an empty list.
- The item has `command` (`name`, `path`, `id`), flat `options`, `focused` (autocomplete) and
  `target` (the user, member or message of a context menu command).

For Discord to send interactions to the bot, leave **Interactions Endpoint URL** empty in the Developer
Portal.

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
| Message | Send (channel, thread or DM), Reply, Forward, Edit, Delete, Delete Many, Get, Get Many, Search, Crosspost, Pin, Unpin, Get Pins, React, Remove Reaction, Get Reaction Users, Suppress Embeds, Remove Attachments, Start Thread, End Poll, Get Poll Voters, Send Typing (once or Keep Typing), Stop Typing, Send Voice Message, Send and Wait |
| Command | Create, Edit, Get, Get Many, Delete, Overwrite All (global or one server) |
| Interaction | Reply, Defer Reply, Defer Update, Update Message, Autocomplete Choices, Show Modal, Edit / Get / Delete Reply, Send / Edit / Delete Follow-Up |
| Bot | Set Presence, Get Bot User, Update Bot Profile, Get Application, Get Gateway Info, Get Connection Status |
| Server | Get, Get Many, Get Preview, Update, Set MFA Level, Leave, Delete, Update Incident Actions, Get Audit Log, Get Many Integrations, Delete Integration, Get Vanity URL, Get Voice Regions, Get / Update Widget (and Settings), Get Widget Image, Get / Update Onboarding, Get / Update Welcome Screen, Get Prune Count, Prune, Get Many / Create / Sync / Update / Delete Template |
| Member | Get, Get Many, Search, Update, Update Bot Profile (in one server), Add / Remove / Set Roles, Disconnect From Voice, Kick, Ban, Bulk Ban, Unban, Get Ban, Get Many Bans, Timeout, Remove Timeout, Add to Server |
| Role | Create, Get, Get Many, Update, Delete, Reposition, Get Member Counts |
| User | Get, Get Current, Create DM |
| Utility | Format Mention, Format Timestamp, Format Text, Escape Markdown, Decode Snowflake, Build / Parse Message Link, Calculate Permissions, Build CDN URL (no credential needed) |

### Servers, members, roles and users

These resources use the REST API only: they work without the Gateway.

- **Reason** on the operations that write to the audit log appears in the server's audit log.
- **Update Fields**: only the fields you add are sent. An added field left empty clears the value
  where Discord allows it (nickname, icon, AFK channel…). **Additional Body (JSON)** adds any other
  field of the Discord request.
- Images (icon, avatar, banner) take a binary property name, an image URL or a data URI (PNG, JPEG,
  GIF or WebP, checked by content). An image URL is downloaded by your n8n server, like any other
  URL you give to a node.
- Listing members needs the **Server Members** intent; the member picker shows an empty list without it.
- Server, Member, Role and User open on **Get**, so a new node never starts on a write operation.
- To send a direct message, use **User → Create DM**, then **Message → Send**, or **Message → Send** with
  *Send To: User*.

### Building messages

- **Build in the Editor**: content, up to 10 embeds, rows of buttons or select menus, a poll —
  or, with **Components V2**, a list of layout blocks (Container, Text, Section with a button or
  thumbnail, Media Gallery, Separator, Buttons, Select, File). Add Block offers every block; a
  **Container** has its own Add Block list for the blocks inside it (containers do not nest).
- **JSON**: paste a raw Discord message payload, e.g. from <https://discord.builders>.
- **Files**: from binary properties or URLs, referenced in embeds and blocks as
  `attachment://<file name>`.
- Discord limits (40 components, 5 rows, 10 embeds, 6000 embed characters…) are checked before
  sending, with the faulty block named in the error.

Button and select **Custom IDs** are what the Discord Bot Trigger routes on. The **Interaction**
operations default to `$json._interaction` of the trigger item and adapt to what was already
sent: Reply edits a deferred reply, or sends a follow-up when the interaction was answered.

### Send and Wait

**Message → Send and Wait** sends a message with Approve / Decline buttons, custom buttons, a
select menu or a form (a button opening a modal), pauses the execution and continues on the
output of the answer: **Timeout** first, then one output per answer. The answer item has
`choice`, `label`, `values` (select), `fields` (form), `user` and `member`.

- **Message Components** waits for any interaction on the message you build above, whatever its
  layout: rows, or Components V2 blocks, containers and section buttons. Every button (except Link
  and Premium) and every select menu (text, user, role, mentionable, channel) gets its own output,
  named by its label or placeholder, in the order of the editor. A select menu answers with the
  options picked in it, in `values`; the custom ID you may set is returned as `choice`. It needs
  **Build in the Editor** (a JSON message has no components the node can list).
- Only the users and roles listed may answer; others get a private message.
- n8n also offers it to AI agents as a **Human in the Loop** tool (Approve / Decline): the agent's
  message is sent with the buttons and the answer goes back to the agent.
- After the answer, the buttons are disabled with "✅ answer — by @user", the message is deleted,
  or left as is.
- Needs n8n 2.41 or later, in regular mode. The bot must be online to receive the click: the node
  keeps it connected while it waits, and after a restart of n8n a Discord Bot Trigger must be
  active on the same bot. Forms are kept in memory and expire with a restart.

### Keep Typing

Discord shows "is typing…" for about 10 seconds per call and has no way to hide it. With **Keep
Typing** on, **Message → Send Typing** returns at once and renews the indicator every 8 seconds
while the next nodes run (an AI agent, an HTTP call…). The renewal stops:

- when the bot sends a message in that channel (Send, Reply, Forward, Voice Message, Send and
  Wait), which also hides the indicator at once;
- at **Message → Stop Typing** on that channel, for a branch that sends nothing (the indicator
  then fades within 10 seconds);
- after the **Maximum Duration** (120 s by default, 900 s at most), even if the workflow failed.

Replies to slash commands and buttons don't go to the channel and don't stop it: use Stop Typing.
The loop lives in the n8n process: in queue mode, Stop Typing must run on the same worker,
otherwise the maximum duration ends it.

Channels, servers and messages can be picked from a list, typed as IDs, or pasted as Discord links
(right-click → Copy Message Link).

## How the connection works

- One gateway session per bot token, shared by every trigger, whatever the credential used.
- The bot comes online when the first trigger activates and goes offline 30 seconds after the last
  one stops (saving a workflow does not reconnect it).
- Any active trigger keeps the bot online. **Bot → Ready** says so explicitly: it fires once when the
  workflow starts, then at every new connection (**Bot → Resumed** after a short interruption), so
  "Bot → Ready, then Bot → Set Presence" is the basic always-online workflow. **Reconnecting**,
  **Disconnected**, **Invalid Session** and **Error** report the connection problems.
- Editing the credential (intents, status, cache) reconnects the bot with the new settings; the other
  active workflows using that credential are reactivated automatically by n8n.
- With the Server Members intent, the bot loads every member of each server after connecting, so
  member events (role added, timeout, nickname…) include the previous state from the first change.
- Actions use the REST API and do not connect the gateway, except **Bot → Set Presence**: without an
  active trigger, the bot goes offline a minute later and the presence is lost (`kept_online: false`).
  Each such call opens a new gateway session, and Discord resets the token after 1000 sessions a day:
  keep a trigger active instead of setting the presence on a short schedule.

## Roadmap

The rest of the REST coverage (channels, threads, invites, webhooks, emojis, stickers, soundboard,
scheduled events, stages, AutoMod, polls, application) and voice; Launch Activity and Entry Point commands are postponed. See `docs/superpowers/specs/2026-10-01-discord-bot-nodes-design.md`.

## License

[MIT](LICENSE.md)
