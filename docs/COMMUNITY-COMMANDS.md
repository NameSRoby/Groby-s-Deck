# Community commands

Connect the broadcaster account under **Twitch Integration → Connection**. Grant **Read chat commands** to receive commands and **Send chat replies** for answers. Check the permissions for each feature below. Test from an account with the listed role. Commands that edit your channel or saved data take effect immediately.

| Command | Access | Behavior |
| --- | --- | --- |
| `!command add hello Hello ${sender}!` | Moderator/broadcaster | Creates an enabled chat reply for everyone, including variable syntax. |
| `!command edit hello Replacement reply` | Moderator/broadcaster | Replaces a simple reply; keeps roles, aliases and cooldowns. Multi-action flows remain editable in the app. |
| `!command delete hello` | Moderator/broadcaster | Deletes the saved custom command. Broadcaster-only commands require the broadcaster. |
| `!title New stream title` | Moderator/broadcaster | Changes the title; requires Stream title & category authorization. |
| `!category Stardew Valley` | Moderator/broadcaster | Searches Twitch categories and resolves a close match. Ambiguous/weak matches return suggestions without changing the category. |
| `!setgame Stardew Valley` | Moderator/broadcaster | Alias for `!category`. |
| `!followage` / `!followage @name` | Everyone | Reads the current follow date; requires Followers & events authorization. Unfollowing and refollowing can change this date. |
| `!watchtime` / `!watchtime @name` | Everyone | Shows imported minutes plus locally estimated chat-presence time. |
| `!points` / `!points @name` | Everyone | Shows imported point balance plus local loyalty earnings. |
| `!quote add Quote text` | Moderator/broadcaster | Appends a quote and returns its number. |
| `!quote` / `!quote 12` | Everyone | Random quote or a numbered quote. |
| `!deletequote 12` | Moderator/broadcaster | Deletes a quote; numbers immediately become contiguous again. |

Existing saved custom commands take precedence over these defaults, except the reserved !command management route. A leading ! on the managed command name is optional. Built-in names cannot be replaced through !command. Commands have a five-second per-user cooldown, a bounded work queue and duplicate-message protection. Twitch writes are not blindly retried.

## Watchtime and resource usage

Open **Twitch Integration → Watchtime & points → Track watchtime for**. Choose **Followers** or **Followers who have subscribed before** and save. The second choice removes records without verified subscription history. **Off** preserves saved records, pauses tracking and silences the built-in `!watchtime` and `!points` replies.

With chat presence access, eligible chatters present at consecutive five-minute samples while live receive estimated time. This measures chat presence. It cannot verify video viewing or recover missed samples. A confirmed unfollow removes the record.

The tracker earns ten local points per ten credited minutes. Imported spendable points are kept separately from historical minutes: gifts, spending and bonuses make point-to-time conversion unreliable. Imported StreamElements watchtime is therefore taken from its watchtime leaderboard directly.

Set **Runtime history storage cap** to control retention. At the cap, the least recently active users across accounts are removed first. Quotes and settings are separate.

## Editing saved quotes

Open **Twitch Integration > Quotes** for the numbered list. Clear **Enable quote commands in Twitch chat** to stop chat commands while keeping the editor available. Search by text, number, category or adding user. Edit changes only the quote text and keeps its metadata. Delete asks for confirmation and immediately renumbers the remaining quotes. If someone changed or deleted a quote since the list loaded, Core rejects the stale edit instead of changing the wrong row. Imports are in the collapsed **Import quotes** section.

## Importing quotes without sharing secrets

StreamElements' quotes API requires account authorization. Groby’s Deck does not ask you to extract browser cookies, passwords or bearer tokens.

1. Open [StreamElements Quotes](https://streamelements.com/dashboard/bot/quotes) in your normal signed-in browser.
2. Copy the quote rows, including their numbers, dates, categories and usernames, into **Twitch Integration > Quotes**. Plain one-quote-per-line lists also work.
3. Select **Preview quotes**. The importer separates metadata, sorts source numbers from oldest to newest, and shows editable quote text with its original details. Uncheck any row you do not want.
4. Preview edits again, then select **Import selected quotes**.

The import stays local and does not alter StreamElements. Repeated quote text is skipped even when pasted in a different batch. Original source numbers, date labels, category and adding user are retained as metadata; dates such as "three weeks ago" are not converted into invented timestamps. Quotes receive contiguous Groby’s Deck numbers; deleting one renumbers the remaining quotes. Quotes can contain up to 2,000 characters. Full originals are stored; a chat reply longer than Twitch's message limit ends in an ellipsis. Quote text is plain text and never runs command variables.

Sources: [Twitch API reference](https://dev.twitch.tv/docs/api/reference/), [Get Chatters](https://dev.twitch.tv/docs/api/reference/chat), [StreamElements loyalty/watchtime](https://docs.streamelements.com/loyalty), [StreamElements quotes](https://docs.streamelements.com/chatbot/quotes).
