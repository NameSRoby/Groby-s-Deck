/* Rendering of mapped operator status, kept separate from interaction wiring. */
(() => {
  function create({
    workspaceUI,
    errors,
    histories,
    labels,
    getView,
    getFocusedRoom,
    calibrationReference,
    inputGuidance,
    controls,
    $,
  }) {
    let lastSequence = null;
    function renderStatus(status) {
      const view = getView();
      if (!view) return;
      view.status = status;
      workspaceUI.status(view.bindings?.source, status);
      const owner =
        { auto: "Auto-Rave", viewer: "Viewer Rave", manual: "Manual Rave" }[view.rave?.origin] ||
        (status.state === "preview" ? "Audio preview" : "Manual lighting");
      $("owner").textContent = [
        "running",
        "preview",
        "preheating",
        "acquiring",
        "waiting",
      ].includes(status.state)
        ? [owner, view.activeEffect?.name, view.design.maximumBrightness + "% design limit"]
            .filter(Boolean)
            .join(" · ")
        : "";
      const session = status.session;
      const inputDb = session?.inputDb;
      $("recovery").hidden =
        status.state !== "idle" ||
        !status.sourceSelected ||
        !["music_source_lost", "music_source_stale", "music_selected_app_not_running"].includes(
          session?.reason,
        );
      const reference = view.calibration;
      $("inputLevel").min = -100;
      $("inputLevel").value = Number.isFinite(inputDb) ? inputDb : -100;
      if (reference) {
        $("inputLevel").low = reference.floorDb;
        $("inputLevel").high = reference.ceilingDb;
        $("inputLevel").optimum = (reference.floorDb + reference.ceilingDb) / 2;
        const label =
          reference.kind === "saved"
            ? "Saved reference for this app and output"
            : reference.kind === "fallback"
              ? "Default reference for the start-time fallback"
              : reference.kind === "unmatched"
                ? "Default reference for this output route"
                : "Configured reference";
        calibrationReference.textContent =
          `${label} · ${reference.floorDb.toFixed(1)} to ${reference.ceilingDb.toFixed(1)} dBFS` +
          (reference.calibratedAt == null
            ? ""
            : ` · calibrated ${new Date(reference.calibratedAt).toLocaleDateString()} with ${reference.headroomDb} dB headroom`);
        if (reference.inputTarget == null) {
          inputGuidance.textContent = ["fallback", "unmatched"].includes(reference.kind)
            ? "Calibrate a representative passage to save a reference for this source."
            : "";
        } else {
          const target = reference.inputTarget;
          inputGuidance.textContent =
            `${target === 0 ? "At the response floor" : target === 1 ? "At the response ceiling" : `${Math.round(target * 100)}% of the input response`}. ` +
            (target === 0 || target === 1
              ? "If a representative passage stays here, calibrate at your usual listening volume."
              : "Brightness limits and the selected look shape the light output.");
        }
      }
      $("inputDb").textContent = Number.isFinite(inputDb)
        ? inputDb.toFixed(1) + " dBFS"
        : session && !["idle", "stopped", "failed"].includes(session.state)
          ? "Waiting / silent"
          : "No capture";
      $("sessionStatus").textContent =
        `${workspaceUI.sessionStates[session?.state === "failed" ? "failed" : status.state] || status.state}${session?.reason ? " · " + (errors[session.reason] || session.reason.replaceAll("_", " ")) : ""}${session?.pausedFixtures ? " · " + session.pausedFixtures + " paused or unavailable" : ""}${session?.failedOperations ? " · " + session.failedOperations + " output/restoration failures" : ""}`;
      const frame = session?.lastPreview;
      $("responseSummary").textContent = !frame
        ? "Waiting for verified audio"
        : `${session.frames} mapped frames · ${session.output === "broker" ? session.ownedFixtures + " lights" : "Preview only"}`;
      if (frame && lastSequence !== frame.sequence) {
        if (lastSequence !== null && frame.sequence < lastSequence) histories.clear();
        // Four explicitly virtual routes make spatial interaction visible during
        // Preview. They acquire no fixture leases and are not physical feedback.
        const frames = frame.frames;
        $("mappedPreview").style.gridTemplateColumns =
          `repeat(${Math.min(frames.length, 4)}, minmax(0, 1fr))`;
        $("mappedPreview").replaceChildren(
          ...frames.map((light, index) => {
            const card = document.createElement("div");
            card.className = "musicSwatch";
            card.toggleAttribute("data-music-room-highlight", getFocusedRoom()?.index === index);
            const name = document.createElement("strong");
            const route = view.pipeline?.routing?.[index];
            const binding = route?.id
              ? view.bindings.fixtures.find((f) => f.id === route.id)
              : view.bindings.fixtures[index];
            name.textContent =
              session.output === "broker" && binding
                ? view.fixtures.find((f) => f.id === binding.id)?.name || labels[light.role]
                : `Virtual ${index + 1} · ${labels[light.role] || light.role}`;
            const color = document.createElement("div");
            color.className = "musicSwatchColor";
            color.style.backgroundColor = `rgb(${light.rgb.r},${light.rgb.g},${light.rgb.b})`;
            color.style.opacity = String(Math.max(0.12, light.brightness / 100));
            color.title =
              "Palette color; visual opacity approximates brightness, not measured nits";
            if (route?.behavior === "dim") {
              color.style.background =
                "repeating-linear-gradient(45deg,#283044,#283044 8px,#171d2b 8px,#171d2b 16px)";
              color.title = "Existing fixture color is preserved; brightness dims independently.";
            }
            if (route?.behavior === "off") color.style.opacity = "0";
            const value = document.createElement("p");
            value.textContent = `${Math.round(light.brightness * 10) / 10}%${light.quiet ? " · quiet" : ""}`;
            if (route?.behavior && route.behavior !== "reactive")
              value.textContent +=
                " · " +
                { dim: "Theatre dim", steady: "Steady palette", off: "Off" }[route.behavior];
            const meter = document.createElement("meter");
            meter.min = 0;
            meter.max = 100;
            meter.value = light.brightness;
            meter.setAttribute("aria-label", `${name.textContent} brightness`);
            const key = session.output + ":" + index + ":" + light.role;
            const history = [
              ...(histories.get(key) || []),
              { sequence: frame.sequence, brightness: light.brightness },
            ]
              .filter((sample) => sample.sequence >= frame.sequence - 48)
              .slice(-49);
            histories.set(key, history);
            const chart = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            chart.setAttribute("viewBox", "0 0 320 56");
            chart.setAttribute("role", "img");
            chart.setAttribute(
              "aria-label",
              `Recent mapped brightness, ${view.design.minimumBrightness} to ${view.design.maximumBrightness} percent`,
            );
            chart.classList.add("musicResponseTrace");
            const line = document.createElementNS(chart.namespaceURI, "polyline");
            const span = Math.max(1, view.design.maximumBrightness - view.design.minimumBrightness);
            line.setAttribute(
              "points",
              history
                .map(
                  (sample) =>
                    `${(320 * (sample.sequence - (frame.sequence - 48))) / 48},${52 - (48 * (sample.brightness - view.design.minimumBrightness)) / span}`,
                )
                .join(" "),
            );
            chart.append(line);
            const scale = document.createElement("small");
            scale.className = "muted";
            scale.textContent = `${view.design.minimumBrightness}-${view.design.maximumBrightness}% range · last 12 seconds`;
            card.append(name, color, value, meter, chart, scale);
            return card;
          }),
        );
        lastSequence = frame.sequence;
      }
      controls();
    }
    return renderStatus;
  }
  globalThis.RaveLinkMusicStatus = Object.freeze({ create });
})();
