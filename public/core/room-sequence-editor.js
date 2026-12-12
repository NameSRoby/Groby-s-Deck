import { savedLightColors } from "./light-saved-colors.js";

const $ = (id) => document.getElementById(id);
const make = (name, value) => Object.assign(document.createElement(name), value);
const option = (title, value) => new Option(title, value);

export function sequenceEditor({
  model,
  geometry,
  animation,
  fixtures,
  changed,
  seek,
  activate,
  selectStep,
}) {
  const sequence = model.sequence;
  const panel = $("roomSequencePanel");
  let index = 0,
    segment = 0,
    dragged = null,
    overrideColor = false;
  let multi = false,
    picked = new Set(),
    lastFixture = null;
  let paintAll = true;
  function groupNumbers(number) {
    if (!number) return [0];
    const id = geometry.fixtureId();
    const size = geometry.groupSize(id);
    const start = Math.floor((number - 1) / size) * size + 1;
    return Array.from(
      { length: Math.min(size, geometry.counts(id) - start + 1) },
      (_, index) => start + index,
    );
  }
  const selectedNumbers = () => (multi && picked.size ? [...picked] : groupNumbers(segment));
  const active = () => model.activeSteps(animation());
  const step = () => active()[index];
  const fixture = () => fixtures().find(({ id }) => id === geometry.fixtureId());
  const onTarget = (id, number) =>
    step()?.lights.find(({ fixtureId, segment }) => fixtureId === id && segment === number);
  const assignmentCount = () =>
    animation().steps.reduce((sum, step) => sum + step.lights.length, 0);
  const seekStep = () => {
    const current = step();
    const start = sequence.duration(animation().steps.slice(0, index));
    const fade = current.transition === "fade" ? current.fadeSeconds || current.duration : 0;
    seek(start + Math.min(current.duration - 0.001, fade));
  };
  const colorInput = $("roomSequenceColor");
  const levelInput = $("roomSequenceBrightness");
  const paintTarget = $("roomPaintFixture");
  const gradientPanel = $("roomStepGradient");
  const gradientDirection = $("roomGradientDirection");
  const gradientStatus = $("roomGradientStatus");
  const selects = [
    ["roomStepMotion", "motion", sequence.motions],
    ["roomStepDirection", "direction", model.directions],
  ];
  for (const [field, key, values] of selects) {
    $(field).replaceChildren(...Object.entries(values).map(([id, title]) => option(title, id)));
    $(field).onchange = ({ target }) => {
      step()[key] = target.value;
      changed();
      refreshSteps();
      showMotion();
    };
  }
  const fields = [
    ["roomStepName", "name"],
    ["roomStepDuration", "duration"],
    ["roomStepSpeed", "speed"],
    ["roomStepStagger", "stagger"],
    ["roomStepAccent", "accent"],
    ["roomStepWidth", "width"],
    ["roomStepFade", "fadeSeconds"],
  ];
  for (const [field, key] of fields)
    $(field).oninput = ({ target }) => {
      if (!target.validity.valid) return;
      const numeric = target.type === "number" || target.type === "range";
      const value = numeric ? target.valueAsNumber : target.value;
      if (numeric && !Number.isFinite(value)) return;
      if (
        key === "duration" &&
        sequence.duration(animation().steps) - step().duration + value > 300
      )
        return;
      step()[key] = value;
      if (key === "fadeSeconds") step().transition = value > 0 ? "fade" : "cut";
      if (key === "speed") $("roomStepSpeedValue").value = value + "%";
      if (key === "duration" && step().fadeSeconds > value) {
        step().fadeSeconds = value;
        $("roomStepFade").value = value;
      }
      changed();
      refreshSteps();
      if (key === "duration" || key === "stagger") refreshAssignments();
    };
  $("roomStepDuration").onchange = ({ target }) => {
    target.value = step().duration;
  };

  function showMotion() {
    const motion = step().motion;
    $("roomStepSpeed").closest("label").hidden = motion === "hold";
    $("roomStepDirection").closest("label").hidden = !["wave", "burst", "chase"].includes(motion);
    $("roomStepWidth").closest("label").hidden = ![
      "wave",
      "burst",
      "chase",
      "stars",
      "confetti",
    ].includes(motion);
    $("roomStepAccent").closest("label").hidden = ["hold", "pulse"].includes(motion);
  }
  function refreshSteps() {
    const steps = active();
    const list = $("roomStepList");
    if (!steps.length) {
      list.replaceChildren(
        make("span", {
          className: "roomEmptySteps",
          textContent: "Add a color step to give the effects a base.",
        }),
      );
      $("roomStepTotal").value = "";
      $("roomStepAdd").disabled = false;
      $("roomStepActions").hidden = true;
      return;
    }
    index = Math.min(index, steps.length - 1);
    $("roomStepActions").hidden = false;
    const length = animation().length;
    const scrollLeft = list.scrollLeft;
    const focusIndex = document.activeElement?.dataset?.step;
    list.replaceChildren(
      ...steps.map((value, i) => {
        const button = make("button", {
          type: "button",
          className: "roomStepCard",
          draggable: true,
        });
        button.dataset.step = i;
        button.setAttribute("aria-pressed", String(!panel.hidden && i === index));
        button.style.setProperty("--step-width", (100 * value.duration) / length + "%");
        button.style.setProperty(
          "--step-fade",
          value.transition === "fade"
            ? (100 * (value.fadeSeconds || value.duration)) / value.duration + "%"
            : "0%",
        );
        const colors = [...new Set(value.lights.map(({ color }) => color))].slice(0, 7);
        if (colors.length) button.style.setProperty("--step-color", colors[0]);
        const order = make("i", { className: "roomStepNumber", textContent: String(i + 1) });
        const text = make("div", { className: "roomStepText" });
        button.append(order, text);
        text.append(
          make("strong", {
            textContent:
              value.name ||
              (value.lights.length
                ? sequence.motions[value.motion]
                : i
                  ? "Keep previous colors"
                  : "Choose a color"),
          }),
          make("span", {
            textContent:
              value.transition === "fade"
                ? `${value.duration} s · ${value.fadeSeconds || value.duration} s fade`
                : `${value.duration} s`,
          }),
        );
        if (colors.length) {
          const swatches = make("span", { className: "roomStepSwatches" });
          swatches.setAttribute("aria-hidden", "true");
          for (const color of colors) {
            const swatch = make("i", {});
            swatch.style.backgroundColor = color;
            swatches.append(swatch);
          }
          text.append(swatches);
        }
        button.onclick = () => {
          index = i;
          overrideColor = false;
          selectStep();
          refresh();
          seekStep();
          list.querySelector(`[data-step="${i}"]`)?.focus();
        };
        button.ondragstart = (event) => {
          dragged = i;
          event.dataTransfer.setData("text/plain", String(i));
          event.dataTransfer.effectAllowed = "move";
        };
        button.ondragover = (event) => {
          if (dragged !== null) event.preventDefault();
        };
        button.ondragend = () => {
          dragged = null;
        };
        button.ondrop = (event) => {
          if (dragged === null) return;
          event.preventDefault();
          move(dragged, i);
          dragged = null;
        };
        return button;
      }),
    );
    if (focusIndex !== undefined) list.querySelector(`[data-step="${focusIndex}"]`)?.focus();
    else list.scrollLeft = scrollLeft;
    $("roomStepAdd").disabled =
      steps.length >= sequence.limits.steps || sequence.duration(steps) > 299.9;
    $("roomStepCopy").disabled =
      $("roomStepAdd").disabled ||
      sequence.duration(steps) + step().duration > 300 ||
      assignmentCount() + step().lights.length > sequence.limits.assignments;
    $("roomStepBack").disabled = index === 0;
    $("roomStepForward").disabled = index === steps.length - 1;
    $("roomStepDelete").disabled = steps.length === 1 && !model.activeLayers(animation()).length;
    $("roomStepTotal").value = `${sequence.duration(steps)} s`;
    $("roomStepHeading").textContent = `Step ${index + 1}${step().name ? " · " + step().name : ""}`;
    $("roomStepFade").max = step().duration;
    $("roomStepDuration").max =
      Math.round((300 + step().duration - sequence.duration(steps)) * 1000) / 1000;
  }
  function move(from, to) {
    const steps = animation().steps;
    if (from === to || to < 0 || to >= steps.length) return;
    const [main] = steps.splice(from, 1);
    steps.splice(to, 0, main);
    index = to;
    changed();
    refresh();
    seekStep();
  }
  $("roomStepBack").onclick = () => move(index, index - 1);
  $("roomStepForward").onclick = () => move(index, index + 1);
  function add(value) {
    const list = animation().steps;
    index = Math.min(index + 1, list.length);
    list.splice(index, 0, value);
    selectStep();
    changed();
    refresh();
    seekStep();
    $("roomStepList").querySelector(`[data-step="${index}"]`)?.focus({ preventScroll: true });
  }
  $("roomStepAdd").onclick = () => {
    activate();
    const previous = step() || sequence.defaults();
    const value =
      assignmentCount() + previous.lights.length <= sequence.limits.assignments
        ? { ...structuredClone(previous), name: "" }
        : sequence.defaults();
    value.duration = Math.min(
      value.duration,
      Math.round((300 - sequence.duration(animation().steps)) * 1000) / 1000,
    );
    if (value.lights.length && value.transition === "cut") {
      value.transition = "fade";
      value.fadeSeconds = 0.5;
    }
    value.fadeSeconds = Math.min(value.fadeSeconds || 0, value.duration);
    add(value);
  };
  $("roomStepCopy").onclick = () => add(structuredClone(step()));
  $("roomStepDelete").onclick = () => {
    animation().steps.splice(index, 1);
    index = Math.max(0, Math.min(index, animation().steps.length - 1));
    changed();
    selectStep();
    if (step()) seekStep();
  };

  function refreshTarget(fromSelection = false) {
    if (panel.hidden || !step()) return;
    if (fromSelection) paintAll = false;
    const current = fixture();
    const root = $("roomSequenceSegments");
    const segmentGradient = !paintAll && !!current && geometry.counts(current.id) > 1;
    gradientPanel.hidden = paintAll
      ? fixtures().length < 2 && !fixtures().some(({ id }) => geometry.counts(id) > 1)
      : !segmentGradient;
    for (const option of gradientDirection.options)
      option.hidden = option.value.endsWith("segment") !== segmentGradient;
    if (gradientDirection.selectedOptions[0]?.hidden)
      gradientDirection.value = segmentGradient ? "segment" : "x";
    if (fromSelection) gradientStatus.textContent = "";
    const available = fixtures();
    const nextOptions = [
      ["All lights", ""],
      ...available.map(({ id, name, brand }) => [`${name || id} · ${brand.toUpperCase()}`, id]),
    ];
    if (JSON.stringify(nextOptions) !== paintTarget.dataset.options) {
      paintTarget.replaceChildren(...nextOptions.map(([label, id]) => option(label, id)));
      paintTarget.dataset.options = JSON.stringify(nextOptions);
    }
    paintTarget.value = paintAll ? "" : (current?.id ?? "");
    $("roomSequenceTargetFields").hidden = paintAll ? !fixtures().length : !current;
    root.replaceChildren();
    if (paintAll) {
      $("roomSegmentSelectionTools").hidden = true;
      const { color = "#1769ff", brightness = 75 } = step().lights[0] || {};
      if (!overrideColor) {
        colorInput.value = color;
        levelInput.value = brightness;
      }
      syncSavedColors();
      $("roomSequenceUseColor").disabled = !levelInput.validity.valid;
      $("roomSequenceUseColor").textContent = "Apply to all lights";
      $("roomSequenceRemoveColor").disabled = !step().lights.length;
      $("roomSequenceSelection").textContent = "";
      return;
    }
    if (!current) return;
    const count = geometry.counts(current.id);
    $("roomSegmentSelectionTools").hidden = !count;
    if (lastFixture !== current.id) {
      lastFixture = current.id;
      picked.clear();
      overrideColor = false;
    }
    segment = Math.min(geometry.segment(), count);
    picked = new Set([...picked].filter((number) => number <= count));
    const selection = selectedNumbers();
    const unit = geometry.unit(current.id) === "pixel" ? "LED" : "Segment";
    $("roomSelectEverySegment").textContent = `Select all ${unit === "LED" ? "LEDs" : "segments"}`;
    const size = geometry.groupSize(current.id);
    for (const number of [0, ...model.stripZones(count, size).map(({ zone }) => zone + 1)]) {
      const last = Math.min(count, number + size - 1);
      const range = last > number ? `${number}–${last}` : String(number);
      const label = number ? `${unit}${last > number ? "s" : ""} ${range}` : "Whole fixture";
      const value = onTarget(current.id, number);
      const button = make("button", {
        type: "button",
        textContent: number ? range : label,
        title: label,
      });
      button.dataset.segment = number;
      button.setAttribute("aria-label", label);
      button.setAttribute("aria-pressed", String(selection.includes(number)));
      if (value) {
        button.style.setProperty("--segment-color", value.color);
        button.classList.add("assigned");
      }
      button.onclick = () => {
        overrideColor = false;
        if (multi && number) {
          const group = groupNumbers(number);
          const remove = group.every((member) => picked.has(member));
          for (const member of group) {
            if (remove) picked.delete(member);
            else picked.add(member);
          }
        } else picked.clear();
        geometry.select(current.id, number);
        root.querySelector(`[data-segment="${number}"]`)?.focus();
      };
      root.append(button);
    }
    const target = onTarget(current.id, selection[0]);
    const inherited = onTarget(current.id, 0);
    if (!overrideColor) {
      colorInput.value = target?.color || inherited?.color || "#1769ff";
      levelInput.value = target?.brightness ?? inherited?.brightness ?? 75;
    }
    syncSavedColors();
    $("roomSequenceUseColor").disabled =
      !levelInput.validity.valid ||
      assignmentCount() + selection.filter((n) => !onTarget(current.id, n)).length >
        sequence.limits.assignments;
    $("roomSequenceRemoveColor").disabled = !selection.some((n) => onTarget(current.id, n));
    $("roomSequenceSelection").textContent =
      selection.length > 1
        ? `${selection.length} ${unit === "LED" ? "LEDs" : "segments"} selected`
        : segment
          ? `${unit} ${segment}`
          : "Whole fixture";
    $("roomSequenceUseColor").textContent =
      selection.length > 1 ? "Set selected colors" : target ? "Update color" : "Set color";
  }
  colorInput.oninput = () => {
    overrideColor = true;
  };
  levelInput.oninput = () => {
    overrideColor = true;
    $("roomSequenceUseColor").disabled = !levelInput.validity.valid;
  };
  paintTarget.onchange = () => {
    if (paintTarget.value) {
      geometry.select(paintTarget.value);
      return;
    }
    paintAll = true;
    overrideColor = false;
    refreshTarget();
  };
  const syncSavedColors = savedLightColors("roomSavedColors", colorInput);
  function applyColor() {
    if (!levelInput.reportValidity()) return;
    const current = fixture();
    const targets = paintAll ? fixtures().map(({ id }) => id) : current ? [current.id] : [];
    if (!targets.length) return;
    const numbers = paintAll ? [0] : selectedNumbers();
    const newAssignments = targets.flatMap((id) =>
      numbers.map((number) =>
        sequence.assignment(id, number, colorInput.value, levelInput.valueAsNumber),
      ),
    );
    if (!applyAssignments(newAssignments))
      $("roomSequenceSelection").textContent = "This animation reached its assignment limit.";
  }
  function applyAssignments(newAssignments) {
    const targets = new Set(newAssignments.map(({ fixtureId }) => fixtureId));
    const lights = paintAll
      ? step().lights.filter(({ fixtureId }) => !targets.has(fixtureId))
      : step().lights;
    const byTarget = new Map(lights.map((light) => [`${light.fixtureId}:${light.segment}`, light]));
    for (const light of newAssignments) byTarget.set(`${light.fixtureId}:${light.segment}`, light);
    if (assignmentCount() - step().lights.length + byTarget.size > sequence.limits.assignments)
      return false;
    step().lights = [...byTarget.values()];
    animation().targets = [...new Set([...animation().targets, ...targets])];
    overrideColor = false;
    changed();
    refresh();
    seekStep();
    return true;
  }
  function gradientStops() {
    const reverse = gradientDirection.value.startsWith("-");
    const direction = gradientDirection.value.replace("-", "");
    const sign = reverse ? -1 : 1;
    if (!paintAll) {
      const fixtureId = geometry.fixtureId();
      const count = geometry.counts(fixtureId);
      const selection = selectedNumbers();
      const segments = selection.includes(0)
        ? Array.from({ length: count }, (_, index) => index + 1)
        : selection;
      const size = geometry.groupSize(fixtureId);
      return segments.map((segment) => ({
        fixtureId,
        segment,
        position: sign * Math.floor((segment - 1) / size),
      }));
    }
    const placements = geometry.getPlacements();
    const lights = fixtures();
    return lights.flatMap(({ id }, index) => {
      const count = geometry.counts(id);
      return model
        .stripZones(count || 1, geometry.groupSize(id))
        .flatMap(({ zone, center, width }) => {
          const position =
            sign *
            model.point(id, placements[id], index, lights.length, count ? center : null, zone)[
              direction
            ];
          return Array.from({ length: width }, (_, offset) => ({
            fixtureId: id,
            segment: count ? zone + offset + 1 : 0,
            position,
          }));
        });
    });
  }
  $("roomApplyGradient").onclick = () => {
    const brightness = $("roomGradientBrightness");
    if (!brightness.reportValidity()) return;
    const assignments = sequence.gradient(
      gradientStops(),
      $("roomGradientStart").value,
      $("roomGradientEnd").value,
      brightness.valueAsNumber,
    );
    if (!assignments.length) {
      gradientStatus.textContent = paintAll
        ? "Choose a direction that spans at least two light positions."
        : "Select two or more segments, or select the whole strip.";
      return;
    }
    gradientStatus.textContent = applyAssignments(assignments)
      ? "Gradient applied to this step."
      : "This animation reached its assignment limit.";
  };
  $("roomSequenceUseColor").onclick = applyColor;
  colorInput.onchange = applyColor;
  levelInput.onchange = applyColor;
  $("roomPickMultipleSegments").onclick = () => {
    multi = !multi;
    picked = new Set(multi && segment ? groupNumbers(segment) : []);
    $("roomPickMultipleSegments").setAttribute("aria-pressed", String(multi));
    refreshTarget();
  };
  $("roomSelectEverySegment").onclick = () => {
    multi = true;
    picked = new Set(
      Array.from({ length: geometry.counts(geometry.fixtureId()) }, (_, i) => i + 1),
    );
    $("roomPickMultipleSegments").setAttribute("aria-pressed", "true");
    refreshTarget();
  };
  $("roomSequenceRemoveColor").onclick = () => {
    const selection = new Set(selectedNumbers());
    step().lights = paintAll
      ? []
      : step().lights.filter(
          ({ fixtureId, segment }) => fixtureId !== geometry.fixtureId() || !selection.has(segment),
        );
    overrideColor = false;
    changed();
    refresh();
  };
  function reorder(from, offset) {
    const lights = step().lights;
    [lights[from], lights[from + offset]] = [lights[from + offset], lights[from]];
    changed();
    refreshAssignments();
  }
  function refreshAssignments() {
    const lights = step().lights;
    const root = $("roomSequenceAssignments");
    $("roomSequenceAssignmentsEmpty").hidden = !!lights.length;
    root.replaceChildren(
      ...lights.map((light, order) => {
        const row = make("li", { className: "roomSequenceAssignment" });
        const target = fixtures().find(({ id }) => id === light.fixtureId);
        const name = `${target?.name || light.fixtureId}${light.segment ? " · #" + light.segment : ""}`;
        const title = make("button", { type: "button", textContent: name });
        title.style.setProperty("--segment-color", light.color);
        title.className = "assigned";
        title.onclick = () => {
          overrideColor = false;
          geometry.select(light.fixtureId, light.segment);
        };
        const delay = Math.min(Math.max(0, step().duration - 0.06), order * step().stagger);
        const info = make("span", {
          textContent: `${light.brightness}%${delay ? " · +" + Number(delay.toFixed(2)) + " s" : ""}`,
        });
        const before = make("button", { type: "button", textContent: "↑", disabled: order === 0 });
        const after = make("button", {
          type: "button",
          textContent: "↓",
          disabled: order === lights.length - 1,
        });
        const del = make("button", { type: "button", textContent: "×" });
        before.setAttribute("aria-label", "Move " + name + " earlier");
        after.setAttribute("aria-label", "Move " + name + " later");
        del.setAttribute("aria-label", "Remove " + name);
        before.onclick = () => reorder(order, -1);
        after.onclick = () => reorder(order, 1);
        del.onclick = () => {
          lights.splice(order, 1);
          changed();
          refresh();
        };
        row.append(title, info, before, after, del);
        return row;
      }),
    );
  }
  function refresh(reset = false) {
    if (panel.hidden || !active().length) return;
    gradientStatus.textContent = "";
    if (reset) {
      index = 0;
      const { lights } = step();
      paintAll =
        !lights.length ||
        (lights.length === fixtures().length &&
          lights.every(
            ({ segment, color, brightness }) =>
              !segment && color === lights[0].color && brightness === lights[0].brightness,
          ));
    }
    overrideColor = false;
    for (const [field, key] of [...fields, ...selects]) $(field).value = step()[key];
    $("roomStepFade").value =
      step().transition === "fade" ? step().fadeSeconds || step().duration : 0;
    $("roomStepSpeedValue").value = step().speed + "%";
    showMotion();
    refreshTarget();
    refreshSteps();
    refreshAssignments();
  }
  function followTime(time, select = false) {
    const list = active();
    if (!list.length) return;
    let remaining = time;
    const next = list.findIndex(({ duration }) => {
      remaining -= duration;
      return remaining < 0;
    });
    const visible = next === -1 ? list.length - 1 : next;
    const cards = $("roomStepList");
    const nextCard = cards.querySelector(`[data-step="${visible}"]`);
    const old = cards.querySelector(".atPlayhead");
    if (nextCard !== old) {
      old?.classList.remove("atPlayhead");
      nextCard?.classList.add("atPlayhead");
    }
    if (select && index !== visible) {
      index = visible;
      refresh();
    }
  }
  return { refresh, refreshTarget, followTime, refreshSteps };
}
