/** LiveSplit owns timing. Use the local Windows pipe with fixed protocol operations. */
const net = require("node:net");
const { fault } = require("./control-deck-config");
const commands = [
  ["startorsplit", "Start / split", "▶"],
  ["unsplit", "Undo split", "↶"],
  ["skipsplit", "Skip split", "⏭"],
  ["pause", "Pause timer", "Ⅱ"],
  ["resume", "Resume timer", "▶"],
  ["reset", "Reset run", "↺"],
];
const phases = new Set(["NotRunning", "Running", "Paused", "Ended"]);
const fields = ["getcurrenttimerphase", "getcurrenttime", "getcurrentsplitname", "getdelta"];
const elapsed = /^[+-]?(?:\d{1,8}\.(?=\d{2}:\d{2}:))?(?:\d{1,4}:){0,2}\d{1,2}(?:\.\d{1,7})?$/;
const shownTime = (time) => (elapsed.test(time) ? time.replace(/(\.\d{3})\d+$/, "$1") : "");
module.exports = ({
  pipe = process.platform === "win32" ? String.raw`\\.\pipe\LiveSplit` : "",
  now = Date.now,
} = {}) => {
  let latest = null,
    lastRead = -Infinity,
    reading = null,
    action = null;
  function exchange(actionCommand, signal) {
    if (!pipe || signal?.aborted)
      return Promise.reject(
        fault(signal?.aborted ? "control_deck_cancelled" : "livesplit_unavailable"),
      );
    return new Promise((resolve, reject) => {
      const socket = net.createConnection(pipe);
      let verified = false,
        buffer = "";
      const replies = [];
      const timer = setTimeout(() => finish("livesplit_unavailable"), 1000);
      function finish(error) {
        clearTimeout(timer);
        signal?.removeEventListener("abort", cancel);
        socket.destroy();
        if (error) reject(fault(error));
        else resolve(replies);
      }
      const cancel = () => finish("control_deck_cancelled");
      socket.setEncoding("utf8");
      socket.once("connect", () => socket.write("ping\n"));
      socket.once("error", () => finish("livesplit_unavailable"));
      socket.once("end", () => finish("livesplit_unavailable"));
      signal?.addEventListener("abort", cancel, { once: true });
      socket.on("data", (chunk) => {
        buffer += chunk;
        if (buffer.length > 4096) return finish("livesplit_unavailable");
        let newline;
        while ((newline = buffer.indexOf("\n")) !== -1) {
          const line = buffer.slice(0, newline).replace(/\r$/, "");
          buffer = buffer.slice(newline + 1);
          if (!verified) {
            if (line !== "pong") return finish("livesplit_unavailable");
            verified = true;
            socket.write([...(actionCommand ? [actionCommand] : []), ...fields].join("\n") + "\n");
          } else {
            replies.push(line);
            if (replies.length === fields.length) return finish();
          }
        }
      });
    });
  }
  async function read(command, signal) {
    const [phase, time, split, delta] = await exchange(command, signal);
    if (!phases.has(phase)) throw fault("livesplit_unavailable");
    return {
      phase,
      time: shownTime(time),
      split: split === "-" ? "" : split.slice(0, 100),
      delta: shownTime(delta),
    };
  }
  return {
    supported: Boolean(pipe),
    snapshot(fresh = false) {
      if (action) return action.catch(() => null);
      if (!pipe) return Promise.resolve(null);
      if (reading) return reading;
      if (!fresh && now() - lastRead < 750) return Promise.resolve(latest);
      reading = read()
        .then(
          (value) => (latest = value),
          () => (latest = null),
        )
        .finally(() => {
          lastRead = now();
          reading = null;
        });
      return reading;
    },
    catalog: () => [
      {
        id: "livesplit.phase",
        label: "LiveSplit timer phase",
        group: "LiveSplit",
        kind: "condition",
        conditionFields: ["status"],
        available: Boolean(pipe),
        conditionStatuses: [
          ["NotRunning", "Ready"],
          ["Running", "Running"],
          ["Paused", "Paused"],
          ["Ended", "Finished"],
        ],
      },
      ...commands.map(([command, label, symbol]) => ({
        id: "livesplit." + command,
        label,
        symbol,
        group: "LiveSplit",
        available: Boolean(pipe),
        parameters: { type: "object", properties: {}, additionalProperties: false },
        defaults: {},
        description:
          "Controls LiveSplit Desktop on this Windows PC. Open LiveSplit before pressing the button.",
      })),
    ],
    async execute(id, signal) {
      const command = commands.find(([key]) => id === "livesplit." + key)?.[0];
      if (!command) throw fault("control_deck_action_unavailable");
      if (action) throw fault("control_deck_busy");
      action = (async () => {
        if (reading) await reading;
        latest = await read(command, signal);
        return latest;
      })();
      try {
        return { ok: true, ...(await action) };
      } catch (error) {
        if (error.code !== "control_deck_cancelled") latest = null;
        throw error;
      } finally {
        lastRead = now();
        action = null;
      }
    },
  };
};
