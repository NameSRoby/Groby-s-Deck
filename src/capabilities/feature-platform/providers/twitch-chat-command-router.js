/**
 * Twitch chat command router.
 * Developer context and change constraints:
 * docs/DEVELOPMENT.md#chat-command-permissions-and-player-controls
 */
const { youtubeVideoId } = require("../../../shared/media/youtube-reference");
const { boundedText, roleFromEvent } = require("../../../shared/security/twitch-chat-role");
const { normalizeCommandPermissions } = require("./twitch-command-policy");
const { classify: classifySongInput } = require("./song-link-input");

const MAX_CHAT_COMMAND_USERS = 512;
const MODERATOR_COMMANDS = new Set([
  "pause",
  "resume",
  "volume",
  "ban",
  "unban",
  "timeout",
  "untimeout",
  "bansong",
  "unbansong",
]);
const COMMAND_ALIASES = new Map([
  ["sr", "request"],
  ["songrequest", "request"],
  ["song", "song"],
  ["songqueue", "songqueue"],
  ["queue", "queue"],
  ["skip", "skip"],
  ["skipsong", "skip"],
  ["srskip", "skip"],
  ["remove", "remove"],
  ["removesong", "remove"],
  ["srremove", "remove"],
  ["pause", "pause"],
  ["srpause", "pause"],
  ["resume", "resume"],
  ["srresume", "resume"],
  ["volume", "volume"],
  ["srvolume", "volume"],
  ["ban", "ban"],
  ["srban", "ban"],
  ["unban", "unban"],
  ["srunban", "unban"],
  ["timeout", "timeout"],
  ["srtimeout", "timeout"],
  ["untimeout", "untimeout"],
  ["sruntimeout", "untimeout"],
  ["bansong", "bansong"],
  ["srbansong", "bansong"],
  ["unbansong", "unbansong"],
  ["srunbansong", "unbansong"],
]);
// Keep these separate from the reserved song-command set: existing operator
// automations using !color or !teach retain their explicit configuration.
const BUILTIN_ALIASES = new Map([
  ["addtoplaylist", "playlist"],
  ["playlistadd", "playlist"],
  ["addsong", "playlist"],
  ["color", "lights"],
  ["colour", "lights"],
  ["lights", "lights"],
  ["teachcolor", "teach"],
  ["teachcolour", "teach"],
  ["teach", "teach"],
]);

function resultValue(result) {
  return result?.ok === true && result.value && typeof result.value === "object"
    ? result.value
    : result;
}

module.exports = function createTwitchChatCommandRouter(options = {}) {
  const submitSongRequest =
    options.submitSongRequest || (async () => ({ ok: false, error: "song_request_unavailable" }));
  const selfManageSongRequest =
    options.selfManageSongRequest ||
    (async () => ({ ok: false, error: "song_request_unavailable" }));
  const moderateSongRequest =
    options.moderateSongRequest || (async () => ({ ok: false, error: "song_request_unavailable" }));
  const now = options.now || Date.now;
  async function information(command, profile, event, argument) {
    let result;
    try {
      result = argument
        ? { ok: false, message: `Use !${command} without arguments.` }
        : resultValue(await options.querySongRequest?.({ command, requesterId: profile.userId }));
    } catch {
      result = null;
    }
    await options.reply?.({
      message: boundedText(
        result?.message || "Song information is temporarily unavailable. Try again shortly.",
        450,
      ),
      replyParentMessageId: boundedText(event.message_id, 160),
    });
    return {
      handled: true,
      accepted: result?.ok === true,
      code: result?.ok ? "information_sent" : "information_unavailable",
    };
  }
  const cooldowns = new Map();
  const profiles = new Map();
  const handledMessages = new Map();

  function observeProfile(event) {
    const userId = boundedText(event?.chatter_user_id, 160);
    if (!userId) return { userId: "", displayName: "", role: "viewer" };
    const profile = {
      userId,
      displayName:
        boundedText(event?.chatter_user_name || event?.chatter_user_login, 80) || "Twitch user",
      role: roleFromEvent(event),
      observedAt: Number(now()),
    };
    profiles.delete(userId);
    while (profiles.size >= MAX_CHAT_COMMAND_USERS) profiles.delete(profiles.keys().next().value);
    profiles.set(userId, profile);
    return profile;
  }

  function profileFor(userId) {
    const profile = profiles.get(boundedText(userId, 160));
    return profile
      ? { ...profile }
      : {
          userId: boundedText(userId, 160),
          displayName: "",
          role: "viewer",
          observedAt: 0,
        };
  }

  function takeCooldown(userId) {
    const timestamp = Number(now());
    if (Number(cooldowns.get(userId) || 0) > timestamp) return false;
    while (cooldowns.size >= MAX_CHAT_COMMAND_USERS)
      cooldowns.delete(cooldowns.keys().next().value);
    cooldowns.set(userId, timestamp + 1500);
    return true;
  }

  async function requestSong(event, profile, argument, config) {
    const policy = options.builtinPolicy?.("song_request");
    if (policy ? !policy.chatEnabled : config.songRequestChatEnabled !== true)
      return { handled: true, accepted: false, code: "channel_points_only" };
    if (policy && policy.role && policy.role !== "viewer") {
      const ranks = { viewer: 0, subscriber: 1, vip: 2, moderator: 3, broadcaster: 4 };
      const owner =
        event.chatter_user_id === event.broadcaster_user_id ||
        event.badges?.some((b) => b.set_id === "broadcaster");
      const role = owner
        ? "broadcaster"
        : profile.role === "viewer" &&
            event.badges?.some((b) => ["subscriber", "founder"].includes(b.set_id))
          ? "subscriber"
          : profile.role;
      if (ranks[role] < ranks[policy.role])
        return { handled: true, accepted: false, code: "command_not_allowed" };
    }
    const videoId = youtubeVideoId(argument);
    const requestId = boundedText(event.message_id, 160);
    if (!requestId || !takeCooldown(profile.userId))
      return {
        handled: false,
        reason: requestId ? "cooldown" : "invalid_command",
      };
    const result = resultValue(
      await submitSongRequest({
        requestId,
        requesterId: profile.userId,
        requesterName: profile.displayName,
        requesterRole: profile.role,
        notifyChat: true,
        responseMessageId: requestId,
        query: argument,
        ...(videoId
          ? {
              candidate: {
                provider: "youtube",
                providerItemId: videoId,
                title: argument,
                artists: [],
                durationMs: 0,
              },
            }
          : {}),
      }),
    );
    return {
      handled: true,
      accepted: result?.ok === true,
      code: boundedText(result?.code || result?.error?.code || result?.error, 40),
    };
  }

  async function selfOrModerator(command, profile, argument, event, canManageOthers) {
    const position = /^\d{1,3}$/.test(argument) ? Number(argument) : undefined;
    // The broker validates this object before JSON serialization. An absent
    // position must be omitted: an explicit undefined fails the integer schema.
    const result = canManageOthers
      ? resultValue(
          await moderateSongRequest({
            action: command,
            ...(position !== undefined ? { position } : {}),
            ...(argument && position === undefined ? { query: argument } : {}),
            requesterName: profile.displayName,
            notifyChat: true,
            responseMessageId: boundedText(event?.message_id, 160),
          }),
        )
      : resultValue(
          await selfManageSongRequest({
            action: command,
            requesterId: profile.userId,
            ...(argument ? { query: argument } : {}),
            requesterName: profile.displayName,
            notifyChat: true,
            responseMessageId: boundedText(event?.message_id, 160),
          }),
        );
    return {
      handled: true,
      accepted: result?.ok === true,
      code: boundedText(result?.code || result?.reason || result?.error?.code || result?.error, 40),
    };
  }

  function moderatorPayload(command, argument) {
    const parts = argument.split(" ").filter(Boolean);
    const position = /^\d{1,3}$/.test(parts[0] || "") ? Number(parts[0]) : undefined;
    const target = boundedText(parts[0], 80);
    const routes = {
      pause: { action: "pause" },
      resume: { action: "resume" },
      volume: { action: "volume", value: Number(parts[0]) },
      ban: { action: "block", requesterName: target, removePending: true },
      unban: { action: "unblock", requesterName: target },
      timeout: {
        action: "timeout",
        requesterName: target,
        minutes: Number(parts[1] || 10),
        removePending: true,
      },
      untimeout: { action: "untimeout", requesterName: target },
      bansong: { action: "block_song", position: position || 1 },
      unbansong: {
        action: "unblock_song",
        providerItemId:
          classifySongInput(parts[0]).id ||
          (/^(?:[A-Za-z0-9_-]{11}|[A-Za-z0-9]{22}|[1-9][0-9]{0,19})$/.test(parts[0] || "")
            ? parts[0]
            : ""),
      },
    };
    return routes[command];
  }

  async function handle(event = {}, config = {}) {
    const profile = observeProfile(event);
    const message = boundedText(event?.message?.text, 560);
    const match = /^!([a-z][a-z0-9_-]*)(?:\s+(.+))?$/i.exec(message);
    if (!match) return { handled: false, reason: "not_allowlisted" };
    let builtin =
      COMMAND_ALIASES.get(match[1].toLowerCase()) || BUILTIN_ALIASES.get(match[1].toLowerCase());
    let argument = boundedText(match[2], 500);
    if (builtin === "request" && /^list$/i.test(argument)) {
      builtin = "songqueue";
      argument = "";
    }
    const lightEffect =
      (!builtin || builtin === "lights") &&
      options.resolveLightEffect?.(builtin === "lights" ? argument : message.slice(1), !builtin);
    const command = lightEffect ? "lights" : builtin;
    if (!command || (["playlist", "lights", "teach"].includes(command) && !options.builtinPolicy))
      return { handled: false, reason: "not_allowlisted" };
    if (!profile.userId) return { handled: false, reason: "invalid_command" };
    const messageId = boundedText(event.message_id, 160);
    if (command !== "request" && messageId) {
      if (handledMessages.has(messageId))
        return { handled: true, accepted: false, code: "command_duplicate" };
      handledMessages.set(messageId, Number(now()));
      if (handledMessages.size > MAX_CHAT_COMMAND_USERS)
        handledMessages.delete(handledMessages.keys().next().value);
    }
    const grants = normalizeCommandPermissions(config.commandPermissions);
    const owner =
      event.chatter_user_id === event.broadcaster_user_id ||
      event.badges?.some((badge) => badge.set_id === "broadcaster");
    if (!owner && !grants[command]?.[profile.role]) {
      await options.reply?.({
        message: `@${profile.displayName} You do not have permission to use !${match[1]}.`,
        replyParentMessageId: boundedText(event.message_id, 160),
      });
      return {
        handled: true,
        accepted: false,
        code: profile.role === "moderator" ? "command_not_allowed" : "moderator_required",
      };
    }
    if (command === "request")
      return argument
        ? requestSong(event, profile, argument, config)
        : { handled: false, reason: "invalid_command" };
    if (["playlist", "lights", "teach"].includes(command)) {
      const purpose = command === "playlist" ? "add_to_playlist" : command;
      const policy = options.builtinPolicy?.(purpose);
      if (!policy?.chatEnabled)
        return {
          handled: true,
          accepted: false,
          code: policy?.enabled ? "channel_points_only" : "builtin_unavailable",
        };
      const role = owner
        ? "broadcaster"
        : profile.role === "viewer" &&
            event.badges?.some((b) => ["subscriber", "founder"].includes(b.set_id))
          ? "subscriber"
          : profile.role;
      const ranks = { viewer: 0, subscriber: 1, vip: 2, moderator: 3, broadcaster: 4 };
      if (ranks[role] < ranks[policy.role])
        return { handled: true, accepted: false, code: "command_not_allowed" };
      if (!(lightEffect || argument) || !messageId)
        return { handled: true, accepted: false, code: "invalid_command" };
      if (!takeCooldown(profile.userId))
        return { handled: true, accepted: false, code: "cooldown" };
      const result = resultValue(
        await options.builtinCommand?.({
          purpose,
          input: lightEffect || argument,
          messageId,
          requesterId: profile.userId,
          requesterName: profile.displayName,
          requesterRole: profile.role,
        }),
      );
      return {
        handled: true,
        accepted: result?.ok === true || result?.body?.ok === true,
        code: boundedText(
          result?.code || result?.error || result?.body?.code || result?.body?.error,
          80,
        ),
      };
    }
    if (["song", "songqueue", "queue"].includes(command))
      return information(command, profile, event, argument);
    if (command === "skip" || command === "remove")
      return selfOrModerator(
        command,
        profile,
        argument,
        event,
        owner || grants[command + "Any"][profile.role],
      );
    if (!MODERATOR_COMMANDS.has(command))
      return { handled: true, accepted: false, code: "moderator_required" };
    const payload = moderatorPayload(command, argument);
    const invalid =
      (command === "volume" &&
        (!/^\d{1,3}$/.test(argument) ||
          !Number.isInteger(payload.value) ||
          payload.value < 0 ||
          payload.value > 100)) ||
      (["ban", "unban", "timeout", "untimeout"].includes(command) && !payload.requesterName) ||
      (command === "unbansong" && !payload.providerItemId);
    if (invalid) {
      await options.reply?.({
        message: `@${profile.displayName} Invalid command${command === "volume" ? "; use !volume 0–100" : " arguments"}.`,
        replyParentMessageId: messageId,
      });
      return { handled: true, accepted: false, code: "invalid_command" };
    }
    const result = resultValue(
      await moderateSongRequest({
        ...payload,
        notifyChat: true,
        responseMessageId: boundedText(event?.message_id, 160),
      }),
    );
    return {
      handled: true,
      accepted: result?.ok === true,
      code: boundedText(result?.code || result?.reason || result?.error?.code || result?.error, 40),
    };
  }

  return Object.freeze({ handle, profileFor });
};

module.exports.COMMAND_ALIASES = COMMAND_ALIASES;
module.exports.MAX_CHAT_COMMAND_USERS = MAX_CHAT_COMMAND_USERS;
module.exports.roleFromEvent = roleFromEvent;
module.exports.youtubeVideoId = youtubeVideoId;

// Reward pauses apply at the individual built-in handlers. Even when every
// reward is paused, ordinary commands and chat events must still reach their owners.
module.exports.dispatch = async function dispatch(
  event,
  monitorConfig,
  { provider, overlays, automations, chatCommands, twitchClips },
) {
  const game = await overlays?.gameChatHandle?.(event, provider);
  if (game?.handled) return game;
  const automation = await automations.chat(event);
  if (automation.handled) return automation;
  const handled = await chatCommands.handle(event, monitorConfig);
  const requester = chatCommands.profileFor(event?.chatter_user_id);
  provider.observeRequesterRole(requester.userId, requester.role);
  return handled?.handled ? handled : twitchClips.handleChat(event);
};
