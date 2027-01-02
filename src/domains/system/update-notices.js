const fs = require("node:fs");
const path = require("node:path");
const { writeJsonFile } = require("../../shared/fs/json-file-store");
const pkg = require("../../../package.json");
const notes = require("./patch-notes.json");
const read = (file) => {
  try {
    const stat = fs.lstatSync(file);
    if (stat.isFile() && stat.size < 64000) return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    /* Older installations may have no update history. */
  }
  return null;
};
module.exports = function updateNotices(
  runtimeDir,
  version = read(path.resolve(__dirname, "../../../RELEASE_BUILD.json"))?.version ||
    pkg.releaseVersion ||
    pkg.version,
) {
  const file = path.join(runtimeDir, "system", "update-notices.json");
  const prior = read(file);
  // Upgrades from releases before this marker existed, including installer upgrades.
  const existing =
    ["pending-health", "available-rollback"].some(
      (name) => read(path.join(runtimeDir, "updates", name + ".json"))?.updatedVersion === version,
    ) || !!read(path.join(runtimeDir, "system", "setup-progress.json"))?.revision;
  let state = prior;
  function save(next) {
    writeJsonFile(file, next, { mode: 0o600 });
    state = next;
  }
  const newer = prior && version.localeCompare(prior.version, "en", { numeric: true }) > 0;
  if (!prior || newer) {
    const show = prior ? newer : existing;
    try {
      save({ version, patch: show, review: show });
    } catch {
      state = null;
    }
  }
  return {
    snapshot() {
      return {
        version,
        sections: notes.version === version ? notes.sections : [],
        patch: state?.version === version && state.patch,
        review: state?.version === version && state.review,
      };
    },
    dismiss(body) {
      if (
        body?.version !== version ||
        state?.version !== version ||
        !["patch", "review"].includes(body?.notice)
      )
        return false;
      if (state[body.notice]) save({ ...state, [body.notice]: false });
      return true;
    },
  };
};
