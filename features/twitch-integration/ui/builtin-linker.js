/* global createVisibleDialog */
window.createBuiltinLinker = ({ call, task, apply, notice }) => {
  const dialog = document.createElement("dialog");
  dialog.id = "builtinLink";
  dialog.setAttribute("aria-labelledby", "linkHeading");
  dialog.innerHTML =
    '<div class="visibleDialogContent"><h2 id="linkHeading"></h2><p id="linkInstructions"></p><label>Channel Points reward<select id="existingReward" autofocus></select></label><p role="status" id="linkDetails"></p><section><strong>Manage this reward on Twitch</strong><p>Groby’s Deck can run the feature. It cannot change cost or limits, pause or delete the reward, complete requests or refund points automatically.</p><p>For manual refunds, turn off “Skip Reward Requests Queue” on Twitch. Switching to Chat or disabling this feature leaves the reward available on Twitch.</p></section></div><div class="toolbar"><button id="linkApply" class="primary">Link reward</button><button id="linkRefresh">Refresh</button><button id="linkCancel">Cancel</button></div>';
  document.body.append(dialog);
  const view = createVisibleDialog(dialog, { maxWidth: 570 });
  const get = (id) => dialog.querySelector("#" + id),
    picker = get("existingReward"),
    save = get("linkApply"),
    details = get("linkDetails"),
    refresh = get("linkRefresh"),
    cancel = get("linkCancel");
  cancel.onclick = () => dialog.close();
  let generation = 0;
  dialog.addEventListener("close", () => generation++);
  return async (row, snapshot) => {
    const revision = snapshot.revision;
    const currentId =
      snapshot.builtinPolicies[row.handler].mode === "points" ? row.trigger.rewardId : "";
    get("linkHeading").textContent = "Use an existing reward for " + row.name;
    get("linkInstructions").textContent =
      "Choose a custom reward that requires viewer text. " +
      (row.trigger.rewardId ? "Linking replaces the current connection. " : "") +
      "This does not create a reward or change its settings.";
    let catalog = [];
    function load() {
      const token = ++generation;
      picker.replaceChildren(new Option("Loading rewards…", ""));
      picker.disabled = refresh.disabled = save.disabled = true;
      details.textContent = "";
      call("rewards", { force: true })
        .then((result) => {
          if (token !== generation || !dialog.open) return;
          catalog = result.rewards || [];
          picker.replaceChildren(
            new Option(catalog.length ? "Select a reward" : "No custom rewards found", ""),
          );
          for (const item of catalog) {
            const inUse =
              snapshot.rows.some(
                (other) => other.id !== row.id && other.trigger.rewardId === item.id,
              ) ||
              (item.managedPurpose && item.managedPurpose !== row.handler);
            const reason = inUse
              ? "Already linked"
              : !item.userInputRequired
                ? "Needs viewer text"
                : item.paused
                  ? "Paused"
                  : !item.enabled
                    ? "Hidden"
                    : "";
            const option = new Option(
              item.title + " · " + item.cost + " points" + (reason ? " · " + reason : ""),
              item.id,
            );
            option.disabled = !!inUse || !item.userInputRequired;
            picker.add(option);
            if (currentId === item.id && !option.disabled) picker.value = item.id;
          }
          picker.disabled = !catalog.length;
          picker.onchange();
          if (document.activeElement === cancel && !picker.disabled) picker.focus();
        })
        .catch(() => {
          if (token === generation) {
            picker.replaceChildren(new Option("Rewards unavailable", ""));
            details.textContent =
              "Check the Twitch connection and Channel Points permissions, then refresh.";
          }
        })
        .finally(() => {
          if (token === generation) refresh.disabled = false;
        });
    }
    picker.onchange = () => {
      const target = catalog.find((item) => item.id === picker.value);
      const previous = catalog.find((item) => item.id === row.trigger.rewardId);
      const blocked =
        previous &&
        !row.builtinLinked &&
        previous.enabled &&
        !previous.paused &&
        previous.id !== target?.id;
      save.disabled = !target || !!blocked || target.id === currentId;
      details.textContent = blocked
        ? "Pause the current reward before replacing it."
        : !catalog.length
          ? "Create a custom reward with viewer text on Twitch, then refresh."
          : !target
            ? "For unavailable rewards, enable viewer text on Twitch or remove the other link first."
            : (target.id === currentId ? "Currently linked. " : "") +
              (target.paused || !target.enabled
                ? "Enable and resume this reward on Twitch before testing. "
                : "") +
              (target.prompt || "No viewer prompt set.");
    };
    refresh.onclick = load;
    save.onclick = () => {
      const rewardId = picker.value;
      task(async () => {
        save.disabled = refresh.disabled = picker.disabled = cancel.disabled = true;
        dialog.oncancel = (e) => e.preventDefault();
        try {
          const result = await call("reward", {
            operation: "link",
            id: row.id,
            rewardId,
            revision,
          });
          apply(result, catalog);
          dialog.close();
          notice("Reward linked to " + row.name + ". Review redemptions on Twitch.");
        } catch (error) {
          details.textContent =
            window.automationMessages[error.message] ||
            error.message.replaceAll("_", " ") + ". Refresh and try again.";
          throw error;
        } finally {
          dialog.oncancel = null;
          cancel.disabled = refresh.disabled = picker.disabled = false;
        }
      });
    };
    picker.replaceChildren();
    save.disabled = refresh.disabled = true;
    details.textContent = "";
    if (await view.open()) {
      load();
      cancel.focus();
    }
  };
};
