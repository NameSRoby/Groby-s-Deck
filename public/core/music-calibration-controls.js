/* Calibration review controls and requests for the music operator. */
(() => {
  function create({ $, request, notice, action, renderView }) {
    const calibrationPanel = document.createElement("div");
    const calibrationReference = document.createElement("p");
    calibrationReference.className = "musicSmallHint";
    const calibrationReview = document.createElement("section");
    calibrationReview.hidden = true;
    const calibrationResult = document.createElement("p");
    calibrationResult.setAttribute("role", "status");
    const calibrationTrace = document.createElement("div");
    calibrationTrace.style.cssText =
      "display:flex;align-items:end;gap:2px;height:2rem;margin:.5rem 0";
    calibrationTrace.setAttribute("role", "img");
    function calibrationButton(label, fn) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.onclick = () =>
        void action(
          fn,
          false,
          fn === measureCalibration ? "Review the measured passage." : undefined,
        );
      return button;
    }
    const retryCalibration = calibrationButton("Try the chorus", measureCalibration);
    const applyCalibration = calibrationButton("Use reference", () => changeCalibration("apply"));
    const discardCalibration = calibrationButton("Keep previous", () =>
      changeCalibration("discard"),
    );
    const undoCalibration = calibrationButton("Undo last calibration", () =>
      changeCalibration("undo"),
    );
    const resetCalibration = calibrationButton("Reset saved reference", () =>
      changeCalibration("reset"),
    );
    calibrationReview.append(
      calibrationResult,
      calibrationTrace,
      retryCalibration,
      applyCalibration,
      discardCalibration,
    );
    calibrationPanel.append(
      calibrationReference,
      undoCalibration,
      resetCalibration,
      calibrationReview,
    );
    $("calibrate").after(calibrationPanel);
    const inputGuidance = document.createElement("p");
    inputGuidance.className = "musicSmallHint";
    $("inputLevel").parentElement.after(inputGuidance);
    let calibrationCandidate = null;
    async function measureCalibration() {
      const seconds = Number($("calibrationSeconds").value);
      const headroomDb = Number($("calibrationHeadroom").value);
      calibrationCandidate = null;
      calibrationReview.hidden = true;
      notice(`Measuring audio for ${seconds} seconds. Keep the listening level steady.`);
      const result = await request("/api/music-to-light/calibration", "POST", {
        action: "measure",
        seconds,
        headroomDb,
      });
      calibrationCandidate = result;
      calibrationReview.hidden = false;
      const percent = (fraction) => Math.round(fraction * 100) + "%";
      calibrationResult.textContent =
        `${result.unstable ? "Unstable reading. Try a representative chorus, or choose whether to use this result. " : ""}` +
        `Candidate ${result.floorDb} to ${result.ceilingDb} dBFS. ${percent(result.atFloor)} at the floor, ` +
        `${percent(result.atCeiling)} at the ceiling. Halves differ by ${result.halfDifferenceDb.toFixed(1)} dB. ` +
        `Nearby percentiles span ${result.percentileSpreadDb.toFixed(1)} dB.`;
      calibrationTrace.setAttribute(
        "aria-label",
        "Estimated input response over the passage, left to right. " +
          result.response.map(percent).join(", "),
      );
      calibrationTrace.replaceChildren(
        ...result.response.map((fraction) => {
          const bar = document.createElement("span");
          bar.style.cssText = `flex:1;background:currentColor;height:${Math.max(3, fraction * 100)}%`;
          return bar;
        }),
      );
      applyCalibration.textContent = result.unstable ? "Use anyway" : "Use reference";
      await refreshCalibrationView();
      requestAnimationFrame(() => {
        if (!applyCalibration.disabled) applyCalibration.focus();
      });
    }
    async function refreshCalibrationView() {
      renderView(await request("/api/music-to-light/operator"), true);
    }
    async function changeCalibration(operation) {
      await request("/api/music-to-light/calibration", "POST", {
        action: operation,
        ...(calibrationCandidate && { id: calibrationCandidate.id }),
      });
      calibrationCandidate = null;
      calibrationReview.hidden = true;
      await refreshCalibrationView();
      requestAnimationFrame(() => {
        if (!$("calibrate").disabled) $("calibrate").focus();
      });
    }
    return {
      calibrationPanel,
      calibrationReference,
      calibrationReview,
      retryCalibration,
      applyCalibration,
      discardCalibration,
      undoCalibration,
      resetCalibration,
      inputGuidance,
      measureCalibration,
    };
  }
  globalThis.RaveLinkMusicCalibration = Object.freeze({ create });
})();
