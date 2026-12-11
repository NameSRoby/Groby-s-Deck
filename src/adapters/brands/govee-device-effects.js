const { randomUUID } = require("node:crypto");

const endpoint = "https://openapi.api.govee.com/router/api/v1/device/";
const sceneType = "devices.capabilities.dynamic_scene";
const identity = (fixture) => {
  const device = String(fixture.extras?.device || "").toUpperCase();
  const sku = String(fixture.extras?.sku || "").toUpperCase();
  return /^(?:[A-F\d]{2}:){7}[A-F\d]{2}$/.test(device) && /^H[A-Z\d]{4,12}$/.test(sku)
    ? { device, sku }
    : null;
};

module.exports = function createGoveeDeviceEffects({ dryRun, apiKey, fetchJson = fetch }) {
  async function request(action, payload) {
    try {
      const response = await fetchJson(endpoint + action, {
        method: "POST",
        redirect: "error",
        headers: { "content-type": "application/json", "Govee-API-Key": apiKey },
        body: JSON.stringify({ requestId: randomUUID(), payload }),
        signal: AbortSignal.timeout(action === "control" ? 1700 : 3000),
      });
      if (!response.ok) return null;
      const body = await response.json();
      return body?.code === 200 ? body : null;
    } catch {
      return null;
    }
  }

  async function listNativeEffects(fixture) {
    if (!apiKey) return { error: "native_govee_key_required" };
    const target = identity(fixture);
    if (!target) return { error: "native_govee_discovery_required" };
    const response = await request("scenes", target);
    if (!response) return { error: "native_govee_unavailable" };
    const capabilities = Array.isArray(response.payload?.capabilities)
      ? response.payload.capabilities
      : [];
    const options = capabilities.find(
      (row) => row?.type === sceneType && row.instance === "lightScene",
    )?.parameters?.options;
    return {
      effects: (Array.isArray(options) ? options : []).flatMap((option) => {
        const { name, value } = option || {};
        if (typeof name !== "string" || !name.trim()) return [];
        if (!Number.isSafeInteger(value?.id) || !Number.isSafeInteger(value?.paramId)) return [];
        return [
          { name: name.trim().slice(0, 100), value: { id: value.id, paramId: value.paramId } },
        ];
      }),
    };
  }

  async function startNativeEffect(fixture, value) {
    const target = identity(fixture);
    if (!apiKey || !target) return { sent: 0, failed: 1 };
    if (dryRun) return { sent: 1, failed: 0, dryRun: true };
    const response = await request("control", {
      ...target,
      capability: { type: sceneType, instance: "lightScene", value },
    });
    const capability = response?.payload?.capability;
    const confirmed =
      capability?.type === sceneType &&
      capability.instance === "lightScene" &&
      (capability.state?.status === "success" || capability.code === 200);
    return confirmed ? { sent: 1, failed: 0 } : { sent: 0, failed: 1 };
  }

  return { listNativeEffects, startNativeEffect };
};
