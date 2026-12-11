const test = require("node:test"),
  assert = require("node:assert/strict");
const create = require("../src/adapters/brands/hue-entertainment-ownership");
function setup(runtime = {}) {
  const stopped = [],
    started = [];
  const scope = create({
    hueEntertainment: {
      ensureSession: async (f) => {
        started.push(f.id);
        return { ok: true, session: { channels: [{ lights: [String(f.lightId)] }] } };
      },
      stopConfig: async (f) => {
        stopped.push(f.id);
      },
      ...runtime,
    },
    dryRun: false,
    forceHttp: () => false,
    getMode: () => "auto",
    fixtureSupportsHueEntertainment: () => true,
  });
  const fixture = (id, bridgeIp = "192.0.2.1") => ({
    id,
    brand: "hue",
    bridgeIp,
    lightId: 7,
    clientKey: "ab".repeat(16),
    entertainmentAreaId: "3",
  });
  return { scope, fixture, stopped, started };
}
test("Entertainment owners isolate bridges and refuse overlapping bridge claims", async () => {
  const { scope, fixture, stopped, started } = setup();
  assert.deepEqual((await scope.prepareEntertainment([fixture("a")], "first")).activeIds, ["a"]);
  assert.equal(
    (await scope.prepareEntertainment([{ ...fixture("b"), entertainmentAreaId: "4" }], "second"))
      .error,
    "hue_entertainment_bridge_busy",
  );
  assert.deepEqual(stopped, []);
  assert.equal((await scope.prepareEntertainment([fixture("c", "192.0.2.2")], "third")).ok, true);
  await scope.stopEntertainment("third");
  assert.deepEqual(stopped, ["c"]);
  assert.deepEqual(started, ["a", "c"]);
  await scope.stopEntertainment("first");
  assert.deepEqual(stopped, ["c", "a"]);
});
test("compatible local programs can hand off the same Entertainment stream without stopping it", async () => {
  const { scope, fixture, stopped } = setup();
  await scope.prepareEntertainment([fixture("a")], "effect");
  assert.deepEqual((await scope.prepareEntertainment([fixture("b")], "music")).activeIds, ["b"]);
  await scope.stopEntertainment("effect");
  assert.deepEqual(stopped, []);
  await scope.stopEntertainment("music");
  assert.deepEqual(stopped, ["a"]);
});

test("expired local ownership does not report a busy bridge to a new program", async () => {
  const { scope, fixture, stopped } = setup({ hasSession: () => false });
  await scope.prepareEntertainment([fixture("a")], "previous");
  const newArea = { ...fixture("b"), entertainmentAreaId: "4" };
  assert.deepEqual((await scope.prepareEntertainment([newArea], "next")).activeIds, ["b"]);
  await scope.stopEntertainment("previous");
  assert.deepEqual(stopped, []);
  await scope.stopEntertainment("next");
  assert.deepEqual(stopped, ["b"]);
});

test("contention on one bridge leaves another bridge available", async () => {
  const { scope, fixture } = setup();
  await scope.prepareEntertainment([fixture("a")], "previous");
  const result = await scope.prepareEntertainment(
    [{ ...fixture("busy"), entertainmentAreaId: "4" }, fixture("free", "192.0.2.2")],
    "mixed",
  );
  assert.deepEqual(result.activeIds, ["free"]);
  assert.deepEqual(result.failures, [
    { error: "hue_entertainment_bridge_busy", fixtureIds: ["busy"] },
  ]);
});
test("reusing an owner drains its previous stream before a replacement selection", async () => {
  const { scope, fixture, stopped } = setup();
  await scope.prepareEntertainment([fixture("a")], "owner");
  await scope.prepareEntertainment([fixture("b", "192.0.2.2")], "owner");
  assert.deepEqual(stopped, ["a"]);
  await scope.stopEntertainment("owner");
  assert.deepEqual(stopped, ["a", "b"]);
});
