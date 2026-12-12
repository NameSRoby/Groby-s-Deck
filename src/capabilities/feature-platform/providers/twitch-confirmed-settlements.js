/** Confirmed decisions retain replay protection without consuming pending capacity. */
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

module.exports = function confirmedSettlements(filename, now) {
  const file = filename && filename + ".confirmed.sqlite";
  const memory = new Map();
  const key = (row) => JSON.stringify([row.broadcasterId, row.rewardId, row.redemptionId]);
  const cutoff = () => now() - 7 * 86400000;
  let prunedAt = -Infinity;

  function database(write, operation) {
    if (!write && !fs.existsSync(file)) return undefined;
    if (write) fs.mkdirSync(path.dirname(file), { recursive: true });
    for (const candidate of [file, file + "-journal", file + "-wal", file + "-shm"]) {
      const stat = fs.lstatSync(candidate, { throwIfNoEntry: false });
      if (stat && !stat.isFile()) throw Error("twitch_journal_unavailable");
    }
    const db = new DatabaseSync(file);
    try {
      if (write)
        db.exec(`
        CREATE TABLE IF NOT EXISTS confirmed (
          id TEXT PRIMARY KEY, broadcaster TEXT NOT NULL, redemption TEXT NOT NULL,
          updated INTEGER NOT NULL, payload TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS confirmed_by_redemption ON confirmed (broadcaster, redemption);
        CREATE INDEX IF NOT EXISTS confirmed_by_time ON confirmed (updated);
      `);
      return operation(db);
    } finally {
      db.close();
    }
  }

  function store(rows) {
    if (!rows.length) return;
    const expire = now() - prunedAt >= 3600000;
    if (!file) {
      if (expire) for (const [id, row] of memory) if (row.updatedAt <= cutoff()) memory.delete(id);
      for (const row of rows) memory.set(key(row), { ...row });
    } else {
      database(true, (db) => {
        const put = db.prepare("INSERT OR REPLACE INTO confirmed VALUES (?, ?, ?, ?, ?)");
        db.exec("BEGIN");
        try {
          if (expire) db.prepare("DELETE FROM confirmed WHERE updated <= ?").run(cutoff());
          for (const row of rows)
            put.run(
              key(row),
              row.broadcasterId,
              row.redemptionId,
              row.updatedAt,
              JSON.stringify(row),
            );
          db.exec("COMMIT");
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
      });
    }
    if (expire) prunedAt = now();
  }

  function get(input) {
    if (!file) {
      const row = memory.get(key(input));
      return row?.updatedAt > cutoff() ? row : undefined;
    }
    return database(false, (db) => {
      const row = db
        .prepare("SELECT payload FROM confirmed WHERE id = ? AND updated > ?")
        .get(key(input), cutoff());
      return row && JSON.parse(row.payload);
    });
  }

  function song(broadcaster, redemption) {
    const rows = file
      ? database(false, (db) =>
          db
            .prepare(
              "SELECT payload FROM confirmed WHERE broadcaster = ? AND redemption = ? AND updated > ?",
            )
            .all(broadcaster, redemption, cutoff())
            .map(({ payload }) => JSON.parse(payload)),
        ) || []
      : [...memory.values()].filter(
          (row) =>
            row.broadcasterId === broadcaster &&
            row.redemptionId === redemption &&
            row.updatedAt > cutoff(),
        );
    return rows.find((row) => row.songRequest === true);
  }

  function excludeArchived(rows) {
    if (!rows.length) return rows;
    return (
      database(false, (db) => {
        const lookup = db.prepare("SELECT 1 FROM confirmed WHERE id = ? AND updated >= ?");
        return rows.filter((row) => !lookup.get(key(row), row.updatedAt));
      }) ?? rows
    );
  }

  return { store, get, song, excludeArchived };
};
