import { drawRoom } from "./room-animation-preview.js";

const $ = (id) => document.getElementById(id);
const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const defaultCamera = () => ({ mode: "orbit", yaw: -0.57, elevation: 0.48, zoom: 1 });
const axes = [
  ["roomPositionX", "x", 100],
  ["roomPositionY", "y", 100],
  ["roomPositionZ", "z", 100],
  ["roomStripLength", "length", 100],
  ["roomStripRotation", "rotation", 1],
  ["roomStripTilt", "tilt", 1],
  ["roomVisibleSegments", "visibleSegments", 1],
  ["roomExpectedSegments", "expectedSegments", 1],
];

export function geometryEditor({ ui, model, fixtures, redraw, selectionChanged, canMove }) {
  const canvas = $("roomAnimationPreview");
  const notice = $("roomGeometryNotice");
  const detections = new Map(),
    pending = new Map();
  let state,
    selected = "",
    segment = 0,
    dirty = false,
    drawing,
    gesture;
  let placements = {};
  let room = { name: "Streaming room", width: 4, depth: 3.2, height: 2.5 };
  let camera = defaultCamera();
  const find = (id) => fixtures().find((fixture) => fixture.id === id);
  const current = () => find(selected);
  const unit = (id) => detections.get(id)?.unit ?? "segment";
  const groupSize = (id) => Math.min(counts(id) || 1, position(id).unitsPerColor || 1);
  const isStrip = (fixture) =>
    fixture?.strip ||
    placements[fixture?.id]?.kind === "strip" ||
    detections.get(fixture?.id)?.detected;
  function position(id) {
    const list = fixtures();
    const fixture = find(id);
    const { x, y, z } = model.point(
      id,
      placements[id],
      list.findIndex((row) => row.id === id),
      list.length,
    );
    return {
      x,
      y,
      z,
      kind: isStrip(fixture) ? "strip" : "point",
      length: 0.36,
      rotation: 0,
      tilt: 0,
      visibleSegments: 0,
      expectedSegments: 0,
      unitsPerColor: 1,
      ...placements[id],
    };
  }
  function counts(id) {
    const info = detections.get(id);
    const placement = placements[id];
    const configured =
      unit(id) === "segment" && (placement?.stripSegments ?? info?.configuredSegments);
    const total =
      configured || info?.detected || info?.transport || placement?.expectedSegments || 0;
    return Math.min(placements[id]?.visibleSegments || total, total);
  }
  const output = (control, value) => {
    if (control.type !== "range") return;
    control.nextElementSibling.value =
      control.id.endsWith("Rotation") || control.id.endsWith("Tilt") ? value + "°" : value + "%";
  };
  function show() {
    const fixture = current();
    const data = fixture && position(selected);
    const info = detections.get(selected);
    const strip = Boolean(isStrip(fixture));
    const wiz = fixture?.brand === "wiz";
    const label = unit(selected) === "pixel" ? "LEDs" : "segments";
    $("roomGeometryFields").hidden = !fixture;
    $("roomPositionShelf").hidden = !fixture;
    $("roomStripStatus").hidden = !strip;
    $("roomGeometryStripFields").hidden = !fixture || !isStrip(fixture);
    $("roomStripCalibration").hidden = !strip || !wiz;
    $("roomStripSegments").value = data?.stripSegments ?? info?.configuredSegments ?? 0;
    $("roomStripScene").value = data?.stripSceneId ?? info?.sceneId ?? 258;
    $("roomStripEnd").disabled = !!pending.get(selected);
    $("roomGeometryType").value = data?.kind || "point";
    $("roomProbeSegments").hidden = !strip;
    $("roomProbeSegments").disabled = !!pending.get(selected);
    $("roomGeometryName").value = room.name;
    for (const key of ["width", "depth", "height"]) $("roomDimension" + key).value = room[key];
    for (const [id, key, factor] of axes) {
      const control = $(id);
      control.value = Math.round((data?.[key] ?? 0) * factor);
      output(control, control.value);
    }
    $("roomVisibleSegments").max =
      (wiz && data?.stripSegments) ||
      info?.detected ||
      data?.expectedSegments ||
      model.maxStripUnits;
    const count = counts(selected);
    $("roomStripMonitor").hidden = !strip;
    $("roomStripPreview").hidden = !count;
    $("roomStripGrouping").hidden = !info?.addressable || count < 2;
    $("roomStripGroupingLabel").textContent =
      unit(selected) === "pixel" ? "LEDs per color" : "Segments per color";
    $("roomStripUnitsPerColor").max = count || 1;
    $("roomStripUnitsPerColor").value = fixture ? groupSize(selected) : 1;
    $("roomStripGroupingValue").value = $("roomStripUnitsPerColor").value;
    $("roomStripMonitorName").textContent = fixture
      ? `${fixture.name || fixture.id} · ${count ? `${count} ${label}` : "Whole strip"}`
      : "";
    $("roomHeightMeters").max = room.height;
    $("roomHeightMeters").value = fixture ? (data.z * room.height).toFixed(2) : "";
    for (const button of $("roomFixtureRail").children) {
      button.setAttribute("aria-pressed", String(button.dataset.fixture === selected));
      const fixturePosition = position(button.dataset.fixture);
      button.querySelector("small").textContent =
        `${(fixturePosition.z * room.height).toFixed(2)} m`;
    }
    $("roomSegmentReport").textContent = pending.has(selected)
      ? "Checking strip capability…"
      : info?.detected
        ? `${counts(selected)} visible · ${info.detected} ${label} reported${info.sceneInUse ? " · Scene slot already in use" : info.stateReadable === false ? " · Could not read current light state" : ""}`
        : info?.overLimit
          ? `This controller reported ${info.overLimit} LEDs. Live pixel playback supports up to ${model.maxStripUnits} per strip.`
          : info
            ? counts(selected)
              ? `${counts(selected)} available for offline editing.`
              : info.reachable || info.supported === false
                ? "The current connection offers whole-light control."
                : "The strip did not reply. Check its address in Fixtures or set a count for offline editing."
            : "";
    $("roomSaveGeometry").disabled = !dirty || !state;
    $("roomResetPosition").disabled = !placements[selected];
  }
  function changed() {
    dirty = true;
    notice.textContent = "Unsaved room layout";
    $("roomSaveGeometry").disabled = !state;
    redraw();
  }
  function setPosition(id, values) {
    placements[id] = { ...position(id), ...values };
    changed();
    if (id === selected) show();
  }
  async function detect(id, force = false) {
    if (!id || !find(id) || pending.has(id) || (!force && detections.has(id))) return;
    pending.set(id, true);
    show();
    try {
      detections.set(
        id,
        await ui.request("/api/room-animations/segments", {
          method: "POST",
          body: JSON.stringify({ id, refresh: force }),
        }),
      );
    } catch {
      detections.set(id, { detected: 0, transport: 0 });
    } finally {
      pending.delete(id);
      show();
      selectionChanged();
      redraw();
    }
  }
  function select(id, next = 0) {
    if (!find(id)) return;
    selected = id;
    $("roomStripCalibrationStatus").textContent = "";
    segment = Math.min(next, counts(id));
    $("roomGeometryFixture").value = id;
    show();
    selectionChanged(true);
    redraw();
    if (isStrip(find(id))) void detect(id);
  }
  function refresh() {
    const list = fixtures();
    $("roomGeometryFixture").replaceChildren(
      ...list.map(
        ({ id, name, brand, enabled }) =>
          new Option(
            `${name || id} · ${brand.toUpperCase()}${enabled === false ? " (disabled)" : ""}`,
            id,
          ),
      ),
    );
    if (!find(selected)) selected = list[0]?.id || "";
    $("roomGeometryFixture").value = selected;
    $("roomFixtureRail").replaceChildren(
      ...list.map(({ id, name }, index) => {
        const button = Object.assign(document.createElement("button"), { type: "button" });
        button.dataset.fixture = id;
        const title = Object.assign(document.createElement("span"), {
          textContent: `${index + 1}. ${name || id}`,
        });
        button.append(title, document.createElement("small"));
        button.onclick = () => select(id);
        return button;
      }),
    );
    show();
    for (const fixture of list.filter((row) => isStrip(row)).slice(0, 24)) void detect(fixture.id);
    redraw();
  }
  async function open(force = false) {
    refresh();
    if (!dirty || force) {
      try {
        state = await ui.request("/lighting-layout");
        room = { ...room, ...state.room };
        placements = structuredClone(state.placements);
        dirty = false;
        notice.textContent = "";
      } catch {
        notice.textContent = "Could not load the saved layout.";
      }
    }
    refresh();
  }
  $("roomSaveGeometry").onclick = async () => {
    if (!state || !dirty) return;
    const snapshot = JSON.stringify({ revision: state.revision, room, placements });
    $("roomSaveGeometry").disabled = true;
    try {
      state = await ui.request("/lighting-layout", { method: "POST", body: snapshot });
      dirty = JSON.stringify({ revision: state.revision - 1, room, placements }) !== snapshot;
      if (!dirty) {
        room = state.room;
        placements = structuredClone(state.placements);
      }
      notice.textContent = dirty ? "New room changes are unsaved." : "Room layout saved.";
      window.dispatchEvent(new Event("ravelink:room-layout-saved"));
      show();
      redraw();
    } catch (error) {
      notice.textContent =
        error.message === "lighting_layout_conflict"
          ? "The saved layout changed elsewhere. Reload the layout to keep editing."
          : error.message;
      $("roomSaveGeometry").disabled = false;
    }
  };
  $("roomReloadGeometry").onclick = () => {
    if (!dirty || confirm("Discard the unsaved room changes?")) void open(true);
  };
  $("roomResetPosition").onclick = () => {
    const { kind, visibleSegments, expectedSegments, stripSegments, stripSceneId, unitsPerColor } =
      position(selected);
    delete placements[selected];
    if (
      [visibleSegments, expectedSegments, stripSegments, stripSceneId].some((value) => value > 0) ||
      stripSegments === 0 ||
      unitsPerColor > 1
    )
      placements[selected] = {
        ...position(selected),
        kind,
        visibleSegments,
        expectedSegments,
        stripSegments,
        stripSceneId,
        unitsPerColor,
      };
    changed();
    show();
    selectionChanged();
  };
  $("roomGeometryFixture").onchange = ({ target }) => select(target.value);
  $("roomGeometryType").onchange = ({ target }) => {
    setPosition(selected, { kind: target.value });
    if (target.value === "strip") void detect(selected);
  };
  $("roomProbeSegments").onclick = () => void detect(selected, true);
  $("roomStripUnitsPerColor").oninput = ({ target }) => {
    if (!current() || !detections.get(selected)?.addressable) return;
    setPosition(selected, { unitsPerColor: target.valueAsNumber });
    selectionChanged();
  };
  for (const [control, key] of [
    ["roomStripSegments", "stripSegments"],
    ["roomStripScene", "stripSceneId"],
  ]) {
    $(control).onchange = ({ target }) => {
      if (
        !current() ||
        !target.validity.valid ||
        !Number.isInteger(target.valueAsNumber) ||
        (key === "stripSegments" && target.valueAsNumber === 1)
      )
        return show();
      setPosition(selected, { [key]: target.valueAsNumber });
      segment = Math.min(segment, counts(selected));
      selectionChanged();
    };
  }
  $("roomHeightMeters").onchange = ({ target }) => {
    if (!current() || !Number.isFinite(target.valueAsNumber)) return show();
    setPosition(selected, { z: clamp(target.valueAsNumber / room.height) });
  };
  $("roomHeightFloor").onclick = () => setPosition(selected, { z: 0 });
  $("roomHeightDesk").onclick = () => setPosition(selected, { z: clamp(0.75 / room.height) });
  $("roomHeightCeiling").onclick = () => setPosition(selected, { z: 1 });
  $("roomGeometryName").oninput = ({ target }) => {
    room.name = target.value;
    changed();
  };
  for (const key of ["width", "depth", "height"])
    $("roomDimension" + key).onchange = ({ target }) => {
      room[key] = clamp(target.valueAsNumber || 1, 1, 50);
      target.value = room[key];
      changed();
    };
  for (const [id, key, factor] of axes)
    $(id).oninput = ({ target }) => {
      if (!current() || !target.validity.valid || !Number.isFinite(target.valueAsNumber)) return;
      setPosition(selected, { [key]: target.valueAsNumber / factor });
      if (["visibleSegments", "expectedSegments"].includes(key)) {
        segment = Math.min(segment, counts(selected));
        selectionChanged();
      }
    };

  function reset(view) {
    camera =
      view === "top"
        ? { mode: "top", yaw: 0, elevation: Math.PI / 2, zoom: 1 }
        : view === "front"
          ? { mode: "front", yaw: 0, elevation: 0.5, zoom: 1 }
          : defaultCamera();
    $("roomGeometryZoom").value = 100;
    $("roomViewOrbit").setAttribute("aria-pressed", String(view === "orbit"));
    $("roomViewTop").setAttribute("aria-pressed", String(view === "top"));
    $("roomViewFront").setAttribute("aria-pressed", String(view === "front"));
    redraw();
  }
  $("roomViewOrbit").onclick = () => reset("orbit");
  $("roomViewTop").onclick = () => reset("top");
  $("roomViewFront").onclick = () => reset("front");
  $("roomGeometryZoom").oninput = ({ target }) => {
    camera.zoom = target.valueAsNumber / 100;
    redraw();
  };
  function coords(event) {
    const box = canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }
  function hitAt(x, y) {
    const hits = drawing.hits
      .map((hit) => ({ hit, distance: Math.hypot(x - hit.x, y - hit.y) }))
      .filter(({ hit, distance }) =>
        hit.radius
          ? distance < hit.radius
          : Math.abs(x - hit.x) < hit.width / 2 && Math.abs(y - hit.y) < hit.height / 2,
      );
    const handle = (row) => row.hit.heightHandle || row.hit.end !== undefined;
    hits.sort(
      (a, b) =>
        Number(handle(b)) - Number(handle(a)) ||
        Number(Boolean(a.hit.label)) - Number(Boolean(b.hit.label)) ||
        a.distance - b.distance,
    );
    return hits[0]?.hit;
  }
  canvas.onpointerdown = (event) => {
    if (event.button !== 0 || !drawing || gesture) return;
    const { x, y } = coords(event);
    const hit = hitAt(x, y);
    gesture = {
      x: event.clientX,
      y: event.clientY,
      hit,
      moved: false,
      camera: { ...camera },
      cameraMap: drawing.cameraMap,
      origin: hit && position(hit.id),
      height: event.altKey || hit?.heightHandle,
    };
    if (hit) select(hit.id, hit.segment || 0);
    canvas.setPointerCapture(event.pointerId);
  };
  canvas.onpointermove = (event) => {
    if (!gesture || !canvas.hasPointerCapture(event.pointerId)) return;
    const dx = event.clientX - gesture.x,
      dy = event.clientY - gesture.y;
    if (!gesture.moved && Math.hypot(dx, dy) < 4) return;
    gesture.moved = true;
    const { hit, origin, cameraMap, height } = gesture;
    if (!hit) {
      if (gesture.camera.mode === "front") return;
      camera.mode = "orbit";
      camera.yaw = gesture.camera.yaw + dx / 150;
      camera.elevation = clamp(gesture.camera.elevation + dy / 230, 0.32, Math.PI / 2);
      $("roomViewOrbit").setAttribute("aria-pressed", "true");
      $("roomViewTop").setAttribute("aria-pressed", "false");
      $("roomViewFront").setAttribute("aria-pressed", "false");
      redraw();
      return;
    }
    if (!canMove()) return;
    if (height) {
      setPosition(hit.id, { z: clamp(origin.z + cameraMap.rise(dy)) });
      return;
    }
    const anchor = cameraMap.project(origin);
    if (gesture.camera.mode === "front") {
      setPosition(hit.id, cameraMap.front(anchor.x + dx, anchor.y + dy, origin));
      return;
    }
    const spot = cameraMap.unproject(anchor.x + dx, anchor.y + dy, origin.z);
    if (hit.end !== undefined) {
      const endHeight = model.point(hit.id, origin, 0, 1, hit.end).z;
      const tip = cameraMap.unproject(hit.x + dx, hit.y + dy, endHeight);
      const vx = (tip.x - origin.x) * (hit.end === 1 ? 1 : -1);
      const vy = (tip.y - origin.y) * (hit.end === 1 ? 1 : -1);
      setPosition(hit.id, {
        length: clamp(
          (2 * Math.hypot(vx, vy)) / Math.max(0.1, Math.cos((origin.tilt * Math.PI) / 180)),
          0.04,
          1.65,
        ),
        rotation: (Math.round((Math.atan2(vy, vx) * 180) / Math.PI) + 360) % 360,
      });
    } else setPosition(hit.id, spot);
  };
  canvas.onlostpointercapture = () => {
    gesture = null;
  };
  new ResizeObserver(redraw).observe(canvas);
  return {
    open,
    refresh,
    getPlacements: () => structuredClone(placements),
    select,
    fixtureId: () => selected,
    segment: () => segment,
    counts,
    unit,
    groupSize,
    draw(options) {
      drawing = drawRoom(canvas, {
        model,
        fixtures: fixtures(),
        placements,
        camera,
        room,
        selected,
        editable: canMove(),
        segment,
        counts,
        unit,
        groupSize,
        stripMonitor: $("roomStripPreview"),
        ...options,
      });
    },
  };
}
