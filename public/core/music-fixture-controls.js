/** Operator-only fixture roles. No capture, timers, transport or scene state.
 * Keep per-fixture scene controls together, separate from the signal pipeline.
 */
(() => {
  function render({ view, $, labels, previewStrip }) {
    const selected = new Map(view.bindings.fixtures.map((f) => [f.id, f]));
    $("fixtureChoices").replaceChildren(
      ...view.fixtures.map((fixture, index) => {
        const binding = selected.get(fixture.id) || {},
          row = document.createElement("div");
        row.className = "musicFixture";
        row.dataset.fixtureId = fixture.id;
        row.dataset.outOfSync = binding.outOfSync || 0;
        const name = document.createElement("label");
        name.className = "musicCheck";
        const enabled = document.createElement("input");
        enabled.type = "checkbox";
        enabled.checked = selected.has(fixture.id);
        name.append(enabled, document.createTextNode(fixture.name + " · " + fixture.brand));
        row.append(name);
        const fields = {};
        function field(key, title, options, value, min, max, step) {
          const label = document.createElement("label");
          label.textContent = title;
          const input = document.createElement(options ? "select" : "input");
          input.dataset.routeField = key;
          input.setAttribute("aria-label", fixture.name + " " + title);
          if (options)
            for (const [v, text] of Object.entries(options)) input.add(new Option(text, v));
          else {
            input.type = "number";
            input.min = min;
            input.max = max;
            input.step = step ?? 1;
          }
          input.value = String(value);
          label.append(input);
          row.append(label);
          fields[key] = input;
          return input;
        }
        const focus = field("role", "Color frequency focus", labels, binding.role || "all");
        focus.title =
          "Used by frequency colors and warm/cool mapping. Brightness follows the shared audio level.";
        const position = field(
          "position",
          "Position · left to right",
          null,
          binding.position ?? index / Math.max(1, view.fixtures.length - 1),
          0,
          1,
          0.05,
        );
        position.type = "range";
        position.title =
          "Place lights from left to right for audio-driven color flow. Brightness stays independent.";
        const behavior = field(
          "raveBehavior",
          "During music / Rave",
          {
            reactive: "React to music",
            dim: "Theatre: dim & hold",
            steady: "Hold a palette color",
            off: "Switch off",
          },
          binding.raveBehavior || "reactive",
        );
        field(
          "sceneBrightness",
          "Scene level (%)",
          null,
          binding.sceneBrightness ?? 10,
          fixture.brand === "wiz" ? 10 : 1,
          100,
        );
        field("sceneFadeMs", "Dim fade (ms)", null, binding.sceneFadeMs ?? 1500, 0, 10000);
        field(
          "colorSlot",
          "Steady palette color",
          Object.fromEntries(Array.from({ length: 8 }, (_, i) => [i, "Color " + (i + 1)])),
          binding.colorSlot || 0,
        );
        function update() {
          fields.sceneBrightness.parentElement.firstChild.textContent =
            behavior.value === "dim" ? "Dim to at most (%)" : "Scene level (%)";
          fields.sceneBrightness.parentElement.hidden = !["dim", "steady"].includes(behavior.value);
          fields.sceneFadeMs.parentElement.hidden = behavior.value !== "dim";
          fields.colorSlot.parentElement.hidden = behavior.value !== "steady";
        }
        behavior.onchange = update;
        update();
        if (fixture.brand === "wiz") {
          const response = field(
            "wizResponse",
            "WiZ beat response",
            {
              balanced: "Balanced",
              punch: "Punch",
              impact: "Impact",
            },
            binding.wizResponse || "punch",
          );
          response.title =
            "Balanced follows the effect's smoothing. Punch holds each beat and its darker recovery. Impact adds deeper contrast and staggers beat colors across WiZ fixtures.";
        }
        if (fixture.strip) {
          const strip = document.createElement("fieldset");
          strip.className = "musicStripEffects";
          const legend = document.createElement("legend");
          legend.textContent = "WiZ music effects";
          strip.append(legend);
          const switches = document.createElement("div");
          switches.className = "musicStripSwitches";
          for (const [key, title] of [
            ["ripple", "Beat Ripple"],
            ["comets", "Beat Comets"],
            ["spectrum", "Spectrum"],
          ]) {
            const label = document.createElement("label");
            label.className = "musicCheck";
            const input = document.createElement("input");
            input.type = "checkbox";
            input.dataset.stripField = key;
            input.checked = binding.stripEffects?.[key] === true;
            label.append(input, document.createTextNode(title));
            switches.append(label);
          }
          const help = document.createElement("p");
          help.className = "musicSmallHint";
          help.textContent =
            "Ripple and Comets follow detected beats. Spectrum maps bass, mids, and treble along the strip.";
          const tuning = document.createElement("div");
          tuning.className = "musicStripSwitches";
          for (const [key, title, min, max] of [
            ["speed", "Motion speed (%)", 25, 200],
            ["depth", "Effect depth (%)", 0, 100],
          ]) {
            const label = document.createElement("label");
            const input = document.createElement("input");
            input.type = "number";
            input.min = min;
            input.max = max;
            input.value = binding.stripEffects?.[key] ?? 100;
            input.dataset.stripField = key;
            label.append(title, input);
            tuning.append(label);
          }
          const direction = document.createElement("label");
          direction.className = "musicCheck";
          const reverse = document.createElement("input");
          reverse.type = "checkbox";
          reverse.dataset.stripField = "reverse";
          reverse.checked = binding.stripEffects?.reverse === true;
          direction.append(reverse, "Reverse motion");
          tuning.append(direction);
          const surface = document.createElement("div");
          surface.className = "musicStripSurface";
          surface.dataset.stripSurface = "";
          surface.setAttribute("role", "img");
          surface.setAttribute("aria-label", "Strip color preview");
          surface.hidden = true;
          const playback = document.createElement("div");
          playback.className = "musicStripSwitches";
          const preview = document.createElement("button");
          preview.type = "button";
          preview.dataset.stripPreview = "";
          preview.onclick = () => previewStrip(fixture.id);
          const status = document.createElement("span");
          status.dataset.stripStatus = "";
          status.setAttribute("role", "status");
          playback.append(preview, status);
          for (const key of ["segments", "sceneId"]) {
            if (binding.stripEffects?.[key] !== undefined)
              row.dataset[key] = String(binding.stripEffects[key]);
          }
          const calibrate = document.createElement("button");
          calibrate.type = "button";
          calibrate.textContent = "Calibrate segments in Animation Studio";
          calibrate.onclick = () =>
            window.dispatchEvent(
              new CustomEvent("ravelink:edit-strip-placement", {
                detail: { fixtureId: fixture.id },
              }),
            );
          strip.append(switches, help, tuning, playback, surface, calibrate);
          row.append(strip);
        }
        return row;
      }),
    );
    if (!view.fixtures.length)
      $("fixtureChoices").textContent = "No enabled music lights. Add them in Fixtures first.";
  }
  function wizOptions(row) {
    const response = row.querySelector('[data-route-field="wizResponse"]');
    const fields = [...row.querySelectorAll("[data-strip-field]")];
    return {
      id: row.dataset.fixtureId,
      ...(response && { wizResponse: response.value }),
      ...(fields.length && {
        stripEffects: {
          ...Object.fromEntries(
            ["segments", "sceneId"]
              .filter((key) => row.dataset[key] !== undefined)
              .map((key) => [key, Number(row.dataset[key])]),
          ),
          ...Object.fromEntries(
            fields
              .filter((input) => input.type === "checkbox" || input.value !== "")
              .map((input) => [
                input.dataset.stripField,
                input.type === "checkbox" ? input.checked : Number(input.value),
              ]),
          ),
        },
      }),
    };
  }
  function read($) {
    return [...$("fixtureChoices").querySelectorAll(".musicFixture")]
      .filter((row) => row.querySelector('input[type="checkbox"]').checked)
      .map((row) => ({
        ...wizOptions(row),
        outOfSync: Number(row.dataset.outOfSync),
        ...Object.fromEntries(
          [...row.querySelectorAll("[data-route-field]")]
            .filter((input) => input.value !== "")
            .map((input) => [
              input.dataset.routeField,
              ["position", "sceneBrightness", "sceneFadeMs", "colorSlot"].includes(
                input.dataset.routeField,
              )
                ? Number(input.value)
                : input.value,
            ]),
        ),
      }));
  }
  function draw(row, zones) {
    const surface = row?.querySelector("[data-strip-surface]");
    if (!surface) return;
    surface.hidden = !zones?.length;
    if (!zones?.length) return;
    const total = zones.reduce((sum, zone) => sum + zone[4], 0);
    let start = 0;
    const bands = zones.map(([red, green, blue, dimming, width]) => {
      const gain = Math.sqrt(dimming / 100);
      const color = `rgb(${[red, green, blue].map((value) => Math.round(value * gain)).join(" ")})`;
      const from = (start * 100) / total;
      start += width;
      return `${color} ${from}% ${(start * 100) / total}%`;
    });
    surface.style.background =
      bands.length === 1
        ? bands[0].split(")")[0] + ")"
        : `linear-gradient(90deg, ${bands.join(",")})`;
  }
  function controls(row, view, disabled, { preview }) {
    const strip = row.querySelector(".musicStripEffects");
    if (!strip) return;
    for (const input of strip.querySelectorAll("input")) input.disabled = disabled;
    const ambient = view.stripAmbient;
    const active = ambient?.fixtureId === row.dataset.fixtureId;
    const anyEnabled = ["ripple", "comets", "spectrum"].some(
      (key) => strip.querySelector(`[data-strip-field="${key}"]`).checked,
    );
    const previewButton = strip.querySelector("[data-strip-preview]");
    previewButton.textContent = preview ? "Stop preview" : "Preview on screen";
    previewButton.disabled = disabled || (!anyEnabled && !preview);
    const liveZones = view.stripFrames?.find(({ id }) => id === row.dataset.fixtureId)?.zones;
    draw(row, preview?.zones || (active ? ambient.zones : liveZones));
    const status = strip.querySelector("[data-strip-status]");
    const nextStatus = preview
      ? "Preview with simulated audio"
      : active
        ? ambient.segments > 1
          ? `${ambient.segments} addressable segments${calibrating ? " · End marker on" : ""}`
          : ambient.segments === 1
            ? "Whole-strip color"
            : "Connecting to WiZ strip…"
        : ambient?.error
          ? "Strip playback stopped. Check the fixture connection."
          : liveZones
            ? "Music output"
            : "";
    if (status.textContent !== nextStatus) status.textContent = nextStatus;
  }
  function createStripActions({ $, request, action, getView, renderView, controls, isVisible }) {
    let stripPreview = null;
    let stripPreviewTimer;
    function stopStripPreview() {
      clearTimeout(stripPreviewTimer);
      stripPreview = null;
    }
    async function loadStripPreview(id) {
      const sample = await request("/api/music-to-light/strip-preview", "POST", { fixtureId: id });
      stopStripPreview();
      if (!isVisible()) return;
      const started = performance.now();
      stripPreview = { id, zones: sample.frames[0] };
      function tick() {
        const index = Math.floor((performance.now() - started) / sample.sampleMs);
        const row = $("fixtureChoices").querySelector(`[data-fixture-id="${CSS.escape(id)}"]`);
        if (!sample.frames[index] || !row || !isVisible()) {
          stopStripPreview();
          controls();
          return;
        }
        stripPreview.zones = sample.frames[index];
        draw(row, stripPreview.zones);
        stripPreviewTimer = setTimeout(tick, sample.sampleMs);
      }
      stripPreviewTimer = setTimeout(tick, sample.sampleMs);
    }
    function previewStrip(id) {
      void action(async () => {
        if (stripPreview?.id === id) stopStripPreview();
        else await loadStripPreview(id);
      }, true);
    }
    function save(row) {
      void action(async () => {
        const options = wizOptions(row);
        renderView(await request("/api/music-to-light/wiz-options", "PUT", { value: options }));
        if (stripPreview?.id !== options.id) return;
        stopStripPreview();
        try {
          await loadStripPreview(options.id);
        } catch (error) {
          if (error.code !== "music_strip_effect_required") throw error;
        }
      }, true);
    }
    return {
      previewStrip,
      stopPreview: stopStripPreview,
      save,
      state: (id) => ({
        preview: stripPreview?.id === id ? stripPreview : null,
      }),
    };
  }
  globalThis.RaveLinkMusicFixtures = Object.freeze({ render, read, controls, createStripActions });
})();
