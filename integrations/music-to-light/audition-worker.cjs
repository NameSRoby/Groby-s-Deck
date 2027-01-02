// Isolate CPU-heavy preview from capture deadlines. Workers receive only synthetic
// options and the response limits, never bindings, capture identities or grants.
const { isMainThread, Worker, workerData, parentPort } = require("node:worker_threads");
if (!isMainThread) {
  const base = require("./mapping-settings.cjs").settings({
    ...require("./profiles/accepted-color-led-v1.json"),
    ...workerData.settings,
  });
  parentPort.postMessage(require("./audition.cjs")(workerData.input, base));
} else {
  module.exports = function createAudition() {
    let busy = false;
    return async (input, design) => {
      if (busy) throw Error("music_audition_busy");
      const { outputHz, minimumBrightness, maximumBrightness, floorDb, ceilingDb } = design;
      const art = require("./portable-look.cjs").art(design);
      const worker = new Worker(__filename, {
        workerData: {
          input,
          settings: { ...art, outputHz, minimumBrightness, maximumBrightness, floorDb, ceilingDb },
        },
      });
      busy = true;
      try {
        return await new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(Error("music_audition_timeout")), 5000);
          worker.once("message", resolve);
          worker.once("error", reject);
          worker.once("exit", () => {
            clearTimeout(timeout);
            reject(Error("music_audition_closed"));
          });
        });
      } finally {
        busy = false;
        await worker.terminate();
      }
    };
  };
}
