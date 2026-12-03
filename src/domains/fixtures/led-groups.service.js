const { randomUUID } = require("node:crypto");
const { readJsonFileWithMetadata, writeJsonFile } = require("../../shared/fs/json-file-store");

const fault = (code) => Object.assign(Error(code), { code });
const empty = { revision: 0, groups: [] };
const idPattern = /^[a-f\d-]{36}$/;
const fixturePattern = /^[a-z\d][a-z\d_.-]{0,63}$/i;
function valid(row) {
  return (
    idPattern.test(row?.id || "") &&
    typeof row.name === "string" &&
    row.name.trim() &&
    row.name.length <= 60 &&
    Array.isArray(row.fixtureIds) &&
    row.fixtureIds.length <= 256 &&
    new Set(row.fixtureIds).size === row.fixtureIds.length &&
    row.fixtureIds.every((id) => typeof id === "string" && fixturePattern.test(id))
  );
}

module.exports = function createLedGroups(storePath, registry) {
  const saved = readJsonFileWithMetadata(storePath, empty).value;
  let state =
    Number.isSafeInteger(saved?.revision) &&
    saved.revision >= 0 &&
    Array.isArray(saved.groups) &&
    saved.groups.length <= 48 &&
    saved.groups.every(valid)
      ? saved
      : empty;
  const snapshot = () => structuredClone(state);
  const resolve = (id) => state.groups.find((row) => row.id === id);
  function commit(groups) {
    const next = { revision: state.revision + 1, groups };
    writeJsonFile(storePath, next, { mode: 0o600 });
    state = next;
    return snapshot();
  }
  function save(input) {
    if (input?.revision !== state.revision) throw fault("led_group_conflict");
    const id = input.id || randomUUID();
    const name = typeof input.name === "string" ? input.name.trim() : "";
    const group = { id, name, fixtureIds: input.fixtureIds };
    if (!valid(group) || !group.fixtureIds.length) throw fault("invalid_led_group");
    const known = new Set(registry.getFixtures().map((fixture) => fixture.id));
    if (!group.fixtureIds.every((fixture) => known.has(fixture)))
      throw fault("led_group_fixture_unavailable");
    if (state.groups.some((row) => row.id !== id && row.name.toLowerCase() === name.toLowerCase()))
      throw fault("led_group_name_in_use");
    const existing = resolve(id);
    if (input.id && !existing) throw fault("led_group_not_found");
    if (!existing && state.groups.length >= 48) throw fault("led_group_limit");
    return {
      ...commit(
        existing
          ? state.groups.map((row) => (row.id === id ? group : row))
          : [...state.groups, group],
      ),
      id,
    };
  }
  function remove(input) {
    if (input?.revision !== state.revision) throw fault("led_group_conflict");
    if (!resolve(input.id)) throw fault("led_group_not_found");
    return commit(state.groups.filter(({ id }) => id !== input.id));
  }
  return { snapshot, save, remove, resolve };
};
