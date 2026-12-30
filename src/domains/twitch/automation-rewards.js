/** Serialize Twitch reward mutations with the automation store and check ownership after remote writes. */
const { fault } = require("../control-deck/control-deck-config");
module.exports = ({
  getData,
  serial,
  check,
  rows,
  runs,
  intakePaused,
  songQueueOpen,
  getProvider,
  account,
  detach,
  persist,
  liveRewards,
  status,
}) => {
  return function reward(input) {
    return serial(async () => {
      const data = getData(),
        owner = check(input.revision),
        row =
          data.rows.find((row) => row.id === input.id && row.accountId === owner) ||
          rows(owner).find((row) => row.id === input.id);
      if (!row || row.trigger.type !== "reward") throw fault("twitch_automation_missing");
      if (runs.has(row.id)) throw fault("control_deck_busy");
      const builtin = row.handler !== "flow";
      const link = builtin && input.operation === "link";
      const unlink = row.builtinLinked && input.operation === "chat";
      if (row.builtinLinked && !link && !unlink && input.operation !== "clear-missing")
        throw fault("twitch_reward_link_read_only");
      const modeChange = builtin && ["chat", "points"].includes(input.operation);
      const fields = builtin ? { ...input.fields, userInputRequired: true } : input.fields;
      const clearMissing = builtin && input.operation === "clear-missing" && row.trigger.rewardId;
      if (
        builtin &&
        ["chat", "clear-missing"].includes(input.operation) &&
        !getProvider().status().scopes?.includes("user:read:chat")
      )
        throw fault("song_request_chat_access_required");
      if (
        builtin &&
        (link ||
          input.operation === "points" ||
          input.operation === "create" ||
          (input.operation === "update" && fields.paused === false))
      ) {
        if (intakePaused(row.handler)) throw fault("twitch_intake_paused");
        if (["song_request", "add_to_playlist"].includes(row.handler) && !(await songQueueOpen()))
          throw fault("song_intake_paused_or_unavailable");
        if (account() !== owner) throw fault("twitch_automation_account_changed");
      }
      let result;
      if (clearMissing || (input.operation === "create" && row.trigger.rewardId)) {
        if (!builtin) throw fault("twitch_reward_already_bound");
        const inspected = await getProvider().inspectReward({ rewardId: row.trigger.rewardId });
        if (!inspected.ok || inspected.exists !== false)
          throw fault(inspected.error || "twitch_reward_already_bound");
        if (account() !== owner) throw fault("twitch_automation_account_changed");
      }
      if (link) {
        if (getProvider().status().monitorConfig?.intakeMode === "streamelements")
          throw fault("twitch_native_intake_required");
        if (data.rows.length >= 128 && !data.rows.some((saved) => saved.id === row.id))
          throw fault("twitch_automation_limit");
        if (
          !input.rewardId ||
          rows(owner, true).some(
            (other) => other.id !== row.id && other.trigger.rewardId === input.rewardId,
          )
        )
          throw fault("twitch_automation_trigger_exists");
        const catalog = await getProvider().listRewards({ force: true });
        if (account() !== owner) throw fault("twitch_automation_account_changed");
        if (!catalog.ok) throw fault(catalog.error || "twitch_rewards_unavailable");
        const target = catalog.rewards.find((item) => item.id === input.rewardId);
        if (!target) throw fault("twitch_reward_missing");
        if (!target.userInputRequired) throw fault("twitch_reward_text_required");
        if (target.managedPurpose && target.managedPurpose !== row.handler)
          throw fault("twitch_automation_trigger_exists");
        const previous = catalog.rewards.find((item) => item.id === row.trigger.rewardId);
        if (
          previous &&
          previous.id !== target.id &&
          previous.enabled &&
          !previous.paused &&
          !row.builtinLinked
        )
          throw fault("twitch_pause_previous_reward");
        result = { ok: true, rewardId: target.id, linked: target.managedPurpose !== row.handler };
      } else if (unlink || clearMissing) result = { ok: true, rewardId: "" };
      else if (input.operation === "create") {
        result = await getProvider().createReward({
          ...fields,
          purpose: row.handler === "flow" ? "automation:" + row.id : row.handler,
        });
      } else if ((input.operation === "update" || modeChange) && row.trigger.rewardId)
        result = await getProvider().updateReward({
          ...(modeChange
            ? { paused: input.operation === "chat", userInputRequired: true }
            : fields),
          rewardId: row.trigger.rewardId,
        });
      else if (
        input.operation === "delete" &&
        row.trigger.rewardId &&
        input.confirmRewardId === row.trigger.rewardId
      )
        result = await getProvider().deleteReward({ rewardId: row.trigger.rewardId });
      else throw fault("twitch_reward_operation_invalid");
      if (!result.ok) return result;
      if (account() !== owner) throw fault("twitch_automation_account_changed");
      const next = {
        ...row,
        trigger: { ...row.trigger, rewardId: input.operation === "delete" ? "" : result.rewardId },
      };
      delete next.legacy;
      if (result.linked) next.builtinLinked = true;
      else delete next.builtinLinked;
      if (
        builtin &&
        (link ||
          modeChange ||
          clearMissing ||
          input.operation === "create" ||
          input.operation === "delete")
      ) {
        const chat = Boolean(
          clearMissing || input.operation === "chat" || input.operation === "delete",
        );
        if (row.handler === "song_request" && getProvider().configureMonitor) {
          const state = await getProvider().configureMonitor({ songRequestChatEnabled: chat });
          if (state.ok === false) throw fault(state.error);
          if (account() !== owner) throw fault("twitch_automation_account_changed");
        }
        if (chat && next.trigger.rewardId && row.handler !== "song_request")
          next.builtinChat = true;
        else delete next.builtinChat;
        if (
          !row.builtinLinked &&
          (link || clearMissing || input.operation === "create") &&
          row.trigger.rewardId &&
          next.trigger.rewardId !== row.trigger.rewardId
        )
          detach(owner, row.trigger.rewardId);
      }
      if (input.operation === "delete") {
        detach(owner, row.trigger.rewardId);
        next.enabled = next.handler !== "flow" && next.enabled;
      }
      data.rows = data.rows.filter((other) => other.id !== row.id);
      data.rows.push(next);
      data.revision++;
      persist();
      if (!link && !unlink)
        liveRewards.edited(result.rewardId || row.trigger.rewardId, input.fields?.paused);
      await liveRewards.sync(true);
      return { ...status(), reward: result };
    });
  };
};
