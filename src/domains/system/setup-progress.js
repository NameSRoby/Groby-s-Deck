/** Setup history is presentation data. Reads never pair devices, start players or run actions. */
const fs = require("node:fs"),
  path = require("node:path");
const { writeJsonFile } = require("../../shared/fs/json-file-store");
const base = ["lights", "twitch", "music", "deck", "overlays"];
const goals = {
  requests: ["twitch", "music", "method", "moderation", "playback"],
  commands: ["twitch", "command"],
  twitch: ["twitch"],
  music: ["music"],
  lights: ["lights"],
  deck: ["deck"],
  overlays: ["overlays"],
};
const manual = ["method", "moderation", "playback", "command"];
const features = [...base, ...manual];
const validGoals = (value) =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every((id) => typeof id === "string" && Object.hasOwn(goals, id)) &&
  new Set(value).size === value.length;
const steps = (state) =>
  state.goals ? [...new Set(state.goals.flatMap((id) => goals[id]))] : base;
module.exports = ({ runtimeDir, readFacts }) => {
  const file = path.join(runtimeDir, "system", "setup-progress.json");
  const firstInstall = fs.existsSync(path.join(runtimeDir, "system", "welcome.pending"));
  let state = {
      version: 1,
      revision: 0,
      dismissed: false,
      completed: false,
      skipped: [],
      done: [],
    },
    invalid = false,
    flight = null;
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16000) throw Error();
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    if (
      saved.version !== 1 ||
      !Number.isSafeInteger(saved.revision) ||
      saved.revision < 0 ||
      typeof saved.dismissed !== "boolean" ||
      typeof saved.completed !== "boolean" ||
      (saved.goals !== undefined && !validGoals(saved.goals)) ||
      !Array.isArray(saved.skipped) ||
      !Array.isArray(saved.done) ||
      [...saved.skipped, ...saved.done].some((id) => !features.includes(id)) ||
      new Set(saved.skipped).size !== saved.skipped.length ||
      new Set(saved.done).size !== saved.done.length
    )
      throw Error();
    if (
      Object.keys(saved).some(
        (k) =>
          !["version", "revision", "dismissed", "completed", "skipped", "done", "goals"].includes(
            k,
          ),
      )
    )
      throw Error();
    state = {
      version: 1,
      revision: saved.revision,
      ...(saved.goals && { goals: saved.goals }),
      dismissed: saved.dismissed,
      completed: saved.completed,
      skipped: saved.skipped,
      done: saved.done,
    };
  } catch (error) {
    invalid = error.code !== "ENOENT";
  }
  function commit(next) {
    if (invalid) throw Error("setup_progress_unavailable");
    next = { ...next, revision: state.revision + 1 };
    writeJsonFile(file, next, { mode: 0o600 });
    state = next;
  }
  async function snapshot() {
    if (invalid) return { ok: false, error: "setup_progress_unavailable" };
    if (flight) return flight;
    flight = Promise.resolve()
      .then(() => readFacts(steps(state)))
      .then((facts) => {
        const nextDone = features.filter((id) => state.done.includes(id) || facts[id] === true);
        const plan = steps(state);
        const complete = plan.every((id) => nextDone.includes(id) || state.skipped.includes(id));
        if (
          JSON.stringify(nextDone) !== JSON.stringify(state.done) ||
          (!state.completed && complete)
        )
          commit({ ...state, done: nextDone, completed: complete });
        return {
          ok: true,
          ...state,
          welcome: firstInstall && !state.dismissed && !state.goals,
          resume: firstInstall && !state.dismissed && !state.completed && Boolean(state.goals),
          chat: facts.chat === true,
          roles: facts.roles === true,
          replies: facts.replies === true,
          intakePaused: facts.intakePaused === true,
          points: facts.points === true,
          requestMode: ["chat", "points"].includes(facts.requestMode) ? facts.requestMode : null,
          twitchActive: facts.twitchActive === true,
          musicActive: facts.musicActive === true,
          features: plan.map((id) => ({
            id,
            done: state.done.includes(id),
            ready: facts[id] === true,
            ...(id === "lights" && { verified: facts.lightsVerified === true }),
            skipped: state.skipped.includes(id),
          })),
        };
      })
      .finally(() => {
        flight = null;
      });
    return flight;
  }
  async function update(input) {
    if (
      !input ||
      Object.keys(input).some((k) => !["action", "feature", "revision", "goals"].includes(k)) ||
      !["dismiss", "show", "review", "plan", "confirm", "skip", "restore"].includes(input.action) ||
      (input.action === "plan" ? !validGoals(input.goals) : input.goals !== undefined) ||
      (input.action === "confirm" && !manual.includes(input.feature)) ||
      (["skip", "restore", "confirm"].includes(input.action)
        ? !steps(state).includes(input.feature)
        : input.feature !== undefined)
    )
      throw Error("setup_progress_invalid");
    if (input.revision !== state.revision) throw Error("setup_progress_conflict");
    const next = structuredClone(state);
    if (input.action === "dismiss") next.dismissed = true;
    if (input.action === "review") next.dismissed = false;
    if (input.action === "plan") {
      next.goals = input.goals;
      next.dismissed = false;
      next.completed = false;
      next.skipped = [];
      next.done = next.done.filter((id) => steps(next).includes(id));
    }
    if (input.action === "confirm") {
      next.done = [...new Set([...next.done, input.feature])];
      next.skipped = next.skipped.filter((id) => id !== input.feature);
    }
    if (input.action === "show") {
      delete next.goals;
      next.dismissed = false;
      next.completed = false;
      next.skipped = [];
      next.done = [];
    }
    if (input.action === "skip") next.skipped = [...new Set([...next.skipped, input.feature])];
    if (input.action === "restore") {
      next.skipped = next.skipped.filter((id) => id !== input.feature);
      next.completed = false;
      next.dismissed = false;
    }
    commit(next);
    return snapshot();
  }
  return { snapshot, update };
};
