const assert = require("node:assert/strict");
const test = require("node:test");
const createHue = require("../src/adapters/brands/hue-device-effects");
const createGovee = require("../src/adapters/brands/govee-device-effects");
const createWled = require("../src/adapters/brands/wled-lan.adapter");
const createOutput = require("../src/domains/fixtures/fixture-output-runtime");
const createDeviceEffects = require("../src/domains/fixtures/device-light-effects.service");
const patterns = require("../public/core/light-effect-patterns");

test("Hue only lists the selected lamp's effects and addresses that lamp", async () => {
  const id = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
  const writes = [];
  const hue = createHue({
    connection: () => ({ host: "bridge.local", key: "fake-key" }),
    axios: {
      get: async () => ({
        data: {
          data: [
            {
              id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
              id_v1: "/lights/2",
              effects: { effect_values: ["prism"] },
            },
            {
              id,
              id_v1: "/lights/3",
              effects_v2: { action: { effect_values: ["no_effect", "underwater"] } },
            },
          ],
        },
      }),
      put: async (url, body) => {
        writes.push({ url, body });
        return { data: { errors: [], data: [{ rid: id }] } };
      },
    },
  });
  const fixture = { lightId: 3 };
  const { effects } = await hue.listNativeEffects(fixture);
  assert.deepEqual(
    effects.map(({ name }) => name),
    ["Underwater"],
  );
  const result = await hue.startNativeEffect(fixture, effects[0].value, {
    speed: 40,
    brightness: 70,
  });
  assert.equal(result.sent, 1);
  assert.match(writes[0].url, new RegExp(id + "$"));
  assert.deepEqual(writes[0].body.effects_v2.action, {
    effect: "underwater",
    parameters: { speed: 0.4 },
  });
});

test("Govee only sends a selected fixture's reported scene ID through its official API", async () => {
  const value = { id: 3858, paramId: 4285 };
  const calls = [];
  const govee = createGovee({
    apiKey: "test-key",
    fetchJson: async (url, options) => {
      const { payload } = JSON.parse(options.body);
      calls.push({ url, payload, headers: options.headers });
      return {
        ok: true,
        json: async () => ({
          code: 200,
          payload: url.endsWith("/scenes")
            ? {
                ...payload,
                capabilities: [
                  {
                    type: "devices.capabilities.dynamic_scene",
                    instance: "lightScene",
                    parameters: { options: [{ name: "Rainbow", value }] },
                  },
                ],
              }
            : { capability: { ...payload.capability, state: { status: "success" } } },
        }),
      };
    },
  });
  assert.equal(
    (await govee.listNativeEffects({ ip: "192.0.2.2" })).error,
    "native_govee_discovery_required",
  );
  const fixture = { extras: { sku: "H6057", device: "2F:56:C1:9A:7C:E8:5B:19" } };
  const { effects } = await govee.listNativeEffects(fixture);
  assert.deepEqual(effects, [{ name: "Rainbow", value }]);
  assert.equal((await govee.startNativeEffect(fixture, effects[0].value)).sent, 1);
  assert.deepEqual(calls[1].payload.capability.value, value);
  assert.equal(calls[1].headers["Govee-API-Key"], "test-key");
  assert.equal(calls.length, 2);
});

test("WLED starts a firmware effect without entering UDP realtime mode", async () => {
  const writes = [];
  const wled = createWled({
    createSocket() {
      assert.fail("Native effect should not stream frames");
    },
    fetchJson: async (url, options) => {
      if (options.body) writes.push(JSON.parse(options.body));
      const result = options.body
        ? { success: true }
        : url.endsWith("/eff")
          ? ["Solid", "Fire 2012", "RSVD"]
          : { mainseg: 2 };
      return { ok: true, json: async () => result };
    },
  });
  const fixture = { ip: "127.0.0.1" };
  const { effects } = await wled.listNativeEffects(fixture);
  assert.deepEqual(
    effects.map(({ name }) => name),
    ["Fire 2012"],
  );
  assert.equal(
    (await wled.startNativeEffect(fixture, effects[0].value, { speed: 44, brightness: 70 })).sent,
    1,
  );
  wled.shutdown();
  assert.deepEqual(
    writes.map(({ seg }) => seg),
    [{ id: 2, fx: 1, sx: 112, frz: false }],
  );
});

test("palette fades keep vivid color through the midpoint and preserve intentionally pale endpoints", () => {
  assert.deepEqual(patterns.mixColor([255, 0, 0], [0, 255, 0], 0.5).map(Math.round), [255, 255, 0]);
  const white = [255, 255, 255],
    blue = [0, 0, 255];
  assert.deepEqual(patterns.mixColor(white, blue, 0), white);
  assert.deepEqual(patterns.mixColor(white, blue, 1), blue);
  assert.deepEqual(patterns.mixColor([0, 0, 0], blue, 0.5).map(Math.round), [0, 0, 128]);
});

test("native catalogs survive fixture renames, honor output limits and reject replacement hardware", async () => {
  let fixture = { id: "strip", brand: "wiz", name: "Lamp", ip: "192.0.2.1" };
  let refresh;
  const control = [];
  const listFixtures = () => [structuredClone(fixture)];
  const output = createOutput({
    fixtureRegistry: {
      listConfigured: listFixtures,
      subscribe(update) {
        refresh = update;
        return () => {};
      },
    },
    adapters: {
      wiz: {
        sendState: async () => ({ sent: 1, failed: 0 }),
        listNativeEffects: async () => ({
          effects: [{ name: "Ocean", value: 1, brightness: true }],
        }),
        startNativeEffect: async (target, value, controls) => {
          control.push({ name: target.name, value, ...controls });
          return { sent: 1, failed: 0 };
        },
      },
    },
  });
  const service = createDeviceEffects({
    listFixtures,
    adapters: output.adapters,
    brightnessLimit: () => 40,
  });
  const { catalogId } = await service.list({ fixtureId: fixture.id });
  const request = { fixtureId: fixture.id, catalogId, id: 0, speed: 30, brightness: 70 };
  fixture = { ...fixture, name: "Renamed lamp" };
  refresh();
  await service.play(request);
  assert.deepEqual(control, [{ name: "Renamed lamp", value: 1, speed: 30, brightness: 40 }]);
  fixture = { ...fixture, ip: "192.0.2.2" };
  refresh();
  await assert.rejects(service.play(request), { code: "led_native_refresh" });
  await output.shutdown();
});
