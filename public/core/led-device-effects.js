const $ = (id) => document.getElementById(id);
const messages = {
  led_native_choose_fixture: "Choose an available light.",
  led_native_start_failed:
    "The light did not confirm the effect. Check its connection and try another effect.",
  led_native_refresh: "Load effects again to refresh this light’s choices.",
  led_native_brightness_unavailable:
    "This device effect has no brightness control. The Fixture Lab brightness limit applies.",
  native_hue_unavailable:
    "The Hue bridge could not list effects. Check the bridge connection and firmware.",
  native_device_unavailable: "The device could not list effects. Check its connection.",
  native_govee_key_required:
    "Govee scenes use its cloud API. Set GOVEE_API_KEY on the machine running Core.",
  native_govee_discovery_required:
    "Use Find Govee lights in Fixtures to add this light with its model and device ID.",
  native_govee_unavailable:
    "Govee could not list scenes. Check the device, account key and internet connection.",
};

export function ledDeviceEffects(request) {
  const fixture = $("ledDeviceFixture");
  const load = $("ledDeviceLoad");
  const form = $("ledDeviceForm");
  const choice = $("ledDeviceChoice");
  const notice = $("ledDeviceNotice");
  let catalog;
  let pending = false;
  let revision = 0;
  const report = (code) => {
    notice.textContent = messages[code] || "The device could not complete the request.";
  };
  function refreshControls() {
    const effect = catalog?.effects[Number(choice.value)];
    $("ledDeviceSpeedField").hidden = !effect?.speed;
    $("ledDeviceBrightnessField").hidden = !effect?.brightness;
    form.hidden = !effect;
    form.querySelector("button").disabled = pending;
    load.disabled = pending || !fixture.value;
  }
  function reset() {
    ++revision;
    catalog = null;
    notice.textContent = "";
    refreshControls();
  }
  async function run(submit) {
    if (pending || !fixture.value) return;
    const token = revision;
    pending = true;
    notice.textContent = "";
    refreshControls();
    try {
      await submit(token);
    } catch (error) {
      if (token === revision) report(error.message);
    } finally {
      pending = false;
      refreshControls();
    }
  }
  fixture.onchange = reset;
  choice.onchange = refreshControls;
  for (const setting of ["Speed", "Brightness"]) {
    const id = "ledDevice" + setting;
    $(id).oninput = () => {
      $(id + "Value").value = $(id).value + "%";
    };
  }
  load.onclick = () => {
    reset();
    void run(async (token) => {
      const { device } = await request("/device/list", { fixtureId: fixture.value });
      if (token !== revision) return;
      if (device.error) return report(device.error);
      catalog = device;
      choice.replaceChildren(...device.effects.map(({ name, id }) => new Option(name, id)));
      if (!device.effects.length)
        notice.textContent = "This light reported no available device effects.";
    });
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    if (!catalog) return;
    void run(async (token) => {
      const result = await request("/device/play", {
        fixtureId: fixture.value,
        catalogId: catalog.catalogId,
        id: Number(choice.value),
        speed: $("ledDeviceSpeed").valueAsNumber,
        brightness: $("ledDeviceBrightness").valueAsNumber,
      });
      if (token === revision)
        notice.textContent = result.dryRun ? "Device effect simulated." : "Started on the light.";
    });
  };
  return (fixtures) => {
    const previous = fixture.value;
    fixture.replaceChildren(
      ...fixtures.map(({ name, brand, id }) => new Option(`${name} · ${brand.toUpperCase()}`, id)),
    );
    if (fixtures.some(({ id }) => id === previous)) fixture.value = previous;
    if (!fixtures.length) fixture.append(new Option("No compatible light selected", ""));
    if (fixture.value !== previous) reset();
    refreshControls();
  };
}
