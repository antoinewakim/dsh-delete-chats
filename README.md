# Delete chats in DeepSeek Harness

DeepSeek Harness can archive a chat but not delete it. This add-on puts a **Delete** option in every chat's `…` menu.

![The Delete option in a chat's menu](https://raw.githubusercontent.com/antoinewakim/dsh-delete-chats/main/screenshot.jpg)

## Install

1. In DeepSeek Harness, click **Plugins** on the left.
2. Click **Add plugin** and paste this:

   ```
   https://github.com/antoinewakim/dsh-delete-chats/releases/download/v3.1.0/dsh-delete-chats.tgz
   ```

3. Install it, then choose **Enable now**.

If Delete doesn't show up, restart the app.

## Use

Click `…` next to a chat (or right-click it) → **Delete** → **Delete**. This cannot be undone.

## What gets deleted

For the chat and its subagent and side chats:

- The conversation itself, in `.dsh/sessions`
- Attached images and files that no other chat uses
- Its cached copies, and its text in the app's search index
- Long tool outputs saved in the system's temporary folder
- Unsent drafts

An attachment that another chat uses stays until the last of those chats is deleted. If another chat's file is damaged, the add-on cannot tell what it uses, so it keeps the attachments and says so.

## What stays

- Files the AI made or changed in your own folders, and scheduled tasks
- Forks of the chat
- Anything already sent to an online AI provider, and your own backups
- Chats that v1.0.0 moved to `.dsh/session-trash`, until you empty that folder yourself

This is normal deletion, not secure erasing: recovery software may still find pieces on the disk.

## Good to know

- An open chat is closed first. If it does not stop in time, nothing is deleted and you can try again.
- Deleting a running chat stops it.
- Subagent chats go with their main chat. Forked chats stay.
- Made for DeepSeek Harness 0.4 (0.4.0-rc.2 and later). On 0.2, use [v2.0.0](https://github.com/antoinewakim/dsh-delete-chats/releases/tag/v2.0.0). Tested on Windows.

## Uninstall

**Plugins** → Delete chats add-on (`dsh-delete-chats`) → uninstall.

## License

MIT. Unofficial; not made by DeepSeek.
