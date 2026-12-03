import { savedLightColors } from "./light-saved-colors.js";

const $ = (id) => document.getElementById(id);
const make = (name, value) => Object.assign(document.createElement(name), value);
const option = (title, value) => new Option(title, value);

export function sequenceEditor({ model, geometry, animation, fixtures, changed, seek }) {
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
  const selectedNumbers = () => (multi && picked.size ? [...picked] : [segment]);
  const step = () => animation()?.steps?.[index];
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
  const gradientPanel = $("roomStepGradient");
  const gradientDirection = $("roomGradientDirection");
  const gradientStatus = $("roomGradientStatus");
  const selects = [
    ["roomStepMotion", "motion", sequence.motions],
    ["roomStepDirection", "direction", model.directions],
    ["roomStepTransition", "transition", { cut: "Switch immediately", fade: "Fade from previous" }],
  ];
  for (const [field, key, values] of selects) {
    $(field).replaceChildren(...Object.entries(values).map(([id, title]) => option(title, id)));
    $(field).onchange = ({ target }) => {
      step()[key] = target.value;
      if (key === "transition" && target.value === "fade" && !step().fadeSeconds) {
        step().fadeSeconds = Math.min(0.5, step().duration);
        $("roomStepFade").value = step().fadeSeconds;
      }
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
      const value = target.type === "number" ? target.valueAsNumber : target.value;
      if (target.type === "number" && !Number.isFinite(value)) return;
      if (
        key === "duration" &&
        sequence.duration(animation().steps) - step().duration + value > 300
      )
        return;
      step()[key] = value;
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
    $("roomStepFade").closest("label").hidden = step().transition !== "fade";
  }
  function refreshSteps() {
    const steps = animation().steps;
    const list = $("roomStepList");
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
        button.setAttribute("aria-pressed", String(i === index));
        const colors = [...new Set(value.lights.map(({ color }) => color))].slice(0, 7);
        if (colors.length) button.style.setProperty("--step-color", colors[0]);
        const order = make("i", { className: "roomStepNumber", textContent: String(i + 1) });
        const text = make("div", { className: "roomStepText" });
        button.append(order, text);
        text.append(
          make("strong", {
            textContent: value.name || sequence.motions[value.motion],
          }),
          make("span", {
            textContent:
              value.transition === "fade"
                ? `${value.duration} s · ${value.fadeSeconds} s fade`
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
    $("roomStepDelete").disabled = steps.length === 1;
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
    animation().steps.splice(++index, 0, value);
    changed();
    refresh();
    seekStep();
  }
  $("roomStepAdd").onclick = () => {
    const previous = step();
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
    index = Math.min(index, animation().steps.length - 1);
    changed();
    refresh();
    seekStep();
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
    $("roomPaintAll").setAttribute("aria-pressed", String(paintAll));
    $("roomSequenceTargetName").textContent = paintAll
      ? "Room color"
      : current
        ? current.name
        : "Choose a fixture in the room";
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
    for (let number = 0; number <= count; number++) {
      const label = number ? `Segment ${number}` : "Whole fixture";
      const value = onTarget(current.id, number);
      const button = make("button", { type: "button", textContent: number || label, title: label });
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
          if (picked.has(number)) picked.delete(number);
          else picked.add(number);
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
        ? `${selection.length} segments selected`
        : segment
          ? `Segment ${segment}`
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
  $("roomPaintAll").onclick = () => {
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
      return segments.map((segment) => ({ fixtureId, segment, position: sign * segment }));
    }
    const placements = geometry.getPlacements();
    const lights = fixtures();
    return lights.flatMap(({ id }, index) => {
      const count = geometry.counts(id);
      return model.stripZones(count || 1).map(({ zone, center }) => ({
        fixtureId: id,
        segment: count ? zone + 1 : 0,
        position:
          sign *
          model.point(id, placements[id], index, lights.length, count ? center : null, zone)[
            direction
          ],
      }));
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
    picked = new Set(multi && segment ? [segment] : []);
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
    if (panel.hidden || !animation()?.steps?.length) return;
    gradientStatus.textContent = "";
    if (reset) {
      index = 0;
      paintAll = !step().lights.length;
    }
    overrideColor = false;
    for (const [field, key] of [...fields, ...selects]) $(field).value = step()[key];
    showMotion();
    refreshTarget();
    refreshSteps();
    refreshAssignments();
  }
  return { refresh, refreshTarget };
}
