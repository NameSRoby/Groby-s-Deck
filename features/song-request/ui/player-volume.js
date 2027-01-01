/**
 * Player volume.
 * Developer context and change constraints:
 * docs/DEVELOPMENT.md#song-requests-providers-and-playback
 */
/* exported installPlayerVolumeControls */
function installPlayerVolumeControls(soundcloud) {
  const old = document.querySelector(".volumeControl"),
    group = document.createElement("section");
  group.className = "volumeControl";
  group.id = "playerVolume";
  group.setAttribute("aria-label", "Player volume and output range");
  group.append(...old.childNodes);
  old.replaceWith(group);
  const range = document.createElement("div");
  range.className = "volumeRange";
  const floor = $("volumeFloor"),
    ceiling = $("volumeCeiling");
  floor.parentElement.firstChild.textContent = "MIN OUTPUT %";
  ceiling.parentElement.firstChild.textContent = "MAX OUTPUT %";
  floor.required = ceiling.required = true;
  floor.title = "Actual output when the volume slider is at zero";
  ceiling.title = "Actual output when the volume slider is at 100";
  const save = document.createElement("button");
  save.id = "applyVolumeRange";
  save.type = "button";
  save.textContent = "Apply range";
  range.append(floor.parentElement, ceiling.parentElement, save);
  group.append(range);
  const note = document.createElement("p");
  note.id = "volumeNotice";
  note.setAttribute("role", "status");
  group.append(note);
  const automatic = document.createElement("label");
  automatic.className = "autoTrackLevel";
  automatic.innerHTML =
    '<input id="autoLevelTidal" type="checkbox"><span>Auto-level TIDAL songs<small>Uses the Windows app meter for unsaved songs. Manual changes take priority. For a fixed output, also turn off volume normalization in TIDAL.</small></span>';
  group.append(automatic);
  const enabled = automatic.querySelector("input");
  enabled.onchange = async () => {
    const value = enabled.checked;
    enabled.disabled = true;
    try {
      const reply = await call("song.queue.admin.v1", "configure", { autoLevelTidal: value });
      if (!reply.ok) throw Error(reply.code);
      note.textContent = value
        ? "Auto-level on. The first song sets a reference."
        : "Auto-level off.";
    } catch (error) {
      enabled.checked = !value;
      note.textContent = error.message;
    } finally {
      enabled.disabled = false;
    }
  };
  const song = document.createElement("div");
  song.className = "trackLevel";
  song.hidden = true;
  song.innerHTML =
    '<button type="button">Save song volume</button><span role="status"></span><button type="button">Forget</button>';
  group.append(song);
  const [remember, forget] = song.querySelectorAll("button"),
    label = song.querySelector("span");
  let track = null,
    writing = false;
  function describe() {
    song.hidden = !track;
    if (!track) return;
    forget.hidden = track.saved == null;
    remember.disabled = forget.disabled = writing;
    label.textContent = writing
      ? "Saving..."
      : track.error ||
        (track.saved == null
          ? track.adjusted != null
            ? "Auto-leveled to " + track.adjusted + "%"
            : "No level saved"
          : "Saved for this song " + track.saved + "%");
  }
  async function storeLevel(action) {
    if (!track || writing) return;
    const token = track.token;
    const level = slider.valueAsNumber;
    writing = true;
    describe();
    try {
      const reply = await call("song.player.preferences.v1", "track-volume", {
        action,
        token,
        level,
      });
      if (!reply.ok) throw Error(reply.code);
      if (track?.token === token) track = { token, saved: action === "save" ? level : null };
    } catch (error) {
      if (track?.token === token) track.error = error.message;
    } finally {
      writing = false;
      describe();
    }
  }
  remember.onclick = () => storeLevel("save");
  forget.onclick = () => storeLevel("forget");
  let lastOutput;
  let busy = false,
    nativeAvailable = false,
    generation = 0,
    volumeRevision = 0,
    pendingRevision = 0,
    volumePointer = false,
    volumeProtectUntil = 0,
    lastProvider;
  const selected = () => window.grobyPlaybackProvider?.();
  async function native() {
    if (selected() === "spotify") {
      if (!nativeAvailable) throw Error("Choose an active Premium playback device in Setup first.");
      const reply = await call("song.spotify.player.v1", "control", {
        action: "volume",
        value: outputVolume(),
      });
      if (!reply.ok) throw Error(reply.error || "Spotify volume could not be confirmed.");
      return;
    }
    if (selected() !== "tidal") return;
    if (!nativeAvailable)
      throw new Error("Update the TIDAL companion in Setup to enable native volume control.");
    const reply = await call("song.tidal.experimental.v1", "volume", {
      percent: outputVolume(),
    });
    if (!reply.ok)
      throw new Error(
        tidalErrorMessage(new Error(reply.error || "TIDAL volume could not be confirmed.")),
      );
  }
  function preview() {
    const output = outputVolume();
    $("volumeOut").textContent = $("volume").value + " // OUTPUT " + output + "%";
    if (selected() === "youtube") player?.setVolume?.(output);
    if (selected() === "soundcloud") soundcloud.setVolume(output);
  }
  async function applyRange() {
    if (busy) return;
    if (!floor.reportValidity() || !ceiling.reportValidity()) return;
    if (Number(floor.value) > Number(ceiling.value)) {
      note.textContent = "Minimum output cannot exceed maximum output.";
      return;
    }
    const nextFloor = Number(floor.value),
      nextCeiling = Number(ceiling.value);
    busy = true;
    save.disabled = floor.disabled = ceiling.disabled = true;
    try {
      const reply = await call("song.queue.admin.v1", "configure", {
        volumeFloorPercent: nextFloor,
        volumeCeilingPercent: nextCeiling,
      });
      if (!reply.ok) throw new Error(reply.code || "Output range could not be saved.");
      volumeFloorPercent = nextFloor;
      volumeCeilingPercent = nextCeiling;
      volumeDraftDirty = false;
      preview();
      note.textContent = "Output range saved.";
      if (["tidal", "spotify"].includes(selected()) && nativeAvailable) await native();
      await refreshState();
    } catch (error) {
      note.textContent = error.message;
    } finally {
      busy = false;
      save.disabled = floor.disabled = ceiling.disabled = false;
    }
  }
  for (const input of [floor, ceiling]) {
    input.oninput = () => {
      volumeDraftDirty = true;
    };
    input.onchange = () => void applyRange();
    input.onkeydown = (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        void applyRange();
      }
    };
  }
  save.onclick = () => void applyRange();
  $("volume").setAttribute("aria-label", "Player volume");
  const slider = $("volume");
  const volume = globalThis.GrobyLiveInput(
    async ({ value, provider, revision }) => {
      if (selected() !== provider || revision !== volumeRevision) return;
      const reply = await call("song.queue.admin.v1", "moderate", {
        action: "volume",
        value,
        operatorPlayback: true,
      });
      if (!reply.ok) throw new Error(reply.code || reply.reason || "Volume could not be saved.");
      if (selected() === provider && revision === volumeRevision)
        note.textContent = "Volume adjusted.";
    },
    {
      interval: 220,
      onError(error, { provider, revision }) {
        if (selected() !== provider || revision !== volumeRevision) return;
        volumeProtectUntil = 0;
        note.textContent = error.message;
      },
    },
  );
  slider.addEventListener("pointerdown", () => {
    volumePointer = true;
  });
  const release = () => {
    volumePointer = false;
  };
  window.addEventListener("pointerup", release);
  window.addEventListener("pointercancel", release);
  slider.addEventListener("blur", release);
  slider.oninput = () => {
    volumeProtectUntil = Date.now() + 1800;
    preview();
    note.textContent = "Adjusting volume…";
    pendingRevision = ++volumeRevision;
    volume.push({ value: slider.valueAsNumber, provider: selected(), revision: pendingRevision });
  };
  window.grobyPlayerVolume = {
    sync(state) {
      if (
        volumePointer ||
        (pendingRevision === volumeRevision && volume.active()) ||
        Date.now() < volumeProtectUntil
      )
        return false;
      if (!Number.isFinite(state?.control) || !Number.isFinite(state?.outputPercent)) return false;
      slider.value = state.control;
      $("volumeOut").textContent = `${slider.value} // OUTPUT ${state?.outputPercent ?? 40}%`;
      const output = state?.outputPercent ?? 40;
      if (lastOutput !== output && selected() === "youtube" && player?.setVolume) {
        player.setVolume(output);
        lastOutput = output;
      }
      return true;
    },
  };
  slider.onchange = () => void refreshState();
  async function select() {
    const provider = selected();
    if (provider !== lastProvider) {
      // A recent drag protects the current provider from stale polling results.
      // Once the provider changes, its first status read must be allowed to win.
      volumeProtectUntil = 0;
      volumePointer = false;
      volumeRevision++;
      lastProvider = provider;
    }
    lastOutput = undefined;
    const current = ++generation;
    automatic.hidden = !["tidal", "combined"].includes(selected());
    group.hidden = false;
    floor.parentElement.hidden = false;
    ceiling.parentElement.hidden = false;
    nativeAvailable = false;
    $("volume").disabled = selected() === "tidal";
    note.textContent =
      selected() === "tidal"
        ? "Checking TIDAL volume control..."
        : "The output range applies to YouTube and SoundCloud playback.";
    if (selected() !== "tidal") return;
    try {
      const status = await call("song.tidal.experimental.v1", "status", null);
      if (current !== generation) return;
      nativeAvailable = status.connected === true && status.volumeAvailable === true;
      $("volume").disabled = !nativeAvailable;
      note.textContent = nativeAvailable
        ? "Controls TIDAL Desktop volume."
        : "Use TIDAL for volume until its companion is updated and connected. You can still edit the output range here.";
    } catch {
      if (current === generation)
        note.textContent = "Connect TIDAL Desktop in Setup to control its volume.";
    }
  }
  return {
    select,
    track(state, auto) {
      automatic.hidden = !["tidal", "combined"].includes(selected());
      if (!enabled.disabled) enabled.checked = auto === true;
      if (!writing || state?.token !== track?.token) {
        track = state;
        describe();
      }
    },
    spotifyStatus(status) {
      if (selected() !== "spotify") return;
      group.hidden = !status.volumeAvailable;
      nativeAvailable = status.connected && status.volumeAvailable;
      $("volume").disabled = !nativeAvailable;
      note.textContent = nativeAvailable
        ? "Controls volume on your selected Spotify Premium device."
        : "Choose an active device that supports volume control in Spotify Setup.";
    },
    nativeStatus(status) {
      if (selected() !== "tidal") return;
      const previous = nativeAvailable;
      nativeAvailable = status?.connected === true && status.volumeAvailable === true;
      $("volume").disabled = !nativeAvailable;
      if (nativeAvailable && !previous && !busy)
        note.textContent = "Controls TIDAL Desktop volume.";
    },
  };
}
