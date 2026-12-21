// [TITLE] Test Module: test/wiz-bridge.adapter.test.js
// [TITLE] Purpose: verify WiZ adapter send and optional discovery contracts

const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");

const createWizBridgeAdapter = require("../src/adapters/brands/wiz-bridge.adapter");

test("WiZ effect baselines preserve protocol power, white temperature and native scenes", () => {
  const normalize = require("../src/adapters/brands/wiz-light-state");
  assert.deepEqual(normalize({ state: false, dimming: 42, temp: 2700 }), {
    on: false,
    dimming: 42,
    temp: 2700,
  });
  assert.deepEqual(normalize({ state: true, sceneId: 9, speed: 80, dimming: 55 }), {
    on: true,
    dimming: 55,
    sceneId: 9,
    speed: 80,
  });
  assert.deepEqual(normalize({ state: true, r: 12, g: 34, b: 56, temp: 0 }), {
    on: true,
    r: 12,
    g: 34,
    b: 56,
  });
  assert.equal(normalize({ dimming: 50 }), null, "missing power cannot invent an on state");
});

test("wiz adapter sendState reports dry-run and send counts", () => {
  const adapter = createWizBridgeAdapter({
    dryRun: true,
  });
  const result = adapter.sendState([{ id: "wiz-1" }, { id: "wiz-2" }], {
    r: 10,
    g: 20,
    b: 30,
  });
  assert.equal(result.sent, 2);
  assert.equal(result.failed, 0);
  assert.equal(result.dryRun, true);
});

test("WiZ native restoration includes off-bulb mode and measured low brightness", () => {
  const adapter = createWizBridgeAdapter({ dryRun: true });
  const state = require("../src/adapters/brands/wiz-light-state")({
    state: false,
    dimming: 3,
    temp: 2700,
  });
  assert.equal(state.dimming, 3);
  const restored = adapter.restoreState([{ id: "off" }], state);
  assert.deepEqual(restored.command.params, { state: false, dimming: 3, temp: 2700 });
  assert.equal(Object.hasOwn(restored.command.params, "__restoreNative"), false);
  assert.deepEqual(
    adapter.restoreState([{ id: "scene" }], { on: false, dimming: 42, sceneId: 9, speed: 80 })
      .command.params,
    { state: false, dimming: 42, sceneId: 9, speed: 80 },
  );
});

test("wiz adapter sendState emits UDP setPilot payload when dry-run is disabled", () => {
  class FakeSocket extends EventEmitter {
    bind(_port, handler) {
      this.bound = true;
      handler();
    }
    setBroadcast(flag) {
      this.broadcast = Boolean(flag);
    }
    send(payload, port, host) {
      this.sends = this.sends || [];
      this.sends.push({
        payload: String(payload || ""),
        port: Number(port || 0),
        host: String(host || ""),
      });
    }
  }

  const fakeSocket = new FakeSocket();
  const adapter = createWizBridgeAdapter({
    dryRun: false,
    dgramRef: {
      createSocket() {
        return fakeSocket;
      },
    },
    setTimeout(handler) {
      handler();
      return { unref() {} };
    },
  });

  const result = adapter.sendState([{ id: "wiz-1", ip: "192.168.1.77" }], {
    on: true,
    r: 12,
    g: 34,
    b: 56,
    dimming: 45,
  });

  assert.equal(result.sent, 1);
  assert.equal(result.failed, 0);
  assert.equal(result.dryRun, false);
  assert.deepEqual(result.command, {
    method: "setPilot",
    params: { state: true, dimming: 45, r: 12, g: 34, b: 56 },
  });
  assert.equal(Array.isArray(fakeSocket.sends), true);
  assert.equal(fakeSocket.sends.length >= 1, true);
  assert.equal(fakeSocket.sends[0].host, "192.168.1.77");
  assert.equal(fakeSocket.sends[0].port, 38899);

  const payload = JSON.parse(fakeSocket.sends[0].payload);
  assert.equal(payload.method, "setPilot");
  assert.equal(payload.params.state, true);
  assert.equal(payload.params.dimming, 45);
  assert.equal(payload.params.r, 12);
  assert.equal(payload.params.g, 34);
  assert.equal(payload.params.b, 56);

  const telemetry = adapter.getTelemetry();
  assert.equal(telemetry.ok, true);
  assert.equal(telemetry.sent, 1);
  assert.equal(telemetry.failed, 0);
  assert.equal(telemetry.socket.created, true);
  assert.equal(telemetry.lastState.dimming, 45);
  assert.equal(telemetry.lastState.r, 12);
  assert.equal(telemetry.lastState.g, 34);
  assert.equal(telemetry.lastState.b, 56);
});

test("wiz adapter sendState reports failure for invalid target ip", () => {
  let createSocketCalls = 0;
  const adapter = createWizBridgeAdapter({
    dryRun: false,
    dgramRef: {
      createSocket() {
        createSocketCalls += 1;
        return new EventEmitter();
      },
    },
  });

  const result = adapter.sendState([{ id: "wiz-1", ip: "not-an-ip" }], {
    on: true,
    r: 1,
    g: 2,
    b: 3,
    dimming: 40,
  });

  assert.equal(result.sent, 0);
  assert.equal(result.failed, 1);
  assert.equal(result.dryRun, false);
  assert.equal(createSocketCalls, 0);
});

test("wiz adapter cancels stale repeat packets per fixture IP", () => {
  class FakeSocket extends EventEmitter {
    bind(_port, handler) {
      handler();
    }
    setBroadcast(_flag) {}
    send(payload, _port, host) {
      this.sends = this.sends || [];
      this.sends.push({
        payload: String(payload || ""),
        host: String(host || ""),
      });
    }
  }

  const fakeSocket = new FakeSocket();
  const timers = [];
  const canceled = new Set();
  let timerSeq = 0;
  const adapter = createWizBridgeAdapter({
    dryRun: false,
    dgramRef: {
      createSocket() {
        return fakeSocket;
      },
    },
    setTimeout(handler) {
      const token = {
        id: ++timerSeq,
        run: handler,
        unref() {},
      };
      timers.push(token);
      return token;
    },
    clearTimeout(token) {
      if (token && typeof token.id === "number") {
        canceled.add(token.id);
      }
    },
  });

  adapter.sendState([{ id: "wiz-1", ip: "192.168.1.50" }], {
    on: true,
    r: 10,
    g: 20,
    b: 30,
    dimming: 25,
  });
  adapter.sendState([{ id: "wiz-1", ip: "192.168.1.50" }], {
    on: true,
    r: 40,
    g: 50,
    b: 60,
    dimming: 65,
  });

  for (const timer of timers) {
    if (canceled.has(timer.id)) continue;
    timer.run();
  }

  const sends = Array.isArray(fakeSocket.sends) ? fakeSocket.sends : [];
  assert.equal(sends.length, 3);
  const payloads = sends.map((item) => JSON.parse(item.payload));
  const firstStateCount = payloads.filter(
    (item) => item.params.r === 10 && item.params.dimming === 25,
  ).length;
  const secondStateCount = payloads.filter(
    (item) => item.params.r === 40 && item.params.dimming === 65,
  ).length;
  assert.equal(firstStateCount, 1);
  assert.equal(secondStateCount, 2);
});

test("wiz adapter reconciles removed fixtures and closes owned transport resources", () => {
  class FakeSocket extends EventEmitter {
    bind(_port, handler) {
      handler();
    }
    setBroadcast() {}
    send() {}
    close() {
      this.closed = true;
    }
  }
  const socket = new FakeSocket(),
    timers = [],
    canceled = [];
  const adapter = createWizBridgeAdapter({
    dryRun: false,
    dgramRef: { createSocket: () => socket },
    setTimeout(handler) {
      const timer = { handler, unref() {} };
      timers.push(timer);
      return timer;
    },
    clearTimeout(timer) {
      canceled.push(timer);
    },
  });
  adapter.sendState([{ id: "wiz-1", brand: "wiz", ip: "192.168.1.50" }], {
    r: 1,
    g: 2,
    b: 3,
  });
  assert.equal(adapter.getTelemetry().resources.targetEntries, 1);
  assert.equal(adapter.getTelemetry().resources.timerTargetEntries, 1);
  assert.deepEqual(adapter.reconcileFixtures([]), {
    ok: true,
    removed: 1,
    retained: 0,
  });
  assert.equal(adapter.getTelemetry().resources.targetEntries, 0);
  assert.equal(adapter.getTelemetry().resources.timerTargetEntries, 0);
  assert.equal(canceled.length, 1);
  assert.equal(adapter.shutdown().ok, true);
  assert.equal(socket.closed, true);
});

test("wiz adapter discoverDevices collects unique device rows from UDP responses", async () => {
  class FakeSocket extends EventEmitter {
    bind(_port, handler) {
      this.bound = true;
      handler();
    }
    setBroadcast(flag) {
      this.broadcast = Boolean(flag);
    }
    send(_payload, _port, _host) {
      this.emit(
        "message",
        Buffer.from(
          JSON.stringify({
            result: {
              mac: "aa:bb",
              moduleName: "wiz-bulb",
              roomId: 3,
              roomName: "Desk",
            },
          }),
        ),
        { address: "192.168.1.90" },
      );
      this.emit(
        "message",
        Buffer.from(
          JSON.stringify({
            result: {
              state: true,
            },
          }),
        ),
        { address: "192.168.1.90" },
      );
      this.emit(
        "message",
        Buffer.from(
          JSON.stringify({
            result: {
              mac: "cc:dd",
              moduleName: "wiz-strip",
              roomId: 5,
              roomName: "Wall",
            },
          }),
        ),
        { address: "192.168.1.91" },
      );
    }
    close() {
      this.closed = true;
    }
  }

  const fakeSocket = new FakeSocket();
  const adapter = createWizBridgeAdapter({
    dgramRef: {
      createSocket() {
        return fakeSocket;
      },
    },
    osRef: {
      networkInterfaces() {
        return {};
      },
    },
    setTimeout(handler) {
      handler();
      return { unref() {} };
    },
  });

  const discovered = await adapter.discoverDevices({
    timeoutMs: 10,
  });
  assert.equal(discovered.ok, true);
  assert.equal(Array.isArray(discovered.devices), true);
  assert.equal(discovered.devices.length, 2);
  assert.equal(discovered.devices[0].ip, "192.168.1.90");
  assert.equal(discovered.devices[1].ip, "192.168.1.91");
});

test("WiZ discovery collects staggered replies and stops sending at the deadline", async () => {
  const socket = new EventEmitter(),
    timers = new Map(),
    sent = [];
  socket.bind = (_, ready) => ready();
  socket.setBroadcast = () => {};
  socket.close = () => {
    socket.closed = true;
  };
  socket.send = (payload, port) => {
    assert.ok(!socket.closed);
    const { method } = JSON.parse(payload);
    sent.push(method);
    if (![1, 2, 4, 6].includes(sent.length)) return;
    const id = sent.length === 4 ? 2 : Math.min(sent.length, 3);
    const result = { mac: "00112233440" + id };
    if (method === "getSystemConfig") result.moduleName = "same-model";
    socket.emit("message", Buffer.from(JSON.stringify({ method, result })), {
      address: "192.168.1." + id,
      port,
    });
  };
  const adapter = createWizBridgeAdapter({
    dgramRef: { createSocket: () => socket },
    osRef: { networkInterfaces: () => ({}) },
    setTimeout(fn, ms) {
      timers.set(ms, fn);
      return ms;
    },
    clearTimeout(ms) {
      timers.delete(ms);
    },
  });
  const scan = adapter.discoverDevices();
  assert.deepEqual(sent, ["getSystemConfig"]);
  for (const [ms, fn] of [...timers].sort(([a], [b]) => a - b)) {
    assert.ok(ms <= 3200);
    fn();
  }
  const result = await scan;
  assert.equal(result.devices.length, 3);
  assert.deepEqual(
    result.devices.map((row) => row.moduleName),
    Array(3).fill("same-model"),
  );
  assert.equal(timers.size, 0);
  assert.equal(socket.closed, true);
});

test("WiZ discovery keeps a working interface when other routes reject sends", async () => {
  const socket = new EventEmitter(),
    attempts = [];
  socket.bind = (_, ready) => ready();
  socket.setBroadcast = () => {};
  socket.close = () => {
    socket.closed = true;
  };
  socket.send = (payload, port, host, done) => {
    attempts.push({ host, port });
    if (host === "255.255.255.255") throw Error("unavailable");
    if (host !== "10.12.19.255") return done(Error("unreachable"));
    done(null);
    socket.emit(
      "message",
      Buffer.from(
        JSON.stringify({
          method: JSON.parse(payload).method,
          result: { moduleName: "test-light" },
        }),
      ),
      { address: "10.12.18.25", port },
    );
  };
  const adapter = createWizBridgeAdapter({
    port: 45678,
    dgramRef: { createSocket: () => socket },
    osRef: {
      networkInterfaces: () => ({
        tunnel: [
          { family: "IPv4", internal: false, address: "10.23.1.1", netmask: "255.255.255.255" },
        ],
        offline: [
          { family: "IPv4", internal: false, address: "172.16.6.1", netmask: "255.255.255.0" },
        ],
        lan: [{ family: 4, internal: false, address: "10.12.18.9", netmask: "255.255.252.0" }],
      }),
    },
    setTimeout(fn) {
      fn();
    },
  });
  const result = await adapter.discoverDevices();
  assert.equal(result.ok, true);
  assert.deepEqual(
    result.devices.map((d) => d.ip),
    ["10.12.18.25"],
  );
  assert.equal(socket.closed, true);
  assert.deepEqual(
    [...new Set(attempts.map((r) => r.host))],
    ["255.255.255.255", "172.16.6.255", "10.12.19.255"],
  );
  assert.ok(attempts.every((r) => r.port === 45678));
});

test("WiZ distinguishes a failed network from an empty scan and closes the socket", async () => {
  for (const failure of ["bind", "sends", "none"]) {
    const socket = new EventEmitter();
    socket.bind = (_, ready) => {
      if (failure === "bind") throw Error("bind");
      ready();
    };
    socket.setBroadcast = () => {};
    socket.send = (_payload, _port, _host, done) =>
      done(failure === "sends" ? Error("no route") : null);
    socket.close = () => {
      socket.closed = true;
    };
    const adapter = createWizBridgeAdapter({
      dgramRef: { createSocket: () => socket },
      osRef: {
        networkInterfaces() {
          throw Error("network change");
        },
      },
      setTimeout(fn) {
        fn();
      },
    });
    const result = await adapter.discoverDevices();
    assert.equal(result.ok, failure === "none");
    assert.deepEqual(result.devices, []);
    if (!result.ok) assert.equal(result.error, "wiz_discovery_failed");
    assert.equal(socket.closed, true);
  }
});

test("wiz adapter discoverDevices returns transport-unavailable when UDP factory missing", async () => {
  const adapter = createWizBridgeAdapter({
    dgramRef: {},
  });
  const discovered = await adapter.discoverDevices();
  assert.equal(discovered.ok, false);
  assert.equal(discovered.error, "wiz_discovery_transport_unavailable");
});

test("wiz adapter retries a dropped probe and waits for a response from the requested device", async () => {
  const pending = new Map();
  let sends = 0;
  class FakeSocket extends EventEmitter {
    bind(_port, handler) {
      handler();
    }
    send(payload, port, host) {
      assert.equal(JSON.parse(String(payload)).method, "getPilot");
      assert.equal(port, 38899);
      if (++sends === 1) return;
      this.emit(
        "message",
        Buffer.from(
          JSON.stringify({
            method: "getPilot",
            result: { state: true, r: 20, g: 30, b: 40, dimming: 55 },
          }),
        ),
        { address: host },
      );
    }
    close() {
      this.closed = true;
    }
  }
  const socket = new FakeSocket();
  const adapter = createWizBridgeAdapter({
    dryRun: false,
    dgramRef: { createSocket: () => socket },
    setTimeout(fn, ms) {
      pending.set(ms, fn);
      return ms;
    },
    clearTimeout(ms) {
      pending.delete(ms);
    },
  });
  const probing = adapter.probeDevice({ ip: "192.168.1.90" });
  pending.get(250)();
  const result = await probing;
  assert.equal(result.ok, true);
  assert.equal(result.reachable, true);
  assert.equal(result.state.dimming, 55);
  assert.equal(socket.closed, true);
  assert.equal(sends, 2);
  assert.equal(pending.size, 0);
});
