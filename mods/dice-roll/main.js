/** A permission-free example of a deck action with button feedback. */
const rollFrames = [
  { until: 1600, color: "#8b5cf6" },
  { until: 3400, color: "#0ea5e9" },
  { until: 5200, color: "#f59e0b" },
];
let active = false;
// The host polls by action, so each fixed die has its own channel.
const rolls = new Map();

const draw = (sides) => 1 + Math.floor(Math.random() * sides);
function differentFace(sides, next) {
  const face = draw(sides - 1);
  return face < next ? face : face + 1;
}

function feedback(channel, now = Date.now()) {
  const lastRoll = rolls.get(channel);
  if (!lastRoll)
    return { state: "ready", label: channel ? "Roll d" + channel : "Roll a die", available: true };

  const { roll, sides, startedAt, faces } = lastRoll;
  const frame = active ? rollFrames.findIndex(({ until }) => now - startedAt < until) : -1;
  if (frame >= 0) {
    const face = faces[frame];
    const display = sides === 6 ? String.fromCodePoint(0x267f + face) + " " + face : face;
    return {
      state: "pending",
      label: `‹ ${display} ›`,
      color: rollFrames[frame].color,
      available: true,
    };
  }

  return {
    state: "ready",
    label: `Rolled ${roll} on d${sides}`,
    color: roll === sides ? "#f5be40" : roll === 1 ? "#f472b6" : "#20c997",
    available: true,
  };
}

module.exports = {
  // The host reads feedback during activation. No background timer is needed.
  activate() {
    active = true;
  },
  deactivate() {
    active = false;
    rolls.clear();
  },
  handleRequest({ capability, method, payload }) {
    if (capability !== "example.dice.v1") throw Error("dice_action_unavailable");
    const operation = /^(roll|status)(?:D(6|20))?$/.exec(method);
    if (!operation) throw Error("dice_action_unavailable");
    const channel = Number(operation[2] || 0);
    if (operation[1] === "status") return { ok: true, feedback: feedback(channel) };
    const sides = channel || (payload?.sides ?? 20);
    if (!Number.isInteger(sides) || sides < 2 || sides > 100)
      return { ok: false, error: "dice_sides_invalid" };
    const roll = draw(sides);
    const finalPreview = differentFace(sides, roll);
    const middlePreview = differentFace(sides, finalPreview);
    const firstPreview = differentFace(sides, middlePreview);
    const startedAt = Date.now();
    rolls.set(channel, {
      roll,
      sides,
      startedAt,
      faces: [firstPreview, middlePreview, finalPreview],
    });
    return { ok: true, roll, sides, feedback: feedback(channel, startedAt) };
  },
};
