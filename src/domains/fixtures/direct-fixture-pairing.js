/** Pair direct LAN lights by hardware identity where available, with an explicit replacement path. */
const adapters = {
  wiz: {
    identity: (device) => {
      const mac = String(device.mac || "")
        .replace(/[:-]/g, "")
        .toUpperCase();
      return /^[A-F0-9]{12}$/.test(mac) && !/^(?:0{12}|F{12})$/.test(mac) ? mac : "";
    },
    extras: ({ moduleName }) => ({ moduleName }),
  },
  govee: {
    identity: (device) =>
      String(device.device || "")
        .trim()
        .toUpperCase()
        .slice(0, 128),
    extras: ({ device, sku }) => ({ device, sku, support: "lan-whole-device", transport: "lan" }),
  },
};

function membership(brand, target, fixtures) {
  const compatible = fixtures.filter((row) => row.brand === brand);
  const savedIdentity = (row) =>
    row.hardwareId || (brand === "govee" ? adapters.govee.identity(row.extras || {}) : "");
  const matches = target.hardwareId
    ? compatible.filter((row) => savedIdentity(row) === target.hardwareId)
    : [];
  const atAddress = compatible.filter((row) => row.ip === target.ip);
  if (matches.length > 1 || atAddress.length > 1) return { status: "ambiguous" };
  const [byIdentity] = matches,
    [byAddress] = atAddress;
  if (byAddress && byIdentity && byIdentity.id !== byAddress.id)
    return { status: "conflict", fixture: byIdentity, addressOwner: byAddress };
  if (byIdentity)
    return {
      status: byIdentity.ip === target.ip ? "saved" : "address_changed",
      fixture: byIdentity,
    };
  if (!byAddress) return { status: "new" };
  const previous = savedIdentity(byAddress);
  if (previous && target.hardwareId && previous !== target.hardwareId)
    return { status: "conflict", addressOwner: byAddress };
  return {
    status: !previous && target.hardwareId ? "link_available" : "saved",
    fixture: byAddress,
  };
}

function describe(brand, target, fixtures) {
  const { status, fixture, addressOwner } = membership(brand, target, fixtures);
  return {
    status,
    ...(fixture && { fixtureId: fixture.id, fixtureName: fixture.name }),
    ...(addressOwner && { addressOwnerId: addressOwner.id, addressOwnerName: addressOwner.name }),
  };
}

function plan({ brand, targets, fixtures, replaceFixtureId, zone, twitchEnabled, allocateId }) {
  if (replaceFixtureId && targets.length !== 1)
    return { ok: false, error: "select_one_device_to_replace" };
  const staged = new Map(fixtures.map((row) => [row.id, row]));
  const usedIds = new Set(staged.keys());
  const updates = new Map();
  const installed = new Map();
  for (const target of targets) {
    const match = membership(brand, target, [...staged.values()]);
    if (match.status === "ambiguous") return { ok: false, error: "fixture_hardware_ambiguous" };
    const previous = replaceFixtureId ? staged.get(replaceFixtureId) : match.fixture;
    if (replaceFixtureId && !previous) return { ok: false, error: "fixture_not_found" };
    if (match.fixture && previous?.id !== match.fixture.id)
      return { ok: false, error: "fixture_device_already_assigned" };
    if (match.addressOwner && (!replaceFixtureId || match.addressOwner.id !== previous.id))
      return { ok: false, error: "fixture_address_in_use" };

    const name = previous?.name || target.name || target.label;
    const id = previous?.id || allocateId(`${brand}-${name}`, usedIds);
    usedIds.add(id);
    const row = {
      ...(previous
        ? replacementFields(previous, brand)
        : { name, brand, zone, enabled: true, engineEnabled: true, twitchEnabled }),
      id,
      ip: target.ip,
      hardwareId: target.hardwareId || (replaceFixtureId ? "" : previous?.hardwareId || ""),
      extras: {
        ...(previous?.brand === brand ? previous.extras : {}),
        ...adapters[brand].extras(target),
      },
    };
    const action = !previous
      ? "added"
      : replaceFixtureId
        ? "replaced"
        : { address_changed: "address_updated", link_available: "linked", saved: "already_saved" }[
            match.status
          ];
    if (action !== "already_saved") {
      updates.set(id, row);
      staged.set(id, row);
    }
    if (!installed.has(id)) installed.set(id, { id, name, zone: row.zone, action });
  }
  return { ok: true, updates: [...updates.values()], installed: [...installed.values()] };
}

function replacementFields(previous, brand) {
  if (previous.brand === brand) return previous;
  const { id, name, zone, enabled, engineEnabled, twitchEnabled, customEnabled } = previous;
  return { id, name, zone, enabled, engineEnabled, twitchEnabled, customEnabled, brand };
}

module.exports = { adapters, describe, plan, replacementFields };
