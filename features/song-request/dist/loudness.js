/** One gated estimate per occurrence. Never continuously chase quiet passages. */
module.exports = function loudness({ queue, context, output, nativeHosts, identity }) {
  const host = "song.loudness.host.v1";
  const request = (row, stop = false) =>
    context.callCapability(
      host,
      "sample",
      { provider: row.provider, token: row.token, stop },
      { timeoutMs: 2000 },
    );
  function stop(row) {
    if (!row?.sampling) return;
    row.sampling = false;
    void Promise.resolve()
      .then(() => request(row, true))
      .catch(() => {});
  }
  function manual(row) {
    if (!row) return;
    row.manual = true;
    stop(row);
  }
  const touched = (row) => row.manual || row.revision !== queue.volumeRevision();
  function allowed(row, target) {
    const settings = queue.status().normalization;
    return (
      settings.enabled &&
      settings.target === target &&
      !touched(row) &&
      row.saved === null &&
      !row.done
    );
  }
  async function measure(row) {
    const { normalization: settings, volume } = queue.status();
    if (!settings?.enabled || touched(row) || row.saved !== null || row.done || row.unavailable)
      return;
    if (!volume.outputPercent || !volume.control || volume.ceilingPercent <= volume.floorPercent) {
      row.message = "Muted or fixed output. Level unchanged.";
      return;
    }
    const now = Date.now();
    if (now < row.nextSample) return;
    row.nextSample = now + 900;
    const target = settings.target;
    if (nativeHosts[row.provider]) {
      const status = await context.callCapability(nativeHosts[row.provider], "status", null, {
        timeoutMs: 2500,
      });
      const song = status?.current;
      if (!allowed(row, target)) return;
      if (
        !status?.connected ||
        !status.volumeAvailable ||
        song?.paused ||
        identity(row.provider, song?.uri || song?.trackId) !== row.track ||
        (row.nativeUid && row.nativeUid !== song?.uid)
      ) {
        row.message = "Waiting for matching playback and volume control.";
        return;
      }
      if (Number.isInteger(status.volumePercent)) {
        const actual = status.volumePercent;
        if (row.expected !== undefined && actual !== row.expected) {
          // A companion poll may still reflect our last step. Never write over it.
          if (actual === row.previousOutput && now - row.writeTime < 5000) return;
          manual(row);
          const range = volume.ceilingPercent - volume.floorPercent;
          queue.moderate({
            action: "volume",
            value: Math.max(
              0,
              Math.min(100, Math.round(((actual - volume.floorPercent) * 100) / range)),
            ),
          });
          return;
        }
        if (!actual || actual > volume.ceilingPercent || actual < volume.floorPercent) {
          row.message = "Set the desktop volume inside the output range to match loudness.";
          return;
        }
        row.expected = actual;
        volume.outputPercent = actual;
      }
    }
    if (!row.reading) {
      let sample;
      row.sampling = true;
      row.message = "Measuring this song…";
      try {
        sample = await request(row);
      } catch {
        sample = null;
      }
      if (!allowed(row, target)) {
        stop(row);
        return;
      }
      if (sample?.pending) return;
      stop(row);
      if (
        !sample?.ok ||
        !Number.isFinite(sample.lufs) ||
        !Number.isFinite(sample.peak) ||
        sample.peak <= 0 ||
        sample.lufs < -55
      ) {
        row.done = true;
        row.message =
          sample?.reason === "quiet" || sample?.ok
            ? "Too quiet to match safely."
            : sample?.reason === "helper"
              ? "Update the desktop audio helper to measure LUFS."
              : sample?.reason === "expired"
                ? "Audio app closed. Choose it again in Setup → Song loudness."
                : sample?.reason === "ambiguous"
                  ? "Multiple audio apps matched. Choose one in Setup → Song loudness."
                  : "No meter reading. Play locally and test in Setup → Song loudness.";
        return;
      }
      row.reading = sample;
      row.initialOutput = volume.outputPercent;
    }
    const { lufs, peak } = row.reading;
    // The sample peak is not an intersample limiter. Reserve 2 dB and cap boosts.
    const delta = Math.max(-8, Math.min(4, target - lufs, -2 - 20 * Math.log10(peak)));
    const previous = volume.outputPercent;
    const desired = row.initialOutput * 10 ** (delta / 20);
    const db = 20 * Math.log10(desired / previous);
    const step = previous * 10 ** (Math.max(-1.5, Math.min(1.5, db)) / 20);
    // At very low output a gradual step can round back to the same percent.
    // Take one tick only when it moves closer and respects total gain and peak limits.
    const candidate = Math.round(step) === previous ? previous + Math.sign(db) : step;
    const level = Math.min(
      100,
      Math.max(
        1,
        Math.round(
          ((candidate - volume.floorPercent) * 100) / (volume.ceilingPercent - volume.floorPercent),
        ),
      ),
    );
    const next = Math.round(
      volume.floorPercent + (level * (volume.ceilingPercent - volume.floorPercent)) / 100,
    );
    const actualGain = 20 * Math.log10(next / row.initialOutput);
    const unsafe =
      actualGain > 4 ||
      actualGain < -8 ||
      (actualGain > 0 && actualGain + 20 * Math.log10(peak) > -2);
    if (
      unsafe ||
      !next ||
      previous === next ||
      Math.abs(db) < 0.6 ||
      Math.abs(next - desired) >= Math.abs(previous - desired)
    ) {
      row.done = true;
      row.message =
        Math.abs(target - lufs - 20 * Math.log10(previous / row.initialOutput)) < 0.6
          ? "Level matched."
          : unsafe || Math.abs(db) < 0.6
            ? "Gain or peak limit reached."
            : "Limited by output range or volume precision.";
      return;
    }
    if (!allowed(row, target)) return;
    const baseline = Math.round(
      ((row.initialOutput - volume.floorPercent) * 100) /
        (volume.ceilingPercent - volume.floorPercent),
    );
    queue.volumeOverride(level, Math.min(100, Math.max(0, baseline)));
    try {
      await output(row.provider);
      row.previousOutput = previous;
      row.expected = next;
      row.writeTime = Date.now();
      row.adjusted = level;
      row.message = "Matching loudness…";
      row.correctionDb = 20 * Math.log10(next / row.initialOutput);
    } catch (error) {
      if (!touched(row)) queue.volumeOverride(volume.control);
      row.done = true;
      row.error = error.message;
    }
  }
  function status(row) {
    if (!queue.status().normalization?.enabled || row.saved !== null) return;
    if (touched(row)) return { message: "Manual volume for this play." };
    return {
      message: row.message || "Waiting for playback.",
      lufs: row.reading?.lufs,
      correctionDb: row.correctionDb,
    };
  }
  return { measure, stop, manual, status };
};
