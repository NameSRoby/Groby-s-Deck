const limit = (value) => Math.max(0, Math.min(1, value));
const corners = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

export function projection(width, height, room, camera) {
  const maximum = Math.max(room.width, room.depth, room.height);
  const size = [room.width, room.depth, room.height].map((value) =>
    Math.max(0.28, value / maximum),
  );
  const c = Math.cos(camera.yaw),
    s = Math.sin(camera.yaw);
  const e = Math.sin(camera.elevation),
    h = Math.cos(camera.elevation);
  const raw = ({ x, y, z }) => {
    const dx = (x - 0.5) * size[0],
      dy = (y - 0.5) * size[1];
    if (camera.mode === "front") return { x: dx, y: -(z - 0.5) * size[2] };
    return { x: c * dx - s * dy, y: e * (s * dx + c * dy) - h * (z - 0.5) * size[2] };
  };
  const bounds = corners.flatMap((point) => [0, 1].map((z) => raw({ ...point, z })));
  const span = (key) => 2 * Math.max(...bounds.map((item) => Math.abs(item[key])), 0.01);
  const horizontalFit = Math.max(40, width - 70) / span("x");
  const verticalFit = Math.max(40, height - 48) / span("y");
  const scale = Math.min(horizontalFit, verticalFit) * camera.zoom;
  const scaleX =
    camera.mode !== "top" ? Math.min(horizontalFit, verticalFit * 3.65) * camera.zoom : scale;
  return {
    project(point) {
      const position = raw(point);
      return { x: width / 2 + position.x * scaleX, y: height / 2 + position.y * scale };
    },
    unproject(x, y, z) {
      const a = (x - width / 2) / scaleX;
      const b = ((y - height / 2) / scale + h * (z - 0.5) * size[2]) / e;
      return {
        x: limit(0.5 + (c * a + s * b) / size[0]),
        y: limit(0.5 + (-s * a + c * b) / size[1]),
      };
    },
    rise(pixels) {
      return -pixels / (scale * size[2] * (camera.mode === "front" ? 1 : Math.max(h, 0.4)));
    },
    front(x, y, point) {
      return {
        x: limit(0.5 + (x - width / 2) / (scaleX * size[0])),
        y: point.y,
        z: limit(0.5 + (height / 2 - y) / (scale * size[2])),
      };
    },
  };
}

function color(frame) {
  const amount = Math.sqrt(frame.brightness / 100);
  return `rgb(${frame.rgb.map((v) => Math.round(v * amount)).join(" ")})`;
}

export function drawRoom(canvas, scene) {
  const {
    model,
    fixtures,
    placements,
    camera,
    room,
    selected,
    segment,
    counts,
    unit,
    groupSize,
    useStripGroups,
    stripMonitor,
    sample,
    lightTargets,
  } = scene;
  const width = canvas.clientWidth,
    height = canvas.clientHeight;
  if (!width || !height) return null;
  const scale = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const stripContext = stripMonitor?.getContext("2d");
  const styles = getComputedStyle(canvas);
  const theme = (name, fallback) => styles.getPropertyValue(`--${name}`).trim() || fallback;
  const shaded = theme("shaded", "#0b111c");
  const panel = theme("panel", "#111a28");
  const raised = theme("raised", "#222e40");
  const tint = theme("tint", "#25364c");
  const edge = theme("edge", "#516589");
  const focus = theme("focus", "#80c9f8");
  const muted = theme("muted", "#b8c5dc");
  const text = theme("text", "#dde5f4");
  stripContext?.clearRect(0, 0, stripMonitor.width, stripMonitor.height);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  const top = ctx.createRadialGradient(
    width * 0.53,
    height * 0.38,
    15,
    width * 0.5,
    height * 0.53,
    width * 0.65,
  );
  top.addColorStop(0, raised);
  top.addColorStop(0.55, panel);
  top.addColorStop(1, shaded);
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, width, height);
  const cameraMap = projection(width, height, room, camera);
  const { project } = cameraMap;
  const trace = (points) => {
    ctx.beginPath();
    points.forEach((point, index) => {
      const screen = project(point);
      if (index) ctx.lineTo(screen.x, screen.y);
      else ctx.moveTo(screen.x, screen.y);
    });
  };
  const line = (a, b) => {
    trace([a, b]);
    ctx.stroke();
  };
  const quad = (points, fill, border) => {
    trace(points);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.strokeStyle = border;
    ctx.fill();
    ctx.stroke();
  };
  const floor = ctx.createLinearGradient(0, height * 0.4, 0, height);
  floor.addColorStop(0, tint);
  floor.addColorStop(1, panel);
  quad(
    corners.map((point) => ({ ...point, z: 0 })),
    floor,
    edge,
  );
  for (const [a, b] of [
    [corners[0], corners[1]],
    [corners[0], corners[3]],
  ]) {
    const wall = ctx.createLinearGradient(0, 0, 0, height);
    wall.addColorStop(0, `${tint}18`);
    wall.addColorStop(1, `${tint}76`);
    quad(
      [
        { ...a, z: 0 },
        { ...b, z: 0 },
        { ...b, z: 1 },
        { ...a, z: 1 },
      ],
      wall,
      edge,
    );
  }
  ctx.strokeStyle = edge;
  ctx.globalAlpha = 0.58;
  for (let i = 1; i < 10; i++) {
    const tick = i / 10;
    line({ x: tick, y: 0, z: 0 }, { x: tick, y: 1, z: 0 });
    line({ x: 0, y: tick, z: 0 }, { x: 1, y: tick, z: 0 });
  }
  ctx.globalAlpha = 1;
  ctx.font = "11px system-ui";
  ctx.textAlign = "center";
  const front = project({ x: 0.5, y: 0, z: 0 });
  ctx.fillStyle = muted;
  ctx.fillText(camera.mode === "front" ? "Floor" : "Front", front.x, front.y - 7);
  const hits = [],
    labels = [];
  const rows = fixtures.map((fixture, index) => {
    const placement = placements[fixture.id];
    const point = model.point(fixture.id, placement, index, fixtures.length);
    return { fixture, index, placement, point, screen: project(point) };
  });
  rows.sort((a, b) => a.screen.y - b.screen.y);
  for (const { fixture, index, placement, point, screen } of rows) {
    const { id } = fixture;
    const here = id === selected;
    const active = lightTargets.includes(id);
    const count = counts(id);
    const isStrip = count > 0 || placement?.kind === "strip" || fixture.strip;
    const makePoint = (fraction, zone = 0) =>
      model.point(id, placement, index, fixtures.length, fraction, zone);
    const pixel = (point) => (active ? sample(point) : null);
    ctx.setLineDash(here ? [4, 3] : [2, 4]);
    ctx.strokeStyle = here ? focus : edge;
    line({ ...point, z: 0 }, point);
    ctx.setLineDash([]);
    if (isStrip) {
      const ends = [makePoint(0), makePoint(1)];
      const sections = model.stripZones(count || 1, useStripGroups ? groupSize(id) : 1);
      const sampleStrip = sections.map(({ zone, center, width }) => {
        const point = makePoint(center, zone);
        const out = pixel(
          useStripGroups
            ? point
            : model.withStripGroup(point, zone, count || 1, groupSize(id), makePoint),
        );
        const [r, g, b] = out?.brightness ? out.rgb : [0, 0, 0];
        return { r, g, b, dimming: out?.brightness || 0, width, priority: out?.priority };
      });
      const packed = (
        fixture.brand === "wiz" && unit(id) === "segment"
          ? globalThis.GrobyWizSegmentRuns.pack(sampleStrip)
          : sampleStrip
      ).flatMap((run) => Array(run.width).fill(run));
      ctx.lineWidth = here ? 11 : 9;
      ctx.lineCap = "butt";
      for (const { zone, from, to } of sections) {
        const run = packed[zone];
        ctx.strokeStyle = run.dimming
          ? color({ rgb: [run.r, run.g, run.b], brightness: run.dimming })
          : edge;
        const gap = count > 100 && !useStripGroups ? 0 : Math.min((to - from) * 0.14, 0.006);
        line(makePoint(from + gap), makePoint(to - gap));
        if (here && stripContext && count) {
          stripContext.fillStyle = run.dimming ? ctx.strokeStyle : raised;
          const start = Math.round(from * stripMonitor.width);
          const width = Math.round(to * stripMonitor.width) - start;
          stripContext.fillRect(
            start,
            0,
            Math.max(1, width - (sections.length < 65 ? 1 : 0)),
            stripMonitor.height,
          );
        }
        if (count) {
          const spot = project(makePoint((from + to) / 2));
          const a = project(makePoint(from));
          const b = project(makePoint(to));
          hits.push({
            ...spot,
            id,
            segment: zone + 1,
            radius: Math.max(4, Math.min(13, Math.hypot(a.x - b.x, a.y - b.y) / 2 + 3)),
          });
          if (
            here &&
            (zone + 1 === segment || (count <= 24 && Math.hypot(a.x - b.x, a.y - b.y) > 10))
          ) {
            ctx.fillStyle = zone + 1 === segment ? focus : text;
            ctx.fillText(String(zone + 1), spot.x, spot.y - 9);
          }
        }
      }
      ctx.lineWidth = 1;
      if (here && scene.editable)
        for (const [end, world] of ends.entries()) {
          const coord = project(world);
          ctx.fillStyle = focus;
          ctx.fillRect(coord.x - 4, coord.y - 4, 8, 8);
          hits.push({ ...coord, id, end, radius: 11 });
        }
    } else {
      const frame = pixel(point);
      ctx.fillStyle = frame?.brightness ? color(frame) : tint;
      ctx.strokeStyle = here ? focus : muted;
      ctx.lineWidth = here ? 2 : 1;
      ctx.beginPath();
      ctx.arc(screen.x, screen.y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = 1;
      hits.push({ ...screen, id, radius: 12 });
    }
    labels.push({ fixture, here, point, screen });
    if (here && scene.editable && camera.mode !== "top") {
      const handle = { x: screen.x, y: screen.y > 44 ? screen.y - 34 : screen.y + 34 };
      ctx.strokeStyle = focus;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(screen.x, screen.y);
      ctx.lineTo(handle.x, handle.y);
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.fillStyle = focus;
      ctx.beginPath();
      ctx.arc(handle.x, handle.y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = text;
      ctx.save();
      ctx.textAlign = handle.x < width - 58 ? "left" : "right";
      ctx.fillText("Height", handle.x + (handle.x < width - 58 ? 11 : -11), handle.y + 4);
      ctx.restore();
      hits.push({ ...handle, id, heightHandle: true, radius: 12 });
    }
  }
  const occupied = [];
  labels.sort((a, b) => Number(b.here) - Number(a.here));
  for (const { fixture, here, point, screen } of labels) {
    const label = here
      ? `${fixture.name || fixture.id} · ${(point.z * room.height).toFixed(2)} m`
      : fixture.name || fixture.id;
    const labelWidth = Math.min(148, ctx.measureText(label).width + 16);
    const chip = (dx, dy) => ({
      x: Math.min(width - labelWidth / 2 - 4, Math.max(labelWidth / 2 + 4, screen.x + dx)),
      y: Math.min(height - 11, Math.max(11, screen.y + dy)),
    });
    const candidates = [
      [0, 21],
      [0, 42],
      [-labelWidth / 2 - 10, 4],
      [labelWidth / 2 + 10, 4],
      [0, -22],
    ];
    const { x, y } =
      candidates
        .map(([dx, dy]) => chip(dx, dy))
        .find(
          (candidate) =>
            !occupied.some(
              (row) =>
                Math.abs(candidate.x - row.x) < (labelWidth + row.width) / 2 + 3 &&
                Math.abs(candidate.y - row.y) < 21,
            ),
        ) || chip(0, 21);
    occupied.push({ x, y, width: labelWidth });
    ctx.fillStyle = here ? tint : shaded;
    ctx.beginPath();
    ctx.roundRect(x - labelWidth / 2, y - 9, labelWidth, 18, 5);
    ctx.fill();
    ctx.fillStyle = here ? focus : text;
    ctx.fillText(label, x, y + 3.5, labelWidth - 10);
    hits.push({ x, y, id: fixture.id, width: labelWidth, height: 18, label: true });
  }
  return { hits, cameraMap };
}
