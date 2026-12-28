/** Never expose a playback lease in public status or renew an expired owner. */
module.exports = function combinedLease(current, now) {
  function ownsPlayback(driverId, leaseId) {
    const row = current();
    return Boolean(
      row?.combined &&
      row.driverId === driverId &&
      row.leaseId === leaseId &&
      row.leaseExpiresAt > Number(now()),
    );
  }
  function renewCombined(driverId, leaseId) {
    if (!ownsPlayback(driverId, leaseId)) return false;
    current().leaseExpiresAt = Number(now()) + 60000;
    return true;
  }
  return { ownsPlayback, renewCombined };
};
