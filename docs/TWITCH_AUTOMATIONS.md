# Twitch rewards, events and timers

## Custom command syntax

Use the [command language guide](COMMAND-VARIABLES.md) for the canonical syntax, saved values, random choices, conditions and complete editable recipes. The in-app **Syntax & examples** table and **Insert variable** picker share the same reference. Preview never posts chat or saves records.

The D20 arena is a data-only example: every roll, difficulty adjustment, outcome, XP award and story is editable public syntax. Self-fights do not change XP, wins, losses, ratings or streaks. The automated stress test recreates it with all fight-specific backend modules blocked.

**Seasons & records** includes disabled examples for two-month calendar seasons, a confirmed manual XP reset and archived standings. They use general saved-value functions rather than special season logic. See [saved leaderboards and seasons](COMMAND-VARIABLES.md#saved-leaderboards-resets-and-seasons).

Command access levels are everyone, subscribers/founders, VIPs, moderators and broadcaster, with independent global and per-user cooldowns. Higher levels also qualify. Access checks run before templates or saved changes. Viewer arguments remain literal data.

Older imported templates are converted when loaded or saved, preserving names, totals, roles, cooldowns, aliases and enabled states. A private local backup precedes storage migration.

Open **Twitch Integration → Rewards & automations → Create automation**. Choose **Chat command**, **Channel Points**, **Twitch event** or **Timer** to start with a trigger. You can also create reusable steps, create a stream mode, import a recipe or explore editable examples. The **When** section defines what starts the automation. **Then** shows suggestions for that trigger and leaves the flow empty until you add a step.

### Try a chat command

1. Choose **Chat command** and type `!rules`. The command doubles as its name if you leave Name blank. New commands start with broadcaster and moderator access. Choose **Everyone** to let viewers use it.
2. Select **Reply in chat** and write your reply. Use **Sender name** to include the person who typed the command. **Text after command** inserts their arguments. For a command that simply repeats viewer input, choose **Repeat viewer text** instead. For example, `!echo Good game` produces `Good game`. Anyone with access can supply the words your bot posts.
3. Review **Command settings** for offline access, aliases, phrases and cooldowns. Choose **Save paused** to try building a command without activating it. Use the list switch to enable it later. The example uses sample text and never posts to Twitch.

### Build a longer flow

Choose **Browse all actions** to filter by category or search by name. You can begin with a wait or **Add condition**. Choose the state to check, then use **Add action** inside **Then** or **Otherwise**. A missing state stops the flow. Use **More steps** for repetition, groups and temporary changes. Collapse steps to scan a long sequence. Changing the trigger keeps the actions, so check that any event-specific fields still apply.

For a new Channel Points reward, **Save & create Twitch reward** creates the reward on Twitch and saves the flow. Saving never executes its steps.

The management list separates **Chat commands**, **Channel Points** and **Timers &
events**. Each category has its own list; scrolling never continues into another
category. Entries automatically sort
by command/name, with natural number order (Timer 2 before Timer 10). Search and
the category buttons narrow the list. Each row shows its response/flow, cooldowns
and access level; use its switch to enable/pause it or **Edit** to expand it in
place. Example commands stay in a collapsible recipe section.

**Aliases and phrase triggers** uses compact pills. Type a whole name or phrase
and press Enter; spaces and commas stay inside the entry. Other command names
automatically get a leading `!`. Remove a pill with its hover control (always
visible on touchscreens), or press Backspace or backslash in an empty input to
remove the last. Pasting a list creates multiple pills; duplicate entries are
ignored. Unfinished input is included when saving. The clip title filter uses
the same control for blocked words and allowed exceptions.

On Connection, permission choices remain editable during a pending login. Start
a replacement login for changed choices, save choices to cancel the older login,
or choose **Cancel pending login**. These operations preserve existing granted
access until a new authorization is successfully validated.

| Trigger        | Options                                                                                                                                                        |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Channel Points | Bind an app-manageable reward or save and create a new reward in one step.                                                                                     |
| Chat command   | Choose a command, minimum role and cooldown. Built-in song and clip commands keep their existing handlers.                                                     |
| Timer          | Repeat every interval, a fixed number of times or indefinitely; optionally count only live time and require chat activity.                                     |
| Twitch event   | Follow, subscribe/resub/gift, Bits, incoming raid, stream online/offline, ad break, Hype Train, polls, predictions, Creator Goals and charity campaign events. |

The **Built-in features** tab has switches for Change lights, Teach color, Song
Request, and Add to playlist. Open a feature to edit its name, chat access, or
Channel Points reward. The switch pauses the feature's chat and reward intake.
**Delete reward on Twitch** is a separate confirmed action. An enabled feature
returns to chat intake when its reward is removed. Choosing **Chat** pauses and retains a managed reward or unlinks an external one.

For a custom reward that already exists, choose **Existing reward** on the feature row. Check the name, points cost and prompt, then choose **Link reward**. All four built-ins need viewer text. A reward can trigger one feature at a time. If you are replacing an active app-managed reward, pause it first.

**Existing reward** is specific to these four built-ins. For a custom Channel Points automation, create a reward or choose one the app can manage.

Linked rewards run the feature when new events arrive. Manage their settings and resolve requests in Twitch’s reward queue. Disable **Skip Reward Requests Queue** on Twitch if you need to issue manual refunds. Pause the reward on Twitch before disabling the feature or changing to Chat. Changing a feature locally cannot prevent viewers from spending points on an externally managed reward.

For app-managed rewards, settings include title, cost, prompt, viewer text input, colour, visibility,
pause, per-stream/per-viewer limits and a global cooldown. Twitch permits editing
and deletion only for rewards created by the same Twitch application. Deleting
a reward may fulfil its outstanding redemptions on Twitch. [Twitch Channel Points API](https://dev.twitch.tv/docs/api/reference/channel-points/)

## Try a poll announcement

1. In **Create automation**, choose **Twitch event** and select the end of a poll. Choose **Announce the result**. Edit the winning message and the alternative for a tie or missing winner. Use the event fields in the message picker so each run uses the actual result.
2. Keep **Once per poll** for one announcement. Twitch can send a second notification when the same poll is archived. Choose **Every update, including archive** only when you want those updates too.
3. Choose **Test flow**, pick a **Scenario** and select **Run simulation**. Compare a win with a tie. Check which branch runs and read the draft message before saving. Changing triggers can change which fields are available.
4. Save paused if you want to review the flow later. After a live run, expand the run details to investigate a skipped command, cooldown or failed action. Recent history is temporary and limited to the current account. Review the redacted summary before sharing it.

The simulator uses sample data, a simulated clock and temporary state. Poll and prediction scenarios include typical winner, alternate winner, tie, no votes, and ended early/canceled; goal end can simulate a missed goal. The choices use Snow and Desert. It does not send chat, settle rewards or operate devices. An unverified action still needs a check on the real device. Simulated timings for concurrent steps are estimates.

## Choose when to run

- Welcome someone on their **first observed chat message this stream**. Messages sent before the app was listening may be missed.
- React to entering or leaving an OBS program scene. Previewing a scene does not trigger a program change.
- Use Song Request playback, failure and queue events for request announcements. A request entering the queue does not mean playback has started.
- Use a saved overlay game's result for a wheel, vote, matching game or board. Designer tests do not trigger live flows.
- For a counter or goal milestone, set the threshold and reset rule. A jump from 49 to 52 crosses 50 once. Going from 52 to 53 does not cross it again.
- Where available, queue overlapping runs to keep their order, keep the latest pending update for progress displays or skip repeats while busy. Channel Points redemptions retain their own handling.

## Reuse and share

Choose **Create reusable steps** for a sequence you need in several flows. For example, name an input `team`, write `Go [[team]]!` in a chat step and supply the team name when adding the sequence to a flow. These inputs are literal text. A group cannot call itself, even through another group.

Choose **Create stream mode** to hold supported OBS settings until you restore them. Start with a fixed source visibility, filter, mute, volume or preview scene change. Save the mode, open **Stream modes** and activate it when ready. Check the restored state when you finish. Modes are also available to deck buttons and OBS scene flows. Viewer commands cannot activate them directly.

Use **Export recipe** to share a flow. Review authored text for private information before sharing. On the other machine choose **Import recipe**, paste the JSON and choose **Review recipe**. Match local resources, then choose **Open paused draft**. Test it and check permissions before enabling it.

## Timers that wait for chat

For a weekly routine, choose the weekdays and time on the computer running Core. Check the next run before saving. If you require new chat messages, the threshold must be met by the end of that minute. Missed weekly runs are skipped. The following countdown rules apply to interval timers.

For a reminder every 30 minutes, choose **Timer**, set **Repeat every** to 30 and
add **Send a chat message**. A repeat count of 0 means infinite. **Only count time
while live** pauses the countdown offline or when live status cannot be confirmed.

**Require new chat messages per run** counts viewer messages since the previous
run. At the end of the interval, an unmet message threshold holds the timer until
enough messages arrive, then runs once. Duplicate messages and messages from the
broadcaster do not count. Paused timers do not collect activity; live-only timers
also ignore offline chat. Each successful admission resets the interval and count.
Missed intervals never create a catch-up burst.

**Pause** retains remaining time. **Start** resumes it; **Restart timer** resets
its count and interval. Core must remain running. After a Core restart, enabled
timers start a fresh interval and do not replay missed actions.

## Subscriber messages and raid shoutouts

The **Subscriber thank-you**, **Raid shoutouts** and **Chat timer** starters load
editable drafts. They do not create Twitch rewards. Event permissions are optional
groups on **Connection**; select the relevant group and reconnect to grant it.
Only the event types used by enabled automations are subscribed. [Twitch EventSub reference](https://dev.twitch.tv/docs/eventsub/reference/channel)

Chat and announcement text support `{user}`, `{raider}`, `{viewers}`, `{bits}`,
`{months}`, `{gifts}` and `{event}`, plus trigger-specific fields from the Insert variable picker. Values come from the triggering Twitch event.
Trigger-specific text fields include poll title/status/votes/result/winner/tie, prediction title/status/result/winner/points/users, Hype Train level/points/progress/goal, Creator Goal description/type/current/target/achieved, charity name/amount/currency, and reward title/cost/status/answer. Fields appear only for matching triggers; missing event values stop the text action. In If blocks, **Twitch event values** exposes typed fields and status choices. Event values are never substituted into
desktop input, executable targets or OBS parameters.

Choose **Send a native shoutout**, **Send a bot shoutout**, or put both in a
**Together** block. Native shoutouts need the optional shoutout permission and a
live stream. Twitch's cooldown is two minutes overall and one hour for the same
recipient. Bot shoutouts send `!so login` or `!shoutout login`; your chosen bot
must recognise that command. [Twitch shoutout API](https://dev.twitch.tv/docs/api/reference/chat)

## Actions and stopping

Every deck action is available through its existing owner and permissions:
OBS, Windows audio, playback, lights, mods and more. Twitch choices also include
chat messages, announcements, starting/snoozing ads and changing the stream title
or category ID. Ads require the optional ad permission and an eligible live
channel; Twitch's availability and cooldown rules apply. No ad rewards are
pre-created. [Twitch ads API](https://dev.twitch.tv/docs/api/reference/ads/)

Use **Remember current values → actions → Wait → Restore previous values** for
a temporary mic switch. Stop/failure/normal shutdown attempts restoration for
supported audio and OBS values. Messages, ads and other irreversible outputs
retain their effects. A sudden process exit cannot send restoration commands.

Saved automations expose **Start/resume**, **Pause**, **Start/pause** and timer
**Restart** actions in the deck library. They also appear in the flow builder,
so a chat command or another flow can control a timer. Pause prevents future
triggers; **Stop & restore** cancels a currently running flow.

Successful custom reward flows fulfil the redemption. A busy/disabled trigger
refunds without running. Partial failures and unconfirmed outcomes remain in
the existing redemption review queue; interrupted flows are never replayed.
Saved settings and deduplication receipts stay in private runtime storage.
