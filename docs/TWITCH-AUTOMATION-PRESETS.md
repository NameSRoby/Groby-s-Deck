# Streamer automation presets

Open **Twitch Integration → Rewards & automations → Public presets & starter recipes**.
Choose a recipe and select **Use preset as a draft**. Check the trigger, access,
cooldowns and actions. Choose **Test flow**, select a sample scenario when offered and choose **Run simulation**. Inspect the proposed steps and messages. Save paused, then enable it from its list when ready.
Opening a recipe does not send anything to chat or simulate an event.

To reuse another creator’s automation, choose **Import recipe**, review the local action mappings and open the paused draft. [Learn how to test, share and reuse flows](TWITCH_AUTOMATIONS.md#reuse-and-share). Use **Button deck → Add button → Recipes** for a button recipe.

## Native raid shoutouts

**Native raid shoutout** loads an Incoming raid trigger with Twitch's native
shoutout action. The raiding broadcaster's ID is taken from the raid event at run
time. The automatic mode has no editable user-ID field. A fixed numeric recipient
is an explicitly advanced option; selecting it reveals its required input.

The native action calls `POST /helix/chat/shoutouts`, rather than sending
`/shoutout` as an ordinary chat message. The broadcaster must be live and grant
Shoutouts access (`moderator:manage:shoutouts`). Twitch currently documents a
**two-minute global cooldown and a 60-minute cooldown for the same broadcaster**.
Twitch enforces these limits. Native shoutouts enter a bounded queue of up to 32
distinct channels and are sent in order after the global cooldown. Recent targets
are skipped for the per-channel cooldown. Explicit rate-limit rejections receive
at most two delayed retries; uncertain writes are never replayed. Incoming raids
also wait for a previous run of the same flow, rather than disappearing while it
is busy. Stream end, integration stop and Core shutdown discard waiting work.
The queue is held in memory and does not replay after a restart. See [Twitch's Send a Shoutout reference](https://dev.twitch.tv/docs/api/reference/chat#send-a-shoutout).

The **native shoutout + welcome** variant sends the native action and the welcome
message in a Together block. No external bot is required. A separate optional
**external bot !so** example sends a command to another bot; that bot must be
connected and recognise it. It does not send Twitch's native shoutout itself.

The shared editor hides optional recipient fields until their target mode is
selected. Hidden fields are disabled, omitted from saved action parameters and
excluded from form validation. Automatic-raider steps require an Incoming raid
trigger, including when nested inside a Together, condition or repeat block.

## Included recipes

| Group           | Presets                                                                                        |
| --------------- | ---------------------------------------------------------------------------------------------- |
| Raids           | Native shoutout; native shoutout + welcome; welcome message; optional external-bot `!so`       |
| Audience events | New subscriber, resubscription, gift-sub, Bits and follower thank-yous                         |
| Timers          | Chat reminder, hydration/stretch reminder, community rules reminder                            |
| Chat commands   | Lurk thank-you, uptime, and existing editable dice, counters, shoutout text and arena examples |

Gift and cheer templates avoid requiring a sender name, so anonymous gifts and
cheers can still be thanked. Timers default to counting while live; chat/rules
reminders also require a configured amount of new chat activity. All timings,
messages, access roles and action sequences remain editable.

These presets use existing Core actions and the public variable syntax. They
never create prebuilt Channel Points rewards or enable themselves. Existing
commands are not overwritten; conflicting command names are rejected on save.

The queue also listens for native shoutouts sent by moderators. Twitch supplies
`cooldown_ends_at` and `target_cooldown_ends_at` in its
[Shoutout Create event](https://dev.twitch.tv/docs/eventsub/reference/channel#shoutout-create).
This uses the existing EventSub connection and native-shoutout permission.
A queue has one timeout for its next deadline and no idle polling. The editor
shows a waiting count only when the Core queue is available and contains work.
