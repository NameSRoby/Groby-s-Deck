/** Populate and read the Channel Points settings independently of the automation editor. */
window.createAutomationRewardEditor = ($, cooldown) => ({
  createValue: "new-builtin-reward",
  state(row, rewards, catalogLoaded) {
    if (!row.trigger.rewardId || row.handler === "flow" || !catalogLoaded) return "";
    const current = rewards.find((item) => item.id === row.trigger.rewardId);
    if (!current) return "missing";
    if (!current.manageable) return "Reward unavailable";
    if (!current.enabled) return "Hidden on Twitch";
    if (current.paused) return "Paused on Twitch";
    return current.userInputRequired ? "" : "Save to require viewer text";
  },
  controls({ selected, snapshot, busy, connected, rewards, feature, rewardResultUnknown }) {
    const newBuiltinReward = this.createValue;
    function builtinRewardFields() {
      return Boolean(
        $("rewardId").value &&
        (rewards.some((row) => row.id === $("rewardId").value && row.manageable) ||
          $("rewardId").value === newBuiltinReward),
      );
    }

    for (const id of ["save", "newAutomation", "refresh"]) $(id).disabled = busy;
    $("remove").disabled =
      busy || !selected || !snapshot.rows.some((row) => row.id === selected.id);
    const reward = selected && $("triggerType").value === "reward",
      saved = snapshot.rows.find((row) => row.id === selected?.id),
      bound = saved?.trigger.rewardId;

    $("remove").hidden = Boolean(feature);
    $("save").disabled = busy || !connected || rewardResultUnknown === selected?.id;
    const chatFeature = feature && !$("rewardId").value;
    $("editorTitle").hidden = Boolean(feature && !chatFeature);
    $("editor").classList.toggle("builtinRewardEditor", Boolean(feature && !chatFeature));
    if (
      feature &&
      ((!chatFeature && !builtinRewardFields()) ||
        snapshot.builtinPolicies?.[selected.handler]?.available === false)
    )
      $("save").disabled = true;
    $("save").textContent = chatFeature
      ? "Save feature"
      : feature
        ? $("rewardId").value === newBuiltinReward
          ? "Save & create Twitch reward"
          : "Update Twitch reward"
        : reward
          ? $("rewardId").value
            ? "Save automation & reward"
            : "Save & create Twitch reward"
          : "Save automation";
    $("rewardPrerequisite").textContent =
      feature && !connected
        ? "Preview only. Connect Twitch before saving this feature."
        : chatFeature
          ? "Chat command " +
            feature.command +
            ". Select Channel Points above to use a reward instead."
          : feature
            ? !builtinRewardFields()
              ? "Refresh to verify this reward and Twitch permissions."
              : bound && $("rewardId").value === newBuiltinReward
                ? "This reward is missing on Twitch. Save to create a replacement with required viewer text."
                : $("rewardId").value === newBuiltinReward
                  ? "Save to create the reward and switch from chat to Channel Points."
                  : "Viewers must enter text to redeem this reward."
            : reward
              ? $("rewardId").value
                ? "Save updates this automation and its reward on Twitch together."
                : "Save creates this reward on Twitch and connects it to the flow below."
              : "";
    $("deleteReward").disabled = busy || !connected || !bound || !reward;
    $("deleteReward").hidden =
      !bound || !reward || Boolean(feature && $("rewardId").value !== bound);
    if (feature) {
      $("rewardFields").hidden = !builtinRewardFields();
      $("rewardFields").disabled = !builtinRewardFields();
    }
  },
  showFields({ feature, reward, chat }) {
    $("nameLabel").textContent = feature
      ? "Feature name"
      : reward
        ? "Reward name on Twitch"
        : "Name";
    $("name").maxLength = reward && !feature ? 45 : 80;
    $("triggerType").closest("label").hidden = Boolean(feature);
    $("rewardChoice").hidden = !reward || Boolean(feature);
    const chatFeature = feature && !$("rewardId").value;
    $("name").closest("label").hidden = Boolean(feature && !chatFeature);
    $("roleField").hidden = !chat && !chatFeature;
    $("automationSyntax").hidden = Boolean(feature);
    $("paused").disabled = Boolean(feature && $("rewardId").value === this.createValue);
    $("paused").nextSibling.textContent = $("paused").disabled
      ? " Pause redemptions (available after creation)"
      : " Pause redemptions";
    if ($("paused").disabled) $("paused").checked = false;
    $("rewardFields").hidden = !reward;
    $("rewardFields").disabled = !reward;
  },
  changeMode(
    row,
    mode,
    {
      busy,
      selected,
      snapshot,
      rewardState,
      switchTrigger,
      render,
      open,
      task,
      call,
      rewards,
      closeEditor,
      notice,
      setPending,
      setSnapshot,
    },
  ) {
    const newBuiltinReward = this.createValue;
    if (busy) return;
    const missing = rewardState(row) === "missing";
    const editing = selected?.id === row.id;
    if (editing && !row.trigger.rewardId) {
      // Keep both sets of unsaved inputs in the form while previewing each method.
      $("rewardId").value = mode === "points" ? newBuiltinReward : "";
      switchTrigger();
      render();
      return;
    }
    if (snapshot.connected === false) {
      if (!row.trigger.rewardId) open(row, mode === "points");
      return;
    }
    if ((!row.trigger.rewardId || missing) && mode === "points") {
      if (editing && $("rewardId").value === newBuiltinReward) return;
      return open(row, true);
    }
    if (!missing && snapshot.builtinPolicies[row.handler].mode === mode) {
      if (!editing) open(row);
      return;
    }
    task(async () => {
      setPending({ id: row.id, mode });
      render();
      try {
        setSnapshot(
          await call("reward", {
            id: row.id,
            revision: snapshot.revision,
            operation: missing ? "clear-missing" : mode,
          }),
        );
        const current = rewards.find((item) => item.id === row.trigger.rewardId);
        if (current) {
          current.paused = mode === "chat";
          current.userInputRequired = true;
        }
        closeEditor();
      } finally {
        setPending(null);
        render();
      }
      notice(row.name + (mode === "chat" ? " now uses chat." : " now uses Channel Points."));
    });
  },
  options(value, rewards, feature, bound) {
    const picker = $("rewardId");
    if (feature) {
      const current = rewards.find((row) => row.id === bound);
      picker.replaceChildren(
        new Option(
          current?.title || (value ? "Bound reward" : "Create Channel Points reward"),
          value || this.createValue,
        ),
      );
      return;
    }
    picker.replaceChildren(new Option("Create a new Twitch reward", ""));
    const manageable = rewards.filter((row) => row.manageable);
    for (const reward of manageable) picker.add(new Option(reward.title, reward.id));
    if (value && !manageable.some((row) => row.id === value))
      picker.add(new Option("Bound reward · refresh to check availability", value));
    picker.value = value || "";
  },
  fill(row = {}, { name, livePaused, copyTitle, feature }) {
    if (feature)
      row = {
        cost: feature.cost,
        ...row,
        prompt: row.prompt || feature.prompt,
        userInputRequired: true,
      };
    $("userInput").disabled = Boolean(feature);
    $("userInput").nextSibling.textContent = feature
      ? " Ask the viewer for text (required)"
      : " Ask the viewer for text";
    for (const [id, key, fallback] of [
      ["rewardTitle", "title", name],
      ["cost", "cost", 100],
      ["prompt", "prompt", ""],
      ["color", "backgroundColor", "#9146ff"],
      ["maxStream", "maxPerStream", 0],
      ["maxUser", "maxPerUser", 0],
    ])
      $(id).value = row[key] ?? fallback;
    cooldown.set(row.cooldownSeconds ?? 0);
    for (const [id, key, fallback] of [
      ["rewardEnabled", "enabled", true],
      ["paused", "paused", false],
      ["userInput", "userInputRequired", false],
    ])
      $(id).checked =
        id === "paused" && livePaused?.includes(row.id) ? false : (row[key] ?? fallback);
    $("rewardTitle").dataset.automatic = String(!row.title);
    if (copyTitle && row.title) $("name").value = row.title;
  },
  read() {
    return {
      title: $("rewardTitle").value.trim() || $("name").value.trim(),
      cost: Number($("cost").value),
      prompt: $("prompt").value,
      userInputRequired: $("userInput").disabled || $("userInput").checked,
      enabled: $("rewardEnabled").checked,
      paused: $("paused").checked,
      backgroundColor: $("color").value,
      maxPerStream: Number($("maxStream").value),
      maxPerUser: Number($("maxUser").value),
      cooldownSeconds: cooldown.read(),
    };
  },
});
