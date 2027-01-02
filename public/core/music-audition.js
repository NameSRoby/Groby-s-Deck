/** Transport for a virtual A/B room. Only explicit Use or Undo can change settings. */
globalThis.GrobyAudition = ({ $, request, catalog, action, call, renderView, getView }) => {
  const panel = $("audition"),
    seek = $("sampleSeek"),
    play = $("samplePlay"),
    message = $("sampleStatus");
  const profiles = catalog.looks.filter((l) => l.kind === "profile");
  const sides = ["A", "B"];
  const { counts, defaultCount, passages, stepMs, durationMs } = catalog.audition;
  $("profileCount").textContent = profiles.length + " profiles";
  $("sampleCount").replaceChildren(...counts.map((n) => new Option(String(n), String(n))));
  $("sampleCount").value = String(defaultCount);
  $("passage").replaceChildren(
    ...Object.entries(passages).map(([id, label]) => new Option(label, id)),
  );
  seek.max = durationMs - stepMs;
  seek.step = stepMs;
  seek.value = durationMs * 0.56;
  let firstPlay = true;
  const preferred = profiles.filter(
    (p) => p.lights <= defaultCount - Number($("sampleDesk").checked) && p.lights > 1,
  );
  const defaults = preferred.length >= 2 ? preferred : profiles;
  let frames,
    raf,
    generation = 0,
    previous,
    pending = false,
    loading = false;
  let file;
  const selected = (side) => {
    const id = $("side" + side).value;
    return (
      profiles.find((p) => p.id === id) || {
        id,
        label: id === "file" ? "Imported look" : "Current settings",
        summary: id === "file" ? "Imported recipe" : "Your configured recipe",
        lights: 1,
      }
    );
  };
  function pause() {
    cancelAnimationFrame(raf);
    raf = null;
    play.textContent = "Play sample";
  }
  function draw() {
    const t = seek.valueAsNumber;
    $("sampleTime").textContent = (t / 1000).toFixed(2) + " s";
    if (!frames) return;
    sides.forEach((side, i) => {
      const list = frames[i].frames;
      const [, ...lights] = list.findLast((row) => row[0] <= t) || list[0];
      const room = $("room" + side);
      lights.forEach(([r, g, b, level], index) => {
        const slot = room.children[index];
        slot.firstElementChild.style.color = "rgb(" + r + "," + g + "," + b + ")";
        slot.firstElementChild.style.opacity = String(Math.sqrt(level / 100));
        slot.lastChild.textContent = level + "%";
      });
    });
  }
  function ready(ok) {
    for (const id of [
      "keepA",
      "keepB",
      "samplePlay",
      "sampleStep",
      "sampleSeek",
      "exportA",
      "exportB",
    ])
      $(id).disabled = !ok;
  }
  async function update() {
    pause();
    frames = null;
    ready(false);
    const revision = ++generation;
    if (!panel.open) return;
    if (loading) {
      pending = true;
      return;
    }
    loading = true;
    $("pinPalette").checked = $("sampleColors").value === "a";
    const count = Number($("sampleCount").value);
    $("sampleDesk").disabled = count === 1;
    const steady = count > 1 && $("sampleDesk").checked;
    message.textContent = "Preparing sample…";
    try {
      const data = await request("/api/music-to-light/audition", "POST", {
        a: selected("A").id,
        b: selected("B").id,
        count,
        steady,
        file,
        kind: $("passage").value,
        palette: $("sampleColors").value,
      });
      if (revision !== generation) return;
      frames = data;
      for (const side of sides) {
        const p = selected(side);
        const recipe = data[sides.indexOf(side)].look;
        const motion = profiles.find(
          (p) => p.design.behaviors.profileMotion === recipe.behaviors.profileMotion,
        );
        $("about" + side).textContent =
          (p.id === "file" || p.id === "current" ? p.summary + " · " + motion.label : p.summary) +
          (count - Number(steady) < motion.lights
            ? " · Best with " + motion.lights + " reactive lights."
            : "");
        $("room" + side).replaceChildren(
          ...Array.from({ length: count }, (_, i) => {
            const slot = document.createElement("span");
            slot.append(
              i === 0 && steady ? "Desk" : String(i + 1),
              document.createElement("i"),
              document.createTextNode(""),
            );
            return slot;
          }),
        );
      }
      message.textContent = "Sample ready · room unchanged";
      draw();
      ready(true);
    } catch (error) {
      if (revision === generation) {
        for (const side of sides) $("room" + side).replaceChildren();
        message.textContent = "Sample unavailable. Change a choice to retry. " + error.message;
      }
    } finally {
      loading = false;
      if (pending) {
        pending = false;
        void update();
      }
    }
  }
  async function save(design) {
    await call("music.styles.v1", "configure", design);
    renderView(await request("/api/music-to-light/operator"), true);
  }
  for (const side of sides) {
    const select = $("side" + side);
    for (const profile of profiles) select.add(new Option(profile.label, profile.id));
    select.add(new Option("Current settings", "current"));
    $("export" + side).onclick = () => {
      const payload = {
        type: "groby-light-look",
        version: 1,
        look: frames[sides.indexOf(side)].look,
      };
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }),
      );
      const link = document.createElement("a");
      link.download = "light-look-" + side + ".json";
      link.href = url;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    };
    select.value = defaults[sides.indexOf(side) % defaults.length].id;
    $("keep" + side).onclick = () =>
      void action(async () => {
        const base = getView().design,
          look = selected(side),
          patch = frames[sides.indexOf(side)].look;
        const next = { ...base, ...patch, behaviors: { ...base.behaviors, ...patch.behaviors } };
        await save(next);
        previous = { base, revision: getView().designRevision };
        $("sampleRevert").hidden = false;
        message.textContent =
          look.label +
          ($("savedPlaybackNotice").hidden
            ? " saved for next start"
            : " saved · switch playback to Current profile to use it");
      });
  }
  $("sampleRevert").onclick = () =>
    void action(async () => {
      if (previous.revision !== getView().designRevision)
        throw Error("Settings changed since the audition. Undo is no longer available.");
      await save(previous.base);
      $("sampleRevert").hidden = true;
      message.textContent = "Previous look restored";
    });
  for (const el of panel.querySelectorAll(
    ".musicLabOptions select,.musicLabPair select,#music-sampleDesk",
  ))
    el.onchange = update;
  $("importLook").onchange = async () => {
    const source = $("importLook").files[0];
    if (!source) return;
    try {
      if (source.size > 32768) throw Error();
      const parsed = JSON.parse(await source.text());
      if (parsed?.type !== "groby-light-look" || parsed.version !== 1 || !parsed.look?.behaviors)
        throw Error();
      file = parsed;
      for (const side of sides) {
        const select = $("side" + side);
        if (!select.querySelector('[value="file"]'))
          select.add(new Option("Imported look", "file"));
      }
      $("sideB").value = "file";
      await update();
    } catch {
      message.textContent = "Choose a valid exported light look under 32 KB.";
    } finally {
      $("importLook").value = "";
    }
  };
  $("pinPalette").onchange = () => {
    $("sampleColors").value = $("pinPalette").checked ? "a" : "profile";
    void update();
  };
  $("newVariation").onclick = () => {
    if (!$("pinMotion").checked) {
      const pool = profiles.filter((p) => p.id !== selected("B").id && p.id !== selected("A").id);
      if (!pool.length) {
        message.textContent = "No other profiles available.";
        return;
      }
      $("sideB").value = pool[Math.floor(Math.random() * pool.length)].id;
    } else if (!$("pinPalette").checked) {
      const options = $("sampleColors").options;
      $("sampleColors").selectedIndex = ($("sampleColors").selectedIndex + 1) % options.length;
    } else {
      message.textContent = "Release one lock to try a different look.";
      return;
    }
    void update();
  };
  panel.ontoggle = update;
  $("sampleSwap").onclick = () => {
    const a = $("sideA"),
      b = $("sideB");
    [a.value, b.value] = [b.value, a.value];
    void update();
  };
  seek.oninput = () => {
    firstPlay = false;
    pause();
    draw();
  };
  $("sampleStep").onclick = () => {
    firstPlay = false;
    pause();
    const next = frames[0].frames.find((row) => row[0] > seek.valueAsNumber);
    seek.value = next ? Math.ceil(next[0] / stepMs) * stepMs : 0;
    draw();
  };
  play.onclick = () => {
    if (raf) return pause();
    const start =
      performance.now() -
      (seek.valueAsNumber >= Number(seek.max) || firstPlay ? 0 : seek.valueAsNumber);
    firstPlay = false;
    play.textContent = "Pause sample";
    function tick(now) {
      if (!panel.open || !panel.getClientRects().length || document.hidden) return pause();
      seek.value = now - start;
      draw();
      if (now - start >= Number(seek.max)) return pause();
      raf = requestAnimationFrame(tick);
    }
    raf = requestAnimationFrame(tick);
  };
  document.addEventListener("music-room-intent", ({ detail }) => {
    if (!profiles.some((p) => p.id === detail?.profile)) return;
    document.querySelector(".musicNavigation [data-music-view-target=play]").click();
    $("sideB").value = detail.profile;
    if ($("sideA").value === detail.profile)
      $("sideA").value = profiles.find((p) => p.id !== detail.profile)?.id || "current";
    $("sampleCount").value = String(detail.simulatedCount);
    if (!$("sampleCount").value) $("sampleCount").value = String(defaultCount);
    $("sampleDesk").checked = detail.holdFirst;
    if (panel.open) void update();
    else panel.open = true;
    panel.querySelector("summary").focus();
  });
  if (panel.open) void update();
};
