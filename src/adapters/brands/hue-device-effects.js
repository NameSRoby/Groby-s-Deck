const unavailable = { sent: 0, failed: 1 };
const resourceId = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

module.exports = function createHueDeviceEffects({ axios, connection, dryRun }) {
  async function request(fixture, id, body) {
    try {
      const config = await connection(fixture);
      if (!config) return null;
      const url = `https://${config.host}/clip/v2/resource/light${id ? "/" + id : ""}`;
      const options = {
        headers: { "hue-application-key": config.key },
        httpsAgent: config.httpsAgent,
        maxRedirects: 0,
        timeout: body ? 1400 : 2400,
      };
      const { data } = body ? await axios.put(url, body, options) : await axios.get(url, options);
      return !data?.errors?.length && Array.isArray(data?.data) ? data.data : null;
    } catch {
      return null;
    }
  }

  async function listNativeEffects(fixture) {
    const rows = await request(fixture);
    if (!rows) return { error: "native_hue_unavailable" };
    const light = rows.find((row) => row?.id_v1 === `/lights/${fixture.lightId}`);
    const modern = light?.effects_v2?.action?.effect_values;
    const values = modern ?? light?.effects?.effect_values;
    return {
      effects: (Array.isArray(values) && resourceId.test(light.id) ? [...new Set(values)] : [])
        .filter(
          (name) =>
            typeof name === "string" && /^[a-z][a-z_]{0,40}$/.test(name) && name !== "no_effect",
        )
        .map((name) => ({
          name: name.replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase()),
          speed: Array.isArray(modern),
          brightness: true,
          value: { id: light.id, name, modern: Array.isArray(modern) },
        })),
    };
  }

  async function startNativeEffect(fixture, { id, name, modern }, { speed, brightness }) {
    if (dryRun) return { sent: 1, failed: 0, dryRun: true };
    const action = { effect: name, parameters: { speed: speed / 100 } };
    const result = await request(fixture, id, {
      on: { on: true },
      dimming: { brightness },
      ...(modern ? { effects_v2: { action } } : { effects: { effect: name } }),
    });
    return result?.some((row) => row.rid === id) ? { sent: 1, failed: 0 } : unavailable;
  }

  return { listNativeEffects, startNativeEffect };
};
