# Delete chats in DeepSeek Harness

DeepSeek Harness can archive a chat but not delete it. This add-on puts a **Delete** option in every chat's `…` menu.

![The Delete option in a chat's menu](https://raw.githubusercontent.com/antoinewakim/dsh-delete-chats/main/screenshot.jpg)

> **Not in a release yet:** the v1.0.0 download below still moves chats to a `session-trash` folder and offers Undo. The permanent delete described here is on `main`.

## Install

1. In DeepSeek Harness, click **Plugins** on the left.
2. Click **Add plugin** and paste this:

   ```
   https://github.com/antoinewakim/dsh-delete-chats/releases/download/v1.0.0/dsh-delete-chats.tgz
   ```

3. Install it, then choose **Enable now**.

If Delete doesn't show up, restart the app.

## Use

Click `…` next to a chat (or right-click it) → **Delete** → **Delete**. This cannot be undone.

## What gets deleted

- The chat's folder in `.dsh/sessions`
- Its cached copy in `.dsh/storages/session_projcache`
- The same for its subagent chats

Attachments stay, because chats can share them, and the chat's id stays in the app's archived list. Chats that v1.0.0 moved to `.dsh/session-trash` stay there until you empty that folder yourself.

## Good to know

- An open chat is closed first. If it does not stop within 10 seconds, its files are deleted as soon as it does, or the next time the app starts.
- Deleting a running chat stops it.
- Subagent chats go with their main chat. Forked chats stay.
- Made for DeepSeek Harness 0.2 (0.2.2-rc.5 and later). Tested on Windows.

## Uninstall

**Plugins** → Delete chats add-on (`dsh-delete-chats`) → uninstall.

## License

MIT. Unofficial; not made by DeepSeek.
