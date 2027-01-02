/** Reuse current session feedback. A condition never opens a capture or starts a look. */
module.exports = function musicConditions(current, effects) {
  const { view, on, known } = current;
  if (!known) return [];
  const { status, rave, activeEffect } = view;
  const owner = !on ? "idle" : rave?.origin || (status.state === "preview" ? "preview" : "manual");
  const input = !on
    ? "idle"
    : !status.session
      ? "waiting"
      : Number.isFinite(status.session.inputDb)
        ? "signal"
        : "quiet";
  const row = (id, label, state, statuses) => ({
    id: "music.check:" + id,
    label,
    kind: "condition",
    group: "Audio & lights",
    available: true,
    conditionFields: statuses ? ["status"] : ["active"],
    state: statuses ? { status: state } : { active: state },
    ...(statuses && { conditionStatuses: statuses }),
  });
  const groups = new Map();
  for (const light of view.bindings?.fixtures || []) {
    const name = light.roomGroup?.name;
    if (name) groups.set(name.toLowerCase(), name);
  }
  return [
    row("owner", "Music lights · who is in control?", owner, [
      ["idle", "Idle"],
      ["preview", "Preview"],
      ["manual", "Manual"],
      ["auto", "Auto-Rave"],
      ["viewer", "Viewer"],
    ]),
    row("input", "Music lights · input level", input, [
      ["idle", "Idle"],
      ["waiting", "Waiting"],
      ["signal", "Audio present"],
      ["quiet", "No measured level"],
    ]),
    row(
      "effect",
      "Music lights · current saved effect",
      on ? activeEffect?.id || rave?.effect?.id || "none" : "none",
      [["none", "No saved effect"], ...effects.map((p) => [p.id, p.name])],
    ),
    ...Array.from(groups, ([key, name]) =>
      row(
        "group:" +
          require("node:crypto").createHash("sha256").update(key).digest("hex").slice(0, 24),
        name + " · participating in music setup",
        view.bindings.fixtures.some(
          (f) =>
            f.roomGroup?.name.toLowerCase() === key && view.fixtures?.some((l) => l.id === f.id),
        ),
      ),
    ),
  ];
};
