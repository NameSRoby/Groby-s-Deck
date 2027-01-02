/**
 * Adapter.
 * Developer context and change constraints:
 * docs/DEVELOPMENT.md#desktop-companions
 */
// App-specific hooks. Account credentials and media streams never leave TIDAL.
exports.createAdapter = function createAdapter(redux, unloads, options = {}) {
  const clean = (value, maximum) =>
    String(value || "")
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .trim()
      .slice(0, maximum);
  async function resolve(id) {
    const result = await redux.interceptActionResp(
      () =>
        redux.actions["content/LOAD_SINGLE_MEDIA_ITEM"]({
          id,
          itemType: "track",
        }),
      unloads,
      ["content/LOAD_SINGLE_MEDIA_ITEM_SUCCESS"],
      ["content/LOAD_SINGLE_MEDIA_ITEM_FAIL"],
      {
        timeoutMs: 3500,
        predicate: (value) =>
          String(
            value?.mediaItem?.item?.id ??
              value?.mediaItem?.id ??
              (typeof value === "string" ? value : value?.id),
          ) === id,
      },
    );
    const item = result?.mediaItem?.item || result?.mediaItem;
    if (
      !item ||
      String(item.id) !== id ||
      item.contentType !== "track" ||
      item.allowStreaming !== true ||
      item.streamReady !== true
    )
      throw new Error("tidal_track_not_playable");
    const durationMs = Math.trunc(Number(item.duration) * 1000);
    if (!Number.isInteger(durationMs) || durationMs < 1 || durationMs > 86400000)
      throw new Error("tidal_duration_invalid");
    const title =
      item.version &&
      !String(item.title || "")
        .toLowerCase()
        .includes(String(item.version).toLowerCase())
        ? `${item.title} (${item.version})`
        : item.title;
    return {
      provider: "tidal",
      providerItemId: id,
      title: clean(title, 200),
      artists: (item.artists || []).slice(0, 8).map((artist) => clean(artist.name, 100)),
      album: clean(item.album?.title, 200),
      durationMs,
    };
  }
  function elements() {
    const state = redux.store.getState();
    const localDevice =
      state.player === "BOOMBOX" ||
      (state.player &&
        typeof state.player === "object" &&
        typeof state.player.activeDeviceId === "string" &&
        state.remotePlayback?.isConnected === false);
    if (
      !Array.isArray(state.playQueue?.elements) ||
      !localDevice ||
      state.playQueue.type === "cloud" ||
      state.remotePlayback?.remotePlaybackReceiverState > 0 ||
      !["PLAYER_SDK", "WEBPLAYER"].includes(state.activePlayer?.activePlayer)
    )
      throw new Error("tidal_local_queue_required");
    return state.playQueue.elements;
  }
  function manualRows(rows, currentIndex) {
    const cloud = redux.store.getState().playQueue.type === "cloudV2";
    return rows
      .slice(currentIndex + 1)
      .filter((item) =>
        cloud ? item.context?.type === "UNKNOWN" : item.priority === "priority_keep",
      );
  }
  function queueSnapshot() {
    try {
      const rows = elements(),
        currentIndex = redux.store.getState().playQueue.currentIndex;
      if (!rows[currentIndex]?.uid) return null;
      const upcoming = manualRows(rows, currentIndex);
      const currentTrackId = String(rows[currentIndex].mediaItemId);
      return {
        count: upcoming.length,
        currentUid: String(rows[currentIndex].uid),
        ...(/^[1-9][0-9]{0,19}$/.test(currentTrackId) ? { currentTrackId } : {}),
        uids: upcoming.slice(0, 50).map((item) => String(item.uid)),
      };
    } catch {
      return null;
    }
  }
  function queueStatus() {
    try {
      const rows = elements(),
        state = redux.store.getState();
      if (!rows[state.playQueue.currentIndex]?.uid) return "inactive";
      if (state.playQueue.type === "cloudV2" && !state.cloudQueueV2?.queueId) return "initializing";
      if (!redux.actions["playQueue/ADD_MEDIA_ITEMS_TO_QUEUE"]) return "unsupported";
      return "ready";
    } catch {
      return "local-required";
    }
  }
  async function append(id, deadline = Infinity) {
    let writeAttempted = false;
    try {
      await resolve(id);
      if (options.isStopped?.() || Date.now() >= deadline) throw new Error("tidal_command_expired");
      const rows = elements();
      const before = rows.map((item) => ({
        uid: item.uid,
        mediaItemId: String(item.mediaItemId),
      }));
      if (!before.length) throw new Error("tidal_initialized_queue_required");
      const previousUids = new Set(before.map((item) => item.uid));
      const currentIndex = redux.store.getState().playQueue.currentIndex;
      const currentUid = before[currentIndex]?.uid;
      if (!currentUid) throw new Error("tidal_initialized_queue_required");
      if (manualRows(rows, currentIndex).length >= 10) throw new Error("tidal_native_queue_full");
      // Append behind upcoming manual requests, before the playlist resumes.
      // Cloud-v2 marks ALL restored future items priority_keep, so distinguish
      // its manual queue by UNKNOWN source context rather than priority alone.
      const cloud = redux.store.getState().playQueue.type === "cloudV2";
      let insertionIndex = currentIndex + 1;
      while (
        insertionIndex < rows.length &&
        (cloud
          ? rows[insertionIndex].context?.type === "UNKNOWN"
          : rows[insertionIndex].priority === "priority_keep")
      )
        insertionIndex++;
      // Use the same entry point as TIDAL's own single-track queue UI. This
      // hydrates metadata, honors content restrictions and selects the active
      // local/cloud-v2 queue saga. Never clear, play-now or rebuild the queue.
      if (
        redux.store.getState().playQueue.type === "cloudV2" &&
        !redux.store.getState().cloudQueueV2?.queueId
      )
        throw new Error("tidal_cloud_queue_required");
      writeAttempted = true;
      redux.actions["playQueue/ADD_MEDIA_ITEMS_TO_QUEUE"]({
        sourceContext: { type: "UNKNOWN" },
        mediaItemIds: [id],
        position: insertionIndex,
        options: { overwritePlayQueue: false },
      });
      // Queue updates are asynchronous in current TIDAL. Confirm the native UID,
      // exact FIFO position and preservation of every previous item/current track.
      const until = Math.min(deadline, Date.now() + 4500);
      do {
        const after = elements(),
          added = after[insertionIndex];
        if (
          after.length === before.length + 1 &&
          added?.uid &&
          !previousUids.has(added.uid) &&
          String(added.mediaItemId) === id &&
          after[redux.store.getState().playQueue.currentIndex]?.uid === currentUid &&
          before.every((item, index) => {
            const retained = after[index < insertionIndex ? index : index + 1];
            return retained?.uid === item.uid && String(retained.mediaItemId) === item.mediaItemId;
          })
        ) {
          return {
            appended: true,
            uid: String(added.uid),
            placement: "fifo",
          };
        }
        if (options.isStopped?.() || Date.now() >= until) break;
        await new Promise((resolve) => setTimeout(resolve, 50));
      } while (Date.now() < until);
      throw new Error("tidal_append_unconfirmed");
    } catch (error) {
      error.writeAttempted = writeAttempted;
      throw error;
    }
  }
  async function remove(targets, deadline = Infinity) {
    let writeAttempted = false;
    try {
      if (
        !Array.isArray(targets) ||
        !targets.length ||
        targets.length > 25 ||
        targets.some(
          (row) =>
            !/^[A-Za-z0-9_-]{1,160}$/.test(row.uid || "") ||
            !/^[1-9][0-9]{0,19}$/.test(row.trackId || ""),
        ) ||
        new Set(targets.map((row) => row.uid)).size !== targets.length
      )
        throw new Error("tidal_remove_invalid");
      const removed = [];
      // Remove upcoming requests first, then skip a matching current request.
      const ordered = [...targets].sort(
        (a, b) =>
          Number(a.uid === queueSnapshot()?.currentUid) -
          Number(b.uid === queueSnapshot()?.currentUid),
      );
      for (const target of ordered) {
        if (options.isStopped?.() || Date.now() >= deadline)
          throw new Error("tidal_command_expired");
        const before = elements(),
          state = redux.store.getState(),
          index = before.findIndex((row) => String(row.uid) === target.uid);
        if (index < 0 || index < state.playQueue.currentIndex) {
          removed.push(target.uid);
          continue;
        }
        if (String(before[index].mediaItemId) !== target.trackId)
          throw new Error("tidal_remove_invalid");
        const current = index === state.playQueue.currentIndex;
        const action =
          redux.actions[current ? "playbackControls/SKIP_NEXT" : "playQueue/REMOVE_ELEMENT"];
        if (!action || (current && index + 1 >= before.length))
          throw new Error("tidal_remove_unavailable");
        writeAttempted = true;
        action(current ? undefined : { uid: target.uid });
        const until = Math.min(deadline, Date.now() + 2500);
        let confirmed = false;
        do {
          const after = elements(),
            currentUid = after[redux.store.getState().playQueue.currentIndex]?.uid;
          confirmed = current
            ? String(currentUid) !== target.uid && Boolean(currentUid)
            : !after.some((row) => String(row.uid) === target.uid);
          if (confirmed) break;
          if (options.isStopped?.() || Date.now() >= until) break;
          await new Promise((resolve) => setTimeout(resolve, 50));
        } while (Date.now() < until);
        if (!confirmed) throw new Error("tidal_remove_unconfirmed");
        removed.push(target.uid);
      }
      return { removed: true, uids: removed, queue: queueSnapshot() };
    } catch (error) {
      error.writeAttempted = writeAttempted;
      throw error;
    }
  }
  function canSetVolume() {
    const state = redux.store.getState();
    return Boolean(
      redux.actions["playbackControls/SET_VOLUME"] &&
      Number.isFinite(state?.playbackControls?.volume) &&
      ["PLAYER_SDK", "WEBPLAYER"].includes(state.activePlayer?.activePlayer) &&
      state.player !== "REMOTE_PLAYBACK" &&
      state.player !== "GOOGLE_CAST" &&
      state.remotePlayback?.isConnected !== true &&
      !(state.remotePlayback?.remotePlaybackReceiverState > 0),
    );
  }
  async function setVolume(percent, deadline = Infinity) {
    if (
      !Number.isInteger(percent) ||
      percent < 0 ||
      percent > 100 ||
      options.isStopped?.() ||
      Date.now() >= deadline
    )
      throw new Error("tidal_volume_invalid");
    if (!canSetVolume()) throw new Error("tidal_volume_unavailable");
    redux.actions["playbackControls/SET_VOLUME"]({ volume: percent });
    const until = Math.min(deadline, Date.now() + 1500);
    do {
      if (Math.abs(redux.store.getState().playbackControls.volume - percent) < 0.5)
        return { percent };
      if (options.isStopped?.()) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    } while (Date.now() < until);
    throw new Error("tidal_volume_unconfirmed");
  }
  return {
    resolve,
    append,
    remove,
    setVolume,
    async dislike(trackId, uid, expiresAt) {
      const row = elements()[redux.store.getState().playQueue.currentIndex];
      if (
        !uid ||
        String(row?.uid) !== uid ||
        String(row?.mediaItemId) !== trackId ||
        Date.now() >= expiresAt
      )
        throw Error("tidal_current_changed");
      if (
        !redux.actions["blocks/BLOCK"] ||
        !/^(?:mix|radio|trackRadio|artistRadio|track_radio|artist_radio)$/i.test(
          row.context?.type,
        ) ||
        (row.type && row.type.toLowerCase() !== "track")
      )
        throw Error("tidal_block_unavailable");
      const payload = { context: row.context, itemId: row.mediaItemId, itemType: "track" };
      await redux.interceptActionResp(
        () => redux.actions["blocks/BLOCK"](payload),
        unloads,
        ["blocks/COMMIT_BLOCK_SUCCESS"],
        ["blocks/COMMIT_BLOCK_FAIL"],
        {
          timeoutMs: Math.min(8500, expiresAt - Date.now()),
          predicate: (result) => result?.itemType === "track" && String(result?.itemId) === trackId,
        },
      );
      return { blocked: true, trackId };
    },
    volumePercent: () =>
      canSetVolume() ? Math.round(redux.store.getState().playbackControls.volume) : undefined,
    canSetVolume,
    queueSnapshot,
    canRemove: () =>
      Boolean(
        redux.actions["playQueue/REMOVE_ELEMENT"] && redux.actions["playbackControls/SKIP_NEXT"],
      ),
    queueStatus,
    ready: () => queueStatus() === "ready",
  };
};
