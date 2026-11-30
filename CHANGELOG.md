# Changelog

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
