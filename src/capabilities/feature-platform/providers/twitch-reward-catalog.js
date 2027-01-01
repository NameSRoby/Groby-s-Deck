/** Cache the Twitch reward catalog and refresh reads overtaken by a reward change. */
const TTL_MS = 30 * 1000;

module.exports = function createRewardCatalog({ fetchRewards, getManagedRewards, now }) {
  let rewards = [];
  let expiresAt = 0;
  let inFlight = null;

  function clearRewardCatalog() {
    rewards = [];
    expiresAt = 0;
    inFlight = null;
  }

  const snapshot = (cached) => ({
    ok: true,
    rewards: rewards.map((row) => ({ ...row })),
    events: [],
    cached,
  });

  async function listRewards({ force } = {}) {
    if (force !== true && expiresAt > now()) return snapshot(true);
    if (inFlight) return inFlight;
    const read = (async () => {
      const result = await fetchRewards();
      if (inFlight !== read) return listRewards();
      if (!result?.ok) return result;
      const purposes = new Map(
        Object.values(getManagedRewards() || {}).map((row) => [row.rewardId, row.purpose]),
      );
      rewards = result.rewards.slice(0, 50).map((row) => ({
        ...row,
        managedPurpose: purposes.get(row.id) || "",
      }));
      expiresAt = now() + TTL_MS;
      return snapshot(false);
    })().finally(() => {
      if (inFlight === read) inFlight = null;
    });
    inFlight = read;
    return read;
  }

  return { clearRewardCatalog, listRewards };
};
