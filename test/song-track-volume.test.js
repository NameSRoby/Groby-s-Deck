const test = require("node:test");
const assert = require("node:assert/strict");
const create = require("../features/song-request/dist/track-volume");
const { createSongQueue } = require("../features/song-request/dist/domain");
for (const provider of ["spotify", "tidal", "youtube", "soundcloud"]) {
  test(
    provider + " saves explicitly, applies once, survives restart and respects overrides",
    async () => {
      const saved = new Map(),
        outputs = [];
      let song;
      const context = {
        async callCapability(cap, method, payload) {
          if (method === "get") return { ok: true, value: saved.get(payload.key) };
          if (method === "set") {
            saved.set(payload.key, payload.value);
            return { ok: true };
          }
          if (method === "status")
            return { ok: true, connected: true, volumeAvailable: true, current: song };
          outputs.push(payload.value ?? payload.percent);
          return { ok: true };
        },
      };
      const queue = createSongQueue();
      const native = ["spotify", "tidal"].includes(provider);
      const start = () =>
        create({ queue, context, preferences: async () => ({ player: provider }) });
      let levels = start();
      const play = async (uid, id = "123") => {
        song = { uid, trackId: id };
        if (provider === "spotify") song.uri = "spotify:track:" + id;
        if (native)
          return levels.observe(
            {
              method: "status",
              capability:
                provider === "spotify" ? "song.spotify.player.v1" : "song.tidal.experimental.v1",
            },
            { ok: true, connected: true, current: song, volumeAvailable: true },
          );
        const wrapper = {
          ...queue,
          playbackStatus: () => ({ managed: { candidate: { provider, providerItemId: id } } }),
        };
        if (!levels.status() || uid !== last) levels = create({ queue: wrapper, context });
        last = uid;
        return levels.observe(
          {
            method: "acknowledge",
            capability: "song.playback.driver.v1",
            payload: { leaseId: uid },
          },
          { ok: true, code: "started" },
        );
      };
      let last = "";
      await play("one");
      const first = levels.status().token;
      assert.equal(saved.size, 0);
      await levels.save({ token: first, action: "save", level: 35 });
      levels = start();
      await play("two");
      assert.equal(queue.status().volume.control, 35);
      assert.equal(queue.exportSnapshot().volume, 100);
      queue.moderate({ action: "volume", value: 67 });
      await play("two");
      assert.equal(queue.status().volume.control, 67);
      if (native) assert.deepEqual(outputs, [14]);
      await play("three", "456");
      assert.equal(queue.status().volume.control, 100);
      assert.equal((await levels.save({ action: "save", token: first, level: 99 })).ok, false);
      await play("four");
      assert.equal(queue.status().volume.control, 35);
      await levels.save({ action: "forget", token: levels.status().token });
      await play("five");
      assert.equal(queue.status().volume.control, 100);
    },
  );
}
