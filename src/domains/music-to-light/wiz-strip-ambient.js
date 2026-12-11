const {
  ambientEnabled,
  displayZones,
  stripState,
} = require("../../../integrations/music-to-light/wiz-strip.cjs");
const { rgb } = require("../../../integrations/music-to-light/palette-math.cjs");
const fault = (code) => Object.assign(Error(code), { code });

module.exports = function createWizStripAmbient({ ownership, getDesign, isAllowed }) {
  let playing = null;
  let closed = false;
  let error = null;

  function view() {
    return {
      fixtureId: playing?.id || null,
      segments: playing?.segments || null,
      zones: playing?.zones || null,
      calibrating: playing?.calibrate === true,
      error,
    };
  }

  function stop() {
    const run = playing;
    if (!run) return Promise.resolve(view());
    if (run.stopTask) return run.stopTask;
    run.stopping = true;
    clearTimeout(run.timer);
    run.stopTask = (async () => {
      await run.task?.catch(() => {});
      try {
        if (run.token) {
          const result = await ownership.release(run.token);
          if (result.failed) error = "music_strip_restore_failed";
        }
      } catch {
        error = "music_strip_restore_failed";
      } finally {
        playing = null;
      }
      return view();
    })();
    return run.stopTask;
  }

  async function start(id, getOptions, probe, { calibrate = false } = {}) {
    if (closed || !isAllowed(id)) throw fault("music_strip_not_available");
    const playbackOrder = calibrate ? undefined : ownership.beginPlayback?.();
    if (playing && playbackOrder === undefined) throw fault("music_strip_already_playing");
    if (playing) await stop();
    const run = { id, calibrate, stopping: false };
    const began = performance.now();
    playing = run;
    error = null;
    function render() {
      const at = performance.now();
      const config = getDesign();
      const options = getOptions();
      if (!calibrate && !ambientEnabled(options)) return;
      if (Math.ceil(Math.max(10, config.minimumBrightness)) > Math.floor(config.maximumBrightness))
        throw fault("music_brightness_limits_unrepresentable");
      if (calibrate && run.baseline?.sceneId === (options.sceneId ?? 258))
        throw fault("music_strip_scene_in_use");
      const [r, g, b] = rgb(config.palette[0]);
      const state = stripState({
        frame: { rgb: { r, g, b }, brightness: config.maximumBrightness },
        config,
        options,
        capabilities: run.capabilities,
        baseline: run.baseline,
        elapsed: at - began,
        at,
        ambient: true,
        calibrate,
      });
      if (!state) throw fault("music_strip_segments_unavailable");
      run.segments = state.__wizSegments?.zones.reduce((sum, zone) => sum + zone.width, 0) || 1;
      return ownership
        .write(run.token, state, { realtime: true, holdUnchanged: true })
        .then((result) => {
          if (result.sent === 1 || result.held) run.zones = displayZones(state);
        });
    }
    function schedule() {
      if (run.stopping) return;
      run.timer = setTimeout(tick, run.segments > 1 ? 84 : 125);
      run.timer.unref?.();
    }
    function tick() {
      if (run.stopping) return;
      if (
        !isAllowed(id) ||
        !ownership.has(run.token) ||
        (!calibrate && !ambientEnabled(getOptions()))
      ) {
        void stop();
        return;
      }
      run.task = Promise.resolve().then(render);
      run.task.then(schedule, () => {
        error = "music_strip_output_failed";
        void stop();
      });
    }
    run.task = (async () => {
      run.capabilities = await probe();
      if (run.stopping || !isAllowed(id)) return;
      const lease = await ownership.acquire({
        fixtureId: id,
        owner: "music.wiz-strip-ambient",
        kind: "effect",
        playbackOrder,
        ttlMs: 1500,
      });
      run.token = lease.token;
      run.baseline = lease.baseline;
      if (!run.stopping) await render();
    })();
    try {
      await run.task;
      schedule();
      return view();
    } catch (failure) {
      await stop();
      throw fault(failure.code || "music_strip_output_failed");
    }
  }
  return {
    start,
    stop,
    view,
    shutdown: () => {
      closed = true;
      return stop();
    },
  };
};
