# Changelog

## 1.0.3 — 2026-12-01

- The bot now starts whenever a node of the package needs it. It used to be skipped when n8n was
  launched by a parent process (`process.send` set), and then no message ever reached the trigger.
- The n8n log says when the trigger's bot is logged in; IPC server errors are logged.

## 1.0.2 — 2026-12-01

- Discord Trigger: every filter is read with its default, so a trigger left on its default type
  (Message) no longer ignores every message; the n8n log shows what each trigger listens to.

## 1.0.1 — 2026-12-01

- The credential is **Discord Bot Trigger API** (`discordBotTriggerApi`), the same type as
  n8n-nodes-discord-trigger, instead of JOM Discord Bot API. Only its Bot Token is used.

## 1.0.0 — 2026-11-30

Rebuilt on [n8n-nodes-discord-trigger](https://github.com/katerlol/n8n-discord-trigger) 0.8.0 (MIT):
the Discord Bot and Discord Bot Trigger nodes of 0.1.x are replaced.

- Discord Trigger (messages, direct messages, reactions, roles, members) and Discord Interaction
  nodes, with a new **JOM Discord Bot API** credential (bot token only). The 0.1.x credential used
  the name of n8n's own Discord credential (`discordBotApi`).
- Interaction → Typing: Start Typing (kept on until the bot answers in the channel, Stop Typing or
  a maximum duration) and Stop Typing.
- Interaction → Message and Confirmation: classic, Components V2 or JSON messages, sent or as a
  reply.
- Own IPC socket, so the package runs next to n8n-nodes-discord-trigger; one answer per request.

## 0.1.1 — 2026-11-30

- First release published from GitHub Actions with npm provenance.

## 0.1.0 — 2026-11-30

- Discord Bot API credential with privileged intents, initial presence and message cache settings.
- Shared gateway connection per bot token (discord.js 14.27.0).
- Discord Bot Trigger with 98 events, derived events, previous-state snapshots and filters.
- Discord Bot action node: Message (24 operations), Interaction (11), Bot (6) and Utility (9) resources.
- Interaction events in the trigger (buttons, select menus, modals) with custom ID routing rules,
  templates, acknowledgement strategies and one output per rule.
- Message → Send and Wait: approval, custom buttons, select menu or form, Timeout output first.
- Message builder for classic messages, Components V2 blocks and raw JSON, with files and options.
- Modal builder for every modal field type (Show Modal, trigger acknowledgement, Send and Wait forms).
- Trigger events listed under the Discord Bot app in the nodes panel.
- Message → Send Typing: Keep Typing option, and a new Stop Typing operation.
