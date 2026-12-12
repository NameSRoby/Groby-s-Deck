/** Local documents, bounded writes and optimistic concurrency; no account secrets. */
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const {
  readValidatedJson,
  recoverJsonFile,
  writeJsonFile,
} = require("../../shared/fs/json-file-store");
const model = require("../../../public/core/overlay-model");
const { types: gameTypes } = require("../../../public/core/overlay-game-rules");
module.exports = function overlayStore(runtimeDir) {
  const file = path.join(runtimeDir, "system", "stream-overlays.json");
  const read = () => readValidatedJson(file, validate, { maxBytes: 16_000_000 });
  function validate(saved) {
    if (
      !Number.isSafeInteger(saved?.revision) ||
      saved.revision < 0 ||
      !Array.isArray(saved.documents) ||
      saved.documents.length > 20
    )
      throw Error("overlay_library_invalid");
    const documents = saved.documents.map(model.document);
    if (
      documents.some((doc) => !doc.id) ||
      new Set(documents.map((doc) => doc.id)).size !== documents.length
    )
      throw Error("overlay_library_invalid");
    const ids = new Set(documents.map((doc) => doc.id));
    const previous = [];
    for (const raw of Array.isArray(saved.previous) ? saved.previous.slice(0, 20) : []) {
      const doc = model.document(raw);
      if (ids.delete(doc.id)) previous.push(doc);
    }
    return { revision: saved.revision, documents, previous };
  }
  const load = read();
  let state = load.value || { revision: 0, documents: [] };
  let recovered = load.recovered;
  let storageError = load.invalid
    ? "Overlay library needs recovery before changes can be saved."
    : "";
  function commit(documents, expectedRevision, previous = state.previous || []) {
    if (storageError) throw Error(storageError);
    if (expectedRevision !== state.revision)
      throw Error("This overlay library changed in another window. Reload before saving.");
    const ids = new Set(documents.map((doc) => doc.id));
    const next = {
      revision: state.revision + 1,
      documents,
      previous: previous.filter((doc) => ids.has(doc.id)),
    };
    writeJsonFile(file, next, { backup: !recovered });
    recovered = false;
    state = next;
    return snapshot();
  }
  function snapshot() {
    return structuredClone({
      revision: state.revision,
      documents: state.documents,
      recoverableIds: (state.previous || []).map((doc) => doc.id),
      ...(storageError ? { storageError } : {}),
    });
  }
  const stored = (id) => state.documents.find((row) => row.id === id);
  return {
    snapshot,
    recover(input) {
      if (!storageError) return snapshot();
      const { value, reset } = recoverJsonFile(file, read, { revision: 1, documents: [] }, input);
      state = value;
      storageError = "";
      recovered = false;
      return { ...snapshot(), reset };
    },
    revision: () => state.revision,
    widgets: (id) =>
      id === undefined ? state.documents.flatMap((doc) => doc.widgets) : stored(id)?.widgets,
    gameDocuments: (id) =>
      (id === undefined ? state.documents : state.documents.filter((doc) => doc.id === id)).map(
        (doc) => ({
          id: doc.id,
          name: doc.name,
          widgets: doc.widgets.filter((w) => gameTypes.includes(w.type)),
        }),
      ),
    get: (id) => structuredClone(stored(id) || null),
    previous: (id) => structuredClone(state.previous?.find((doc) => doc.id === id) || null),
    save(input) {
      if (Buffer.byteLength(JSON.stringify(input.document), "utf8") > 240000)
        throw Error("This overlay exceeds 240 KB. Shorten tile labels, image URLs or custom code.");
      const doc = model.document(input.document),
        documents = [...state.documents];
      const index = documents.findIndex((row) => row.id === doc.id);
      if (doc.id && index < 0)
        throw Error("That overlay no longer exists. Save it as a new overlay.");
      if (index < 0) {
        if (documents.length >= 20) throw Error("The overlay library is full (20 overlays).");
        doc.id = randomUUID();
        documents.push(doc);
      } else documents[index] = doc;
      let previous = state.previous || [];
      const published = state.documents[index];
      if (published && JSON.stringify(published) !== JSON.stringify(doc))
        previous = [...previous.filter((row) => row.id !== doc.id), published];
      return { ...commit(documents, input.expectedRevision, previous), selectedId: doc.id };
    },
    remove(input) {
      return commit(
        state.documents.filter((row) => row.id !== input.id),
        input.expectedRevision,
      );
    },
  };
};
