/** Operator-only fixture roles. No capture, timers, transport or scene state.
 * Keep per-fixture scene controls together, separate from the signal pipeline.
 */
(() => {
  const jobs = {
    reactive: "React to music",
    dim: "Theatre: dim & hold",
    steady: "Hold a palette color",
    off: "Switch off",
  };
  const intents = {
    steady: { label: "Keep the desk steady", profile: "smooth-reference" },
    travel: { label: "Move across the room", profile: "beat-relay" },
    detail: { label: "Split bass and detail", profile: "bass-detail" },
    custom: { label: "Build my own", profile: "smooth-reference" },
  };
  const rooms = new WeakMap();
  const fieldIn = (row, key) => row.querySelector(`[data-route-field="${key}"]`);
  const enabled = (row) => row.querySelector('input[type="checkbox"]').checked;
  const rowsIn = (list) => [...list.querySelectorAll(".musicFixture")];
  const roomField = (row) => fieldIn(row, "roomGroup");

  function button(label, click) {
    const element = document.createElement("button");
    element.type = "button";
    element.textContent = label;
    element.onclick = click;
    return element;
  }

  function labeled(title, input) {
    const label = document.createElement("label");
    label.append(title, input);
    return label;
  }

  function changeRoom(state, rows, key, valueFor, record = true) {
    if (state.disabled) return;
    const changes = [];
    for (const row of rows) {
      const field = fieldIn(row, key);
      const before = field.value;
      const after = String(valueFor(row));
      if (before !== after) changes.push({ row, field, before, after });
    }
    if (!changes.length) return;
    state.restoreFocus = document.activeElement?.dataset.roomFocus;
    for (const { field, after } of changes) {
      field.value = after;
      field.onchange?.();
    }
    if (record)
      state.undo = {
        key,
        values: new Map(
          changes.map(({ row, before, after }) => [row.dataset.fixtureId, { before, after }]),
        ),
      };
    redrawRoom(state);
    changes[0].field.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function moveLight(state, row, position) {
    const next = Math.max(0, Math.min(1, Math.round(position * 20) / 20));
    changeRoom(state, [row], "position", () => next);
  }

  function setupRoom(list) {
    if (rooms.has(list)) return rooms.get(list);
    const panel = document.createElement("section");
    panel.className = "musicRoomEditor";
    panel.setAttribute("aria-label", "Room layout");
    const heading = document.createElement("h3");
    heading.textContent = "Room layout";
    const guidance = document.createElement("p");
    guidance.className = "musicSmallHint";
    guidance.setAttribute("aria-live", "polite");
    const axis = document.createElement("div");
    axis.className = "musicRoomAxis";
    const strip = document.createElement("div");
    strip.className = "musicRoomStrip";
    const left = document.createElement("span");
    left.textContent = "Left";
    const right = document.createElement("span");
    right.textContent = "Right";
    axis.append(left, right);
    const layout = document.createElement("div");
    layout.className = "musicRoomLayout";
    layout.append(axis, strip);
    const intent = document.createElement("select");
    const intentHelp = document.createElement("p");
    intentHelp.className = "musicSmallHint";
    intentHelp.setAttribute("aria-live", "polite");
    const audition = button("Try room suggestion", () => {
      const count = rowsIn(list).filter(enabled).length;
      const holdFirst = intent.value === "steady";
      const minimum = holdFirst || intent.value === "travel" || intent.value === "detail" ? 2 : 1;
      const counts = Array.from(document.getElementById("music-sampleCount").options, (o) =>
        Number(o.value),
      );
      const simulatedCount = counts.find((n) => n >= Math.max(minimum, count)) || counts.at(-1);
      list.dispatchEvent(
        new CustomEvent("music-room-intent", {
          bubbles: true,
          detail: { profile: intents[intent.value].profile, holdFirst, simulatedCount },
        }),
      );
    });
    intent.onchange = () => updateIntent(state);
    const suggestion = document.createElement("div");
    suggestion.className = "musicRoomBatch";
    suggestion.append(labeled("Room intent", intent), audition, intentHelp);
    const listView = document.createElement("div");
    listView.className = "musicRoomList";
    const identifyStatus = document.createElement("output");
    identifyStatus.className = "musicSmallHint";
    identifyStatus.setAttribute("role", "status");
    const groupStatus = document.createElement("p");
    groupStatus.className = "musicSmallHint";
    const batch = document.createElement("div");
    batch.className = "musicRoomBatch";
    const job = document.createElement("select");
    for (const [value, label] of Object.entries(jobs)) job.add(new Option(label, value));
    const group = document.createElement("input");
    group.placeholder = "Desk, Walls, Strip";
    group.maxLength = 40;
    const names = document.createElement("datalist");
    names.id = list.id + "-groups";
    group.setAttribute("list", names.id);
    const ceiling = document.createElement("input");
    const motion = document.createElement("input");
    for (const [input, minimum] of [
      [ceiling, 10],
      [motion, 0],
    ]) {
      input.type = "number";
      input.min = minimum;
      input.max = 100;
      input.value = 100;
    }
    const state = {
      list,
      panel,
      strip,
      guidance,
      listView,
      names,
      ids: new Set(),
      undo: null,
      disabled: true,
      group,
      ceiling,
      motion,
      job,
      intent,
      intentHelp,
      audition,
      identifyStatus,
      groupStatus,
      identifying: false,
    };
    const checked = () =>
      rowsIn(list).filter((row) => enabled(row) && state.ids.has(row.dataset.fixtureId));
    const applyJob = button("Assign job", () =>
      changeRoom(state, checked(), "raveBehavior", () => job.value),
    );
    const applyGroup = button("Assign group", () => {
      const name = group.value.trim();
      if (
        !name ||
        !ceiling.reportValidity() ||
        !motion.reportValidity() ||
        ceiling.value === "" ||
        motion.value === ""
      )
        return;
      const members = new Set(checked());
      for (const row of rowsIn(list))
        if (
          enabled(row) &&
          JSON.parse(roomField(row).value || "null")?.name.toLowerCase() === name.toLowerCase()
        )
          members.add(row);
      const value = JSON.stringify({
        name,
        ceiling: Number(ceiling.value),
        motion: Number(motion.value),
      });
      changeRoom(state, [...members], "roomGroup", () => value);
    });
    const clearGroup = button("Remove from group", () =>
      changeRoom(state, checked(), "roomGroup", () => ""),
    );
    const undo = button("Undo room edit", () => {
      const { key, values } = state.undo;
      const rows = rowsIn(list).filter(
        (row) =>
          enabled(row) && values.get(row.dataset.fixtureId)?.after === fieldIn(row, key).value,
      );
      state.undo = null;
      changeRoom(state, rows, key, (row) => values.get(row.dataset.fixtureId).before, false);
      syncRoom(state);
    });
    state.batch = { applyJob, applyGroup, clearGroup, undo };
    group.addEventListener("input", () => {
      const existing = state.groups.get(group.value.trim().toLowerCase());
      if (existing) {
        ceiling.value = existing.ceiling;
        motion.value = existing.motion;
      }
      syncRoom(state);
    });
    batch.append(
      labeled("Job", job),
      applyJob,
      labeled("Group name", group),
      names,
      labeled("Brightness ceiling (%)", ceiling),
      labeled("Motion range (%)", motion),
      applyGroup,
      clearGroup,
      undo,
    );
    panel.append(
      heading,
      guidance,
      layout,
      listView,
      identifyStatus,
      batch,
      groupStatus,
      suggestion,
    );
    list.before(panel);
    list.addEventListener("change", () => redrawRoom(state));
    rooms.set(list, state);
    return state;
  }

  function syncRoom(state) {
    const { applyJob, applyGroup, clearGroup, undo } = state.batch;
    const none = !rowsIn(state.list).some(
      (row) => enabled(row) && state.ids.has(row.dataset.fixtureId),
    );
    for (const control of state.listView.querySelectorAll("input,button"))
      control.disabled =
        state.disabled ||
        control.dataset.edge === "true" ||
        (state.identifying && control.hasAttribute("data-room-identify"));
    for (const control of state.strip.querySelectorAll("button")) {
      control.disabled = state.disabled;
      control.draggable = !state.disabled;
    }
    for (const control of [
      state.job,
      state.group,
      state.ceiling,
      state.motion,
      state.intent,
      state.audition,
    ])
      control.disabled = state.disabled;
    applyJob.disabled = clearGroup.disabled = state.disabled || none;
    applyGroup.disabled = state.disabled || none || !state.group.value.trim();
    undo.disabled =
      state.disabled ||
      !state.undo ||
      !rowsIn(state.list).some(
        (row) =>
          enabled(row) &&
          state.undo.values.get(row.dataset.fixtureId)?.after ===
            fieldIn(row, state.undo.key).value,
      );
  }

  function updateIntent(state) {
    const { intent, intentHelp, separated, reactiveCount, activeCount } = state;
    const requirements = {
      steady:
        activeCount < 2 &&
        "Choose at least two room lights to hold one steady while another reacts.",
      travel: !separated && "Beat relay needs at least two reactive lights in different positions.",
      detail:
        reactiveCount < 2 &&
        "Bass & detail needs at least two reactive lights for separate frequency emphasis.",
      custom: false,
    };
    const selected = intent.value;
    const keys = Object.keys(intents).sort(
      (a, b) => Number(!!requirements[a]) - Number(!!requirements[b]),
    );
    if (keys.join() !== state.intentOrder) {
      intent.replaceChildren(...keys.map((key) => new Option(intents[key].label, key)));
      intent.value = selected || keys[0];
      state.intentOrder = keys.join();
    }
    intentHelp.textContent =
      requirements[intent.value] ||
      "Audition this draft with simulated audio. Saved room jobs stay as configured.";
  }

  function highlight(state, id) {
    for (const row of state.list.querySelectorAll(".musicFixture"))
      row.classList.toggle("musicRoomFocused", row.dataset.fixtureId === id);
    for (const marker of state.strip.children)
      marker.classList.toggle("musicRoomFocused", marker.dataset.roomId === id);
    state.list.dispatchEvent(
      new CustomEvent("music-room-focus", {
        bubbles: true,
        detail: {
          id,
          index: rowsIn(state.list)
            .filter((row) => enabled(row) && fieldIn(row, "raveBehavior").value === "reactive")
            .findIndex((row) => row.dataset.fixtureId === id),
        },
      }),
    );
  }

  function redrawRoom(state) {
    const rows = rowsIn(state.list).filter(enabled);
    const active = rows.filter((row) => fieldIn(row, "raveBehavior").value === "reactive");
    const focused = document.activeElement?.dataset.roomFocus;
    state.panel.hidden = !rows.length;
    const separated = new Set(active.map((row) => Number(fieldIn(row, "position").value))).size > 1;
    Object.assign(state, { separated, reactiveCount: active.length, activeCount: rows.length });
    updateIntent(state);
    state.guidance.textContent =
      active.length === 0
        ? "No lights participate in motion. Choose React to music for at least one light."
        : active.length === 1
          ? "1 light participates in motion. Spatial patterns fall back to a single-light response."
          : !separated
            ? `${active.length} lights participate in motion. Give at least two different positions to use spatial profiles.`
            : `${active.length} lights participate in motion. Try a spatial profile or give them different color frequency jobs.`;
    const groups = new Map();
    for (const row of rows) {
      const group = JSON.parse(roomField(row).value || "null");
      if (!group) continue;
      const key = group.name.toLowerCase();
      const previous = groups.get(key);
      groups.set(key, {
        name: previous?.name || group.name,
        ceiling: Math.min(group.ceiling, previous?.ceiling ?? 100),
        motion: Math.min(group.motion ?? 100, previous?.motion ?? 100),
        conflict:
          previous &&
          (previous.conflict ||
            previous.ceiling !== group.ceiling ||
            previous.motion !== (group.motion ?? 100)),
      });
    }
    state.groups = groups;
    state.groupStatus.textContent = [...groups.values()].some((group) => group.conflict)
      ? "Where group settings differ, the lowest ceiling and motion range apply."
      : "";
    state.groupStatus.hidden = !state.groupStatus.textContent;
    state.names.replaceChildren(...[...groups.values()].map(({ name }) => new Option(name, name)));
    state.strip.replaceChildren();
    state.listView.replaceChildren();
    for (const row of rows) {
      const id = row.dataset.fixtureId;
      const name = row.dataset.fixtureName;
      const position = Number(fieldIn(row, "position").value);
      const job = fieldIn(row, "raveBehavior").value;
      const group = groups.get(JSON.parse(roomField(row).value || "null")?.name.toLowerCase());
      const limit = group && Math.min(group.ceiling, state.operatorCeiling);
      const marker = button(name, () => highlight(state, id));
      marker.dataset.roomId = id;
      marker.dataset.roomFocus = `marker:${id}`;
      marker.dataset.job = job;
      marker.style.setProperty("--room-position", `${position * 100}%`);
      marker.setAttribute(
        "aria-label",
        `${name}, ${Math.round(position * 100)}% from left. Use arrow keys to move.`,
      );
      marker.onfocus = () => highlight(state, id);
      marker.onkeydown = (event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        moveLight(state, row, position + (event.key === "ArrowLeft" ? -0.05 : 0.05));
      };
      marker.ondragstart = (event) => {
        state.dragging = id;
        event.dataTransfer.setData("text/plain", id);
        event.dataTransfer.effectAllowed = "move";
      };
      marker.ondragend = () => (state.dragging = null);
      const item = document.createElement("div");
      item.className = "musicRoomRow";
      const check = document.createElement("input");
      check.type = "checkbox";
      check.checked = state.ids.has(id);
      check.onchange = () => {
        if (check.checked) state.ids.add(id);
        else state.ids.delete(id);
        syncRoom(state);
      };
      const details = document.createElement("span");
      const frequency = fieldIn(row, "role").selectedOptions[0]?.textContent;
      details.textContent = [
        jobs[job],
        frequency,
        group &&
          `${group.name} · ${limit}% ceiling${limit < group.ceiling ? " (room limit)" : ""} · ${group.motion}% brightness motion`,
      ]
        .filter(Boolean)
        .join(" · ");
      item.onfocusin = () => highlight(state, id);
      const moves = [-1, 1].map((direction) => {
        const label = direction < 0 ? "Move left" : "Move right";
        const move = button(label, () => moveLight(state, row, position + direction * 0.05));
        move.setAttribute("aria-label", `${label} · ${name}`);
        move.dataset.roomFocus = `${direction}:${id}`;
        move.dataset.edge = String(direction < 0 ? position === 0 : position === 1);
        return move;
      });
      item.append(labeled(name, check), details, ...moves);
      if (state.identifyLight) {
        const identify = button("Identify", async () => {
          if (state.disabled || state.identifying) return;
          state.identifying = true;
          syncRoom(state);
          state.identifyStatus.textContent = `Identifying ${name} with a brief, low-brightness light.`;
          try {
            await state.identifyLight(id);
            state.identifyStatus.textContent = `Finished identifying ${name}.`;
          } catch (error) {
            state.identifyStatus.textContent =
              error.code === "fixture_identify_busy"
                ? `${name} is controlled by another program.`
                : error.code === "fixture_identify_restore_failed"
                  ? `Could not restore ${name} after identification.`
                  : `Could not identify ${name}.`;
          } finally {
            state.identifying = false;
            syncRoom(state);
          }
        });
        identify.dataset.roomIdentify = "";
        identify.setAttribute("aria-label", `Identify · ${name}`);
        item.append(identify);
      }
      state.strip.append(marker);
      state.listView.append(item);
    }
    state.strip.ondragover = (event) => {
      if (state.dragging && !state.disabled) event.preventDefault();
    };
    state.strip.ondrop = (event) => {
      const row = rows.find((element) => element.dataset.fixtureId === state.dragging);
      if (!row || state.disabled) return;
      event.preventDefault();
      const rect = state.strip.getBoundingClientRect();
      moveLight(state, row, (event.clientX - rect.left) / rect.width);
      state.dragging = null;
    };
    syncRoom(state);
    if (focused) state.panel.querySelector(`[data-room-focus="${CSS.escape(focused)}"]`)?.focus();
  }

  function roomControls($, disabled) {
    const state = rooms.get($("fixtureChoices"));
    if (!state || state.disabled === disabled) return;
    state.disabled = disabled;
    syncRoom(state);
    if (!disabled && state.restoreFocus) {
      const focus = state.panel.querySelector(
        `[data-room-focus="${CSS.escape(state.restoreFocus)}"]`,
      );
      (focus?.disabled
        ? state.strip.querySelector(
            `[data-room-id="${CSS.escape(state.restoreFocus.slice(state.restoreFocus.indexOf(":") + 1))}"]`,
          )
        : focus
      )?.focus();
      state.restoreFocus = null;
    }
  }

  function render({ view, $, labels, previewStrip, identifyLight }) {
    const selected = new Map(view.bindings.fixtures.map((f) => [f.id, f]));
    const room = setupRoom($("fixtureChoices"));
    room.identifyLight = identifyLight;
    room.operatorCeiling = view.design?.maximumBrightness ?? 100;
    $("fixtureChoices").replaceChildren(
      ...view.fixtures.map((fixture, index) => {
        const binding = selected.get(fixture.id) || {},
          row = document.createElement("div");
        row.className = "musicFixture";
        row.dataset.fixtureId = fixture.id;
        row.dataset.fixtureName = fixture.name;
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
          jobs,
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
        const roomGroup = document.createElement("input");
        roomGroup.type = "hidden";
        roomGroup.dataset.routeField = "roomGroup";
        roomGroup.value = binding.roomGroup ? JSON.stringify(binding.roomGroup) : "";
        row.append(roomGroup);
        row.addEventListener("focusin", () => highlight(room, fixture.id));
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
    redrawRoom(room);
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
                : input.dataset.routeField === "roomGroup"
                  ? JSON.parse(input.value)
                  : input.value,
            ]),
        ),
      }));
  }
  const draw = globalThis.RaveLinkMusicStripRenderer.draw;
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
      identifyLight: (fixtureId) =>
        request("/hardware/identify", "POST", { fixtureId, mode: "room" }),
      stopPreview: stopStripPreview,
      save,
      state: (id) => ({
        preview: stripPreview?.id === id ? stripPreview : null,
      }),
    };
  }
  globalThis.RaveLinkMusicFixtures = Object.freeze({
    render,
    read,
    controls,
    roomControls,
    createStripActions,
  });
})();
