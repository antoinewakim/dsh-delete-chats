# Delete chats in DeepSeek Harness

DeepSeek Harness can archive a chat but not delete it. This add-on puts a **Delete** option in every chat's `…` menu.

![The Delete option in a chat's menu](https://raw.githubusercontent.com/antoinewakim/dsh-delete-chats/main/screenshot.jpg)

## Install

1. In DeepSeek Harness, click **Plugins** on the left.
2. Click **Add plugin** and paste this:

   ```
   https://github.com/antoinewakim/dsh-delete-chats/releases/download/v1.0.0/dsh-delete-chats.tgz
   ```

3. Install it, then choose **Enable now**.

If Delete doesn't show up, restart the app.

## Use

Click `…` next to a chat (or right-click it) → **Delete** → **Delete**. Clicked by mistake? Press **Undo** in the message that pops up.

## Where deleted chats go

Into a `session-trash` folder, so nothing is lost by accident:

- Windows: `C:\Users\<you>\.dsh\session-trash`
- Mac and Linux: `~/.dsh/session-trash`

**Deleted chats keep using disk space until you empty that folder yourself.**

To bring one back later, close the app, open the chat's folder in `session-trash` and look at `restore.json`. For each item, move `name` back to its `from` location (dropping the number at the front). The chat will be under your archived chats.

## Good to know

- A chat you've opened since starting the app leaves your list at once, but its files move the next time the app starts.
- Deleting a running chat stops it.
- Subagent chats go with their main chat. Forked chats stay.
- Made for DeepSeek Harness 0.2 (0.2.2-rc.5 and later). Tested on Windows.

## Uninstall

**Plugins** → Delete chats add-on (`dsh-delete-chats`) → uninstall. Your trash folder stays.

## License

MIT. Unofficial; not made by DeepSeek.
