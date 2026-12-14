((root, factory) => {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.GrobyRoomSequence = factory();
})(globalThis, () => {
  const motions = {
    hold: "Hold color",
    pulse: "Brightness pulse",
    wave: "Color wave",
    chase: "Chase",
    stars: "Twinkle",
    confetti: "Confetti",
    burst: "Burst",
    formula: "Custom motion",
  };
  const clamp = (value) => Math.max(0, Math.min(1, value));
  const dark = { rgb: [0, 0, 0], brightness: 0 };
  const hex = (color) => [1, 3, 5].map((index) => parseInt(color.slice(index, index + 2), 16));
  const key = (fixture, segment = 0) => fixture + ":" + segment;
  const limits = { steps: 64, assignments: 1400 };
  const defaults = () => ({
    name: "",
    duration: 2,
    motion: "hold",
    transition: "cut",
    fadeSeconds: 0,
    speed: 100,
    stagger: 0,
    width: 30,
    accent: "#84dbff",
    direction: "strips",
    lights: [],
  });
  const assignment = (fixtureId, segment = 0, color = "#1769ff", brightness = 75) => ({
    fixtureId,
    segment,
    color,
    brightness,
  });
  function gradient(stops, start, end, brightness) {
    const low = Math.min(...stops.map(({ position }) => position));
    const high = Math.max(...stops.map(({ position }) => position));
    if (high - low < 0.000001) return [];
    const first = hex(start);
    const last = hex(end);
    return stops.map(({ fixtureId, segment, position }) => {
      const progress = (position - low) / (high - low);
      const color = first.map((channel, index) =>
        Math.round(channel + (last[index] - channel) * progress)
          .toString(16)
          .padStart(2, "0"),
      );
      return assignment(fixtureId, segment, "#" + color.join(""), brightness);
    });
  }
  const roundTime = (time) => Math.round(time * 1000) / 1000;
  function layout(steps) {
    let end = 0;
    return steps.map((step, index) => {
      const start = step.start ?? end;
      end = roundTime(start + step.duration);
      return { step, index, start, end };
    });
  }
  const duration = (steps) => Math.max(0, ...layout(steps).map(({ end }) => end));
  const delayFor = (step, index) =>
    Math.min(Math.max(0, step.duration - 0.06), index * step.stagger);
  const linkPattern = /^[a-z\d][a-z\d-]{0,47}$/i;
  const clipLink = (item) =>
    typeof item.link === "string" && linkPattern.test(item.link) ? { link: item.link } : {};
  const clipTrack = (item) =>
    Number.isInteger(item.track) && item.track >= 1 && item.track <= 64
      ? { track: item.track }
      : {};
  function normalize(steps, { fault, number, color, directions, isId, normalizeMotion }) {
    if (
      !Array.isArray(steps) ||
      steps.length > limits.steps ||
      steps.reduce((sum, step) => sum + (step?.lights?.length || 0), 0) > limits.assignments
    )
      throw fault();
    return steps.map((step) => {
      if (step?.motion === "temperature") step = { ...step, motion: "hold" };
      if (
        !step ||
        !Array.isArray(step.lights) ||
        typeof step.name !== "string" ||
        step.name.length > 48 ||
        !Object.hasOwn(motions, step.motion) ||
        !Object.hasOwn(directions, step.direction) ||
        !["cut", "fade"].includes(step.transition)
      )
        throw fault();
      const length = number(step.duration, 0.1, 300);
      const mapped = new Set();
      return {
        name: step.name.trim(),
        duration: length,
        ...(step.start !== undefined && { start: number(step.start, 0, 300) }),
        ...clipLink(step),
        ...clipTrack(step),
        motion: step.motion,
        ...((step.motion !== "hold" || step.formula !== undefined) &&
          normalizeMotion(step, step.motion)),
        transition: step.transition,
        fadeSeconds: number(step.fadeSeconds ?? 0, 0, length),
        speed: number(step.speed, 10, 300),
        stagger: number(step.stagger, 0, 30),
        width: number(step.width, 5, 100),
        accent: color(step.accent),
        direction: step.direction,
        lights: step.lights.map((light) => {
          const id = key(light?.fixtureId, light?.segment);
          if (
            !isId(light?.fixtureId) ||
            !Number.isInteger(light.segment) ||
            light.segment < 0 ||
            light.segment > 490 ||
            mapped.has(id)
          )
            throw fault();
          mapped.add(id);
          return assignment(
            light.fixtureId,
            light.segment,
            color(light.color),
            number(light.brightness, 0, 100),
          );
        }),
      };
    });
  }
  function compile(steps, layerFrame, loop, colorMix) {
    if (steps.some((step) => (step.track || 1) > 1)) {
      const tracks = new Map();
      for (const clip of layout(steps)) {
        const track = clip.step.track || 1;
        if (!tracks.has(track)) tracks.set(track, []);
        tracks.get(track).push({ ...clip.step, start: clip.start, track: 1 });
      }
      const lanes = [...tracks]
        .sort(([a], [b]) => b - a)
        .map(([track, clips]) => ({
          track,
          clips,
          sample: compile(clips, layerFrame, loop, colorMix),
        }));
      return (at, location) => {
        const active = lanes.find(
          ({ track, clips }) =>
            track === 1 ||
            clips.some(
              (clip) =>
                at >= clip.start &&
                at < clip.start + clip.duration &&
                clip.lights.some(
                  ({ fixtureId, segment }) =>
                    fixtureId === location.id && (!segment || segment === location.segmentIndex),
                ),
            ),
        );
        return active ? active.sample(at, location) : dark;
      };
    }
    const timeline = layout(steps)
      .sort((a, b) => a.start - b.start)
      .map(({ step, start }) => {
        const row = {
          ...step,
          start,
          assignments: new Map(
            step.lights.map((light, index) => [
              key(light.fixtureId, light.segment),
              {
                ...light,
                delay: delayFor(step, index),
                rgb: hex(light.color),
                layer: {
                  type: step.motion,
                  formula: step.formula,
                  progressWindow: step.progressWindow,
                  start: 0,
                  end: step.duration,
                  colors: [light.color, step.accent],
                  speed: step.speed,
                  width: step.width,
                  direction: step.direction,
                },
              },
            ]),
          ),
        };
        return row;
      });
    function evaluate(step, light, location, elapsed) {
      const local = Math.max(0, elapsed - light.delay);
      if (step.motion === "hold" && !step.formula)
        return { rgb: light.rgb, brightness: light.brightness };
      const result = layerFrame(light.layer, local, location);
      return result
        ? {
            rgb: result.rgb.map(Math.round),
            brightness: Math.round(result.level * light.brightness),
          }
        : dark;
    }
    return (at, location) => {
      const exact = key(location.id, location.segmentIndex ?? 0);
      const whole = key(location.id);
      const next = timeline.findIndex((step) => step.start > at);
      let current;
      for (let i = next < 0 ? timeline.length - 1 : next - 1; i >= 0; i--) {
        const step = timeline[i];
        const light = step.assignments.get(exact) || step.assignments.get(whole);
        if (!light) continue;
        const elapsed = Math.min(step.duration, at - step.start);
        if (elapsed < light.delay) continue;
        const frame = evaluate(step, light, location, elapsed);
        const progress =
          step.transition === "fade"
            ? clamp(
                (elapsed - light.delay) /
                  Math.max(
                    0.06,
                    Math.min(step.fadeSeconds || step.duration, step.duration - light.delay),
                  ),
              )
            : 1;
        if (current)
          return blend(frame, current.frame, current.progress, current.priority, colorMix);
        if (progress === 1) return { ...frame, priority: light.segment ? 1 : 0 };
        current = { frame, progress, priority: light.segment ? 1 : 0 };
      }
      if (!current) return dark;
      let previous = dark;
      if (loop) {
        for (let i = timeline.length - 1; i >= 0; i--) {
          const entry = timeline[i];
          const light = entry.assignments.get(exact) || entry.assignments.get(whole);
          if (!light) continue;
          previous = evaluate(entry, light, location, Math.max(0, entry.duration - 0.001));
          break;
        }
      }
      return blend(previous, current.frame, current.progress, current.priority, colorMix);
    };
  }
  function blend(from, to, amount, priority, colorMix) {
    const eased = amount * amount * (3 - 2 * amount);
    return {
      rgb: colorMix(from.rgb, to.rgb, eased).map(Math.round),
      brightness: Math.round(from.brightness + (to.brightness - from.brightness) * eased),
      priority,
    };
  }
  return {
    motions,
    limits,
    defaults,
    assignment,
    gradient,
    layout,
    roundTime,
    duration,
    delayFor,
    clipLink,
    clipTrack,
    normalize,
    compile,
  };
});
