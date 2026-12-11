// [TITLE] Module: shared/fs/json-file-store.js
// [TITLE] Purpose: safe JSON disk IO helpers
// [TITLE] Functionality Index:
// [TITLE] - clone JSON-safe values
// [TITLE] - read JSON with deterministic fallback handling
// [TITLE] - write JSON with directory creation and canonical formatting

const fs = require("fs");
const path = require("path");
const { randomUUID } = require("node:crypto");

function cloneJsonSafe(value, fallback = null) {
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return fallback;
  }
}

function readJsonFileWithMetadata(filePath, fallback = {}) {
  const target = String(filePath || "").trim();
  for (const candidate of [target, target ? `${target}.bak` : ""]) {
    if (!candidate) continue;
    try {
      return {
        value: JSON.parse(fs.readFileSync(candidate, "utf8")),
        source: candidate === target ? "primary" : "backup",
        recovered: candidate !== target,
      };
    } catch {}
  }
  return {
    value: cloneJsonSafe(fallback, fallback),
    source: "fallback",
    recovered: false,
  };
}

function readJsonFile(filePath, fallback = {}) {
  return readJsonFileWithMetadata(filePath, fallback).value;
}

function readValidatedJson(filePath, validate, { maxBytes = 5000000 } = {}) {
  let invalid = false;
  for (const candidate of [filePath, filePath + ".bak"]) {
    try {
      const stat = fs.lstatSync(candidate);
      if (!stat.isFile() || stat.size > maxBytes) throw Error("invalid_json_store");
      const contents = fs.readFileSync(candidate, "utf8");
      return { value: validate(JSON.parse(contents)), recovered: candidate !== filePath };
    } catch (error) {
      if (error.code !== "ENOENT") invalid = true;
    }
  }
  return { invalid };
}

function validPrimary(target) {
  try {
    const bytes = fs.readFileSync(target, "utf8");
    JSON.parse(bytes);
    return bytes;
  } catch (error) {
    if (error.code === "ENOENT" || error instanceof SyntaxError) return null;
    throw error;
  }
}

/** Recover a store whose writes were blocked on validation. Save the original
 * bytes before replacing either copy so a later repair can still use them. */
function recoverJsonFile(file, read, blank, input) {
  if (
    !input ||
    typeof input.reset !== "boolean" ||
    Object.keys(input).some((key) => key !== "reset")
  )
    throw Object.assign(Error("Invalid recovery request."), { code: "storage_recovery_invalid" });
  const { value: found, recovered } = read();
  if (found && !recovered) return { value: found, reset: false };
  if (!found && !input.reset)
    throw Object.assign(Error("A fresh library requires confirmation."), {
      code: "storage_recovery_reset_required",
    });

  const archiveId = randomUUID();
  for (const source of [file, file + ".bak"]) {
    const stat = fs.lstatSync(source, { throwIfNoEntry: false });
    if (!stat) continue;
    if (!stat.isFile())
      throw Object.assign(Error("Move the damaged library file and try again."), {
        code: "storage_recovery_unavailable",
      });
    fs.copyFileSync(source, `${source}.recovery-${archiveId}`, fs.constants.COPYFILE_EXCL);
  }
  const value = found || blank;
  writeJsonFile(file, value, { mode: 0o600, backup: false });
  return { value, reset: !found };
}

function writeJsonFile(filePath, value, options = {}) {
  // [DEV] Write path is guarded so callers cannot silently write to empty path tokens.
  const target = String(filePath || "").trim();
  if (!target) {
    throw new Error("writeJsonFile requires a valid file path");
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temporary = path.join(
    path.dirname(target),
    `.${path.basename(target)}.${process.pid}.${process.hrtime.bigint()}.tmp`,
  );
  const backup = `${target}.bak`;
  const backupTemporary = `${temporary}.bak`;
  try {
    fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, {
      encoding: "utf8",
      flag: "wx",
      mode: options.mode,
    });
    const primary = options.backup === false ? null : validPrimary(target);
    if (primary !== null) {
      fs.writeFileSync(backupTemporary, primary, { flag: "wx", mode: options.mode ?? 0o600 });
      fs.renameSync(backupTemporary, backup);
    }
    fs.renameSync(temporary, target);
  } catch (error) {
    try {
      fs.rmSync(temporary, { force: true });
      fs.rmSync(backupTemporary, { force: true });
    } catch {}
    throw error;
  }
  return value;
}

module.exports = {
  cloneJsonSafe,
  readJsonFile,
  readJsonFileWithMetadata,
  readValidatedJson,
  recoverJsonFile,
  writeJsonFile,
};
