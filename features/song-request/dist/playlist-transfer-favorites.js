/** Add-only set membership. After interruption only explicit Resume can repeat a batch. */
const plan = require("./playlist-transfer-plan");
module.exports = ({ provider, save }) => {
  const cache = new WeakMap();
  return {
    async step(job, rows) {
      if (!cache.has(job)) cache.set(job, plan(rows, job, false)[0]);
      const group = cache.get(job);
      if (
        !job.targetLocked ||
        !Number.isSafeInteger(job.written) ||
        job.written < 0 ||
        job.written >= group.ids.length
      )
        throw Error("transfer_review_required");
      const ids = group.ids.slice(job.written, job.written + 20);
      const result = await provider({
        action: "save_favorites",
        ids,
        key: job.id + "-" + job.written,
      });
      if (!result.ok || result.count !== ids.length)
        throw Error(result.error || "transfer_favorites_unconfirmed");
      job.written += ids.length;
      if (job.written === group.ids.length) {
        job.state = "complete";
        job.verified = true;
      }
      await save();
    },
  };
};
