/** Deliberately separate layout transfer from artistic look files. Only saved room
 * roles are portable. Import never adds hardware, grants access or raises a cap. */
globalThis.GrobyRoomTransfer = ({ $, getView, action, save, labels }) => {
  const pick = $("roomFile"),
    rows = $("roomMappings"),
    hint = $("roomTransferHint"),
    apply = $("applyRoomMap");
  let source, revision;
  const bindings = () => getView().bindings.fixtures;
  const snapshot = () => JSON.stringify(bindings());
  const jobs = new Set(["reactive", "dim", "steady", "off"]);
  $("exportRoom").onclick = () => {
    if (!bindings().length) {
      hint.textContent = "Choose lights first.";
      return;
    }
    const slots = bindings().map(({ position, role, raveBehavior, roomGroup }) => ({
      position,
      role,
      job: raveBehavior || "reactive",
      group: roomGroup?.name || "",
    }));
    const url = URL.createObjectURL(
      new Blob([JSON.stringify({ type: "groby-room-roles", version: 1, slots }, null, 2)], {
        type: "application/json",
      }),
    );
    const link = document.createElement("a");
    link.download = "room-roles.json";
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  pick.onchange = async () => {
    const file = pick.files[0];
    if (!file) return;
    rows.replaceChildren();
    apply.hidden = true;
    try {
      if (file.size > 32768) throw Error();
      const data = JSON.parse(await file.text());
      if (
        data?.type !== "groby-room-roles" ||
        data.version !== 1 ||
        !Array.isArray(data.slots) ||
        !data.slots.length ||
        data.slots.length > 64
      )
        throw Error();
      const targets = bindings();
      if (!targets.length) {
        hint.textContent = "Choose lights in this room before opening a layout.";
        return;
      }
      revision = snapshot();
      source = data.slots.map(({ position, role, job, group }) => {
        if (
          !Number.isFinite(position) ||
          position < 0 ||
          position > 1 ||
          !Object.hasOwn(labels, role) ||
          !jobs.has(job) ||
          typeof group !== "string" ||
          group.length > 40 ||
          group !== group.trim() ||
          /[\u0000-\u001f\u007f]/.test(group)
        )
          throw Error();
        const field = document.createElement("label"),
          select = document.createElement("select");
        field.append(
          [group, labels[role], job, Math.round(position * 100) + "% from left"]
            .filter(Boolean)
            .join(" · "),
          select,
        );
        select.add(new Option("Skip this role", ""));
        for (const target of targets) {
          const fixture = getView().fixtures.find((f) => f.id === target.id);
          if (fixture) select.add(new Option(fixture.name, target.id));
        }
        rows.append(field);
        return { position, role, job, group, select };
      });
      apply.hidden = false;
      hint.textContent = "Match each role to one selected light. Unmatched lights stay unchanged.";
    } catch {
      rows.replaceChildren();
      hint.textContent = "Choose a valid exported room layout.";
    } finally {
      pick.value = "";
    }
  };
  apply.onclick = () =>
    void action(async () => {
      if (snapshot() !== revision)
        throw Error("Your room changed. Reopen the layout to check the targets.");
      const changes = new Map();
      for (const slot of source) {
        if (!slot.select.value) continue;
        if (changes.has(slot.select.value)) throw Error("Choose a different light for each role.");
        changes.set(slot.select.value, slot);
      }
      if (!changes.size) throw Error("Match at least one role first.");
      const targets = bindings().map((target) => {
        const slot = changes.get(target.id);
        if (!slot) return target;
        const next = {
          ...target,
          role: slot.role,
          position: slot.position,
          raveBehavior: slot.job,
        };
        if (slot.group) {
          const members = bindings().filter(
            (row) => row.roomGroup?.name.toLowerCase() === slot.group.toLowerCase(),
          );
          const limits = [target, ...members].map((row) => row.roomGroup).filter(Boolean);
          next.roomGroup = {
            name: slot.group,
            ceiling: Math.min(100, ...limits.map((g) => g.ceiling)),
            motion: Math.min(100, ...limits.map((g) => g.motion ?? 100)),
          };
        }
        return next;
      });
      await save(targets);
      rows.replaceChildren();
      apply.hidden = true;
      hint.textContent = "Room roles saved.";
    });
};
