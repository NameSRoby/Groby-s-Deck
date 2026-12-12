module.exports = (policy, fault) => {
  const orders = new Map();
  let sequence = 0;
  const usesLatest = () => policy() === "latest";
  const remember = (id, order) => {
    if (orders.size >= 512 && !orders.has(id)) orders.delete(orders.keys().next().value);
    orders.set(id, order);
  };
  return {
    usesLatest,
    begin: () => (usesLatest() ? ++sequence : undefined),
    claim(id, order, passive, occupied) {
      if (passive && occupied) throw fault("fixture_playback_superseded");
      if (!Number.isSafeInteger(order) || !usesLatest()) return false;
      if (order < (orders.get(id) || 0)) throw fault("fixture_playback_superseded");
      remember(id, order);
      return true;
    },
    fence(id) {
      if (usesLatest()) remember(id, ++sequence);
    },
  };
};
