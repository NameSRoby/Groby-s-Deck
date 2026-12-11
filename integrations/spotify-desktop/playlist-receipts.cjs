/** Successful desktop playlist writes remain replayable by ID outside the live bridge queue. */
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

module.exports = function playlistReceipts(file) {
  const memory = new Map();
  function use(write, operation) {
    if (!write && !fs.existsSync(file)) return undefined;
    if (write) fs.mkdirSync(path.dirname(file), { recursive: true });
    for (const candidate of [file, file + "-journal", file + "-wal", file + "-shm"]) {
      const stat = fs.lstatSync(candidate, { throwIfNoEntry: false });
      if (stat && !stat.isFile()) throw Error("spotify_playlist_receipts_unavailable");
    }
    const db = new DatabaseSync(file);
    try {
      if (write)
        db.exec(
          "CREATE TABLE IF NOT EXISTS receipts (id TEXT PRIMARY KEY, signature TEXT NOT NULL, payload TEXT NOT NULL)",
        );
      return operation(db);
    } finally {
      db.close();
    }
  }
  return {
    get(id) {
      if (!file) return memory.get(id);
      return use(false, (db) => {
        const row = db.prepare("SELECT signature, payload FROM receipts WHERE id = ?").get(id);
        return row && { signature: row.signature, result: JSON.parse(row.payload) };
      });
    },
    store(id, signature, result) {
      if (!file) memory.set(id, { signature, result });
      else
        use(true, (db) =>
          db
            .prepare("INSERT INTO receipts VALUES (?, ?, ?)")
            .run(id, signature, JSON.stringify(result)),
        );
    },
  };
};
