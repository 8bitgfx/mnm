# chat

Shared tasks in Discord and Slack. Everybody has a bot of their own, which runs in their own MnM; all are in the same server. The repository stays the truth (`../tasks/`): a chat shows it and brings orders. Only MnM's buttons, forms and commands, and messages that mention the bot, are ever looked at.

- `bot.mjs`: who may ask for what, what is done about it, what is told and what is caught up with. It doesn't know which chat it is. `post.mjs`: what a task looks like, in words and buttons.
- `discord.mjs`, `slack.mjs`: turn that into what each of them takes, and their clicks and mentions into ours.
- `gateway.mjs` and `socket.mjs`: the connection of a person's own Discord bot or Slack app. `wire.mjs`: a connection that comes back by itself.
- `fitin.mjs`: a small AI looks at the server before MnM makes its place there, and picks a name, a group and tags that go with it.
- `account.mjs`: which bots and projects are connected, the approved people, and the keys.
