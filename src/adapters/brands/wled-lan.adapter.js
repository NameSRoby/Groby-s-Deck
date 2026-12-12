const dgram = require("node:dgram");
const { isIP } = require("node:net");
const { maxStripUnits } = require("../../../public/core/room-animation-model");

const port = 21324;
const failed = { sent: 0, failed: 1 };
const sent = { sent: 1, failed: 0 };

function localAddress(ip) {
  if (isIP(ip) !== 4) return false;
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function rgbPacket(zones) {
  const count = zones.reduce((sum, { width }) => sum + width, 0);
  const packet = Buffer.alloc(2 + count * 3);
  packet[0] = 2; // WLED DRGB, one full strip per datagram.
  packet[1] = 2; // Leave realtime mode if the app stops sending.
  let offset = 2;
  for (const { r, g, b, dimming, width } of zones) {
    const red = Math.round((r * dimming) / 100);
    const green = Math.round((g * dimming) / 100);
    const blue = Math.round((b * dimming) / 100);
    for (let index = 0; index < width; index++) {
      packet[offset++] = red;
      packet[offset++] = green;
      packet[offset++] = blue;
    }
  }
  return packet;
}

module.exports = function createWledLanAdapter({
  dryRun,
  fetchJson = fetch,
  createSocket = dgram.createSocket,
} = {}) {
  const streaming = new Set();
  const controllers = new Map();
  const controller = (ip) => {
    if (!controllers.has(ip)) {
      if (controllers.size >= 256) controllers.delete(controllers.keys().next().value);
      controllers.set(ip, {});
    }
    return controllers.get(ip);
  };
  let socket;
  async function json(fixture, path, body, timeout = 1000) {
    if (!localAddress(fixture.ip)) return null;
    try {
      const response = await fetchJson(`http://${fixture.ip}/json/${path}`, {
        redirect: "error",
        signal: AbortSignal.timeout(timeout),
        ...(body && {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
      });
      if (!response.ok) return null;
      return await response.json();
    } catch {
      return null;
    }
  }
  async function probeAddressable(fixture) {
    const info = await json(fixture, "info");
    const count = info?.leds?.count;
    if (typeof info?.ver !== "string" || !Number.isInteger(count) || count < 1) return null;
    const data = controller(fixture.ip);
    data.port =
      Number.isInteger(info.udpport) && info.udpport >= 1 && info.udpport <= 65535
        ? info.udpport
        : port;
    return {
      kind: "pixel",
      units: count <= maxStripUnits ? count : 0,
      reachable: true,
      ...(count > maxStripUnits && { overLimit: count }),
    };
  }
  async function readState(fixture) {
    const state = await json(fixture, "state");
    const segment = state?.seg?.find((row) => row.id === (state.mainseg ?? 0));
    const color = segment?.col?.[0];
    if (
      typeof state?.on !== "boolean" ||
      !Number.isInteger(state.bri) ||
      state.bri < 0 ||
      state.bri > 255 ||
      !Array.isArray(color) ||
      !color
        .slice(0, 3)
        .every((channel) => Number.isInteger(channel) && channel >= 0 && channel <= 255) ||
      color.length < 3
    )
      return { ok: false };
    const [r, g, b] = color;
    const record = controller(fixture.ip);
    record.restore = {
      on: state.on,
      bri: state.bri,
      seg: {
        id: segment.id,
        col: [color],
        fx: segment.fx,
        sx: segment.sx,
        ix: segment.ix,
        frz: segment.frz,
      },
      transition: 0,
      udpn: { nn: true },
    };
    record.nativeChanged = false;
    return {
      ok: true,
      state: {
        on: state.on,
        bri: (state.bri / 255) * 254,
        r,
        g,
        b,
        ...(Number.isInteger(segment.fx) &&
          segment.fx >= 0 &&
          segment.fx <= 255 && { sceneId: segment.fx }),
      },
    };
  }
  async function sendState([fixture], state) {
    if (!fixture || !localAddress(fixture.ip)) return failed;
    if (dryRun) return { ...sent, dryRun: true };
    const record = controller(fixture.ip);
    if (state.__addressable) {
      socket ||= createSocket("udp4");
      socket.unref?.();
      await new Promise((resolve, reject) =>
        socket.send(rgbPacket(state.__addressable), record.port ?? port, fixture.ip, (error) =>
          error ? reject(error) : resolve(),
        ),
      );
      streaming.add(fixture.ip);
      return sent;
    }
    const hasColor = [state.r, state.g, state.b].every(Number.isFinite);
    const level = Number.isFinite(state.bri) ? state.bri / 254 : state.dimming / 100;
    const body = {
      ...(typeof state.on === "boolean" && { on: state.on }),
      ...(Number.isFinite(level) && { bri: Math.max(1, Math.round(255 * level)) }),
      ...((hasColor || Number.isInteger(state.sceneId)) && {
        seg: {
          id: state.segmentId ?? record.restore?.seg.id ?? 0,
          ...(hasColor && { col: [[state.r, state.g, state.b]] }),
          fx: state.sceneId ?? 0,
          ...(Number.isInteger(state.speed) && { sx: state.speed }),
          ...(state.sceneId > 0 && { frz: false }),
        },
      }),
      transition: 0,
      udpn: { nn: true },
      ...(streaming.has(fixture.ip) && { live: false }),
    };
    record.nativeChanged = true;
    if (!(await json(fixture, "state", body, state.segmentId === undefined ? 1000 : 800))?.success)
      return failed;
    streaming.delete(fixture.ip);
    return sent;
  }
  async function listNativeEffects(fixture) {
    const names = await json(fixture, "eff");
    if (!Array.isArray(names)) return { error: "native_device_unavailable" };
    return {
      effects: names
        .slice(0, 256)
        .flatMap((name, value) =>
          value > 0 && typeof name === "string" && name.trim() && !/^RSVD/i.test(name)
            ? [{ name: name.trim().slice(0, 100), value, speed: true, brightness: true }]
            : [],
        ),
    };
  }
  async function startNativeEffect(fixture, sceneId, { speed, brightness }) {
    if (dryRun) return { ...sent, dryRun: true };
    const state = await json(fixture, "state", undefined, 800);
    if (!Number.isInteger(state?.mainseg)) return failed;
    return sendState([fixture], {
      on: true,
      dimming: brightness,
      sceneId,
      speed: Math.round(speed * 2.55),
      segmentId: state.mainseg,
    });
  }
  async function restoreState([fixture]) {
    if (dryRun) return { ...sent, dryRun: true };
    const record = controller(fixture.ip);
    const live = streaming.has(fixture.ip);
    if (!live && !record.nativeChanged) return sent;
    const body = record.nativeChanged
      ? { ...record.restore, ...(live && { live: false }) }
      : { live: false };
    if (!(await json(fixture, "state", body))?.success) return failed;
    streaming.delete(fixture.ip);
    record.nativeChanged = false;
    return sent;
  }
  return {
    listNativeEffects,
    startNativeEffect,
    probeAddressable,
    readState,
    sendState,
    restoreState,
    shutdown() {
      socket?.close();
    },
  };
};
