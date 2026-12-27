/* exported updatePieceInspector, setupOverlayTools */
/**
 * Overlay direct-manipulation editor controls.
 * Pointer coordinates must be converted from the scaled preview to overlay units
 * before moving/resizing a selected shape or information box. Snapping operates
 * in that model coordinate space; inspector values and keyboard nudges use it too.
 * Preview playback, selection, and live saved configuration are different state.
 */
/* exported setupDesignerControls */
let designerPresetConfigs = new Map(),
  designerPresetLoad = null,
  demoLongTitle = false,
  selectedPreviewPiece = "",
  inspectedPiece = null,
  inspectedSectionId = "",
  demoProvider = "youtube",
  demoStatus = "paused",
  demoObservedAt = Date.now();
// Original SVG fixture, used only in the editor. A real cover-shaped sample lets
// users judge artwork sizing and cover-derived colors without network requests.
const demoArtwork =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#152641"/><stop offset="1" stop-color="#39536b"/></linearGradient></defs><rect width="256" height="256" fill="url(#sky)"/><circle cx="174" cy="94" r="46" fill="#f18179"/><path d="M0 158L45 123L100 170L144 140L210 180L256 143V256H0Z" fill="#101b31"/><path d="M0 203L67 176L128 213L195 183L256 206V256H0Z" fill="#233a51"/><path d="M0 235H256" stroke="#80b0bd" stroke-width="3"/></svg>',
  );
function demoTrack() {
  return {
    status: demoStatus,
    provider: demoProvider,
    positionMs: 84000,
    durationMs: 200000,
    observedAt: demoObservedAt,
    candidate: {
      provider: demoProvider,
      title: demoLongTitle
        ? "Midnight City / a deliberately long song title to test the overlay"
        : "Midnight City",
      artists: ["The Midnight Sessions"],
      album: "Live on stream",
      artworkUrl: demoArtwork,
    },
  };
}
function renderQuickControls() {
  const host = $("content-controls");
  if (!host) return;
  const enabled = new Set(
    config.segments.filter((s) => s.enabled).flatMap((s) => s.blocks.map((b) => b.kind)),
  );
  host.replaceChildren(
    ...KINDS.map((kind) => {
      const label = node("label", "content-toggle"),
        input = node("input");
      input.type = "checkbox";
      input.checked = enabled.has(kind);
      input.onchange = () => {
        if (input.checked) {
          const target = config.segments.findIndex(
            (s) => s.enabled && s.blocks.some((b) => b.kind === "title"),
          );
          addBlock(kind, target < 0 ? 0 : target);
        } else {
          const remaining = config.segments.flatMap((s) => s.blocks).filter((b) => b.kind !== kind);
          if (!remaining.length) {
            input.checked = true;
            return status("Keep at least one information piece.");
          }
          for (const segment of config.segments)
            segment.blocks = segment.blocks.filter((b) => b.kind !== kind);
          changed(true);
        }
      };
      label.append(input, node("span", "", NAMES[kind]));
      return label;
    }),
  );
  $("preview-size").textContent =
    config.width + "px wide / " + (config.autoHeight ? "fit content" : config.height + "px high");
  $("skin").value = config.skin || "classic";
  for (const card of $("preset-gallery").querySelectorAll("button"))
    card.setAttribute("aria-pressed", String(card.dataset.preset === config.preset));
  syncBehaviorControls();
}
function syncBehaviorControls() {
  if ($("accent-source")) {
    $("accent-source").value = config.providerColors ? "provider" : config.accentSource || "theme";
    $("color-fade").checked = config.colorFade === true;
    $("surface-effect").value = config.surfaceEffect || "preset";
  }
  for (const id of ["hidePaused", "hideStopped", "hideLoading", "providerColors", "remainingTime"])
    if ($(id)) $(id).checked = config[id] === true;
  if ($("pauseHideSeconds")) {
    $("pauseHideSeconds").value = config.pauseHideSeconds || 5;
    $("pauseHideSeconds").disabled = !config.hidePaused;
  }
}
function setupBehaviorControls() {
  const panel = $("behavior-panel"),
    playback = inspectorSection("Playback behavior", false),
    test = inspectorSection("Test playback", false);
  playback.id = "designer-playback-settings";
  test.id = "designer-playback-test";
  panel.append(playback);
  playback.lastElementChild.append(test);
  playback.ontoggle = () => {
    if (playback.open) return;
    $("preview").dataset.testVisibility = "false";
    demoStatus = "paused";
    renderPreview();
  };
  for (const [id, title, help] of [
    [
      "hidePaused",
      "Hide when paused",
      "Fade out after the delay below; return as soon as playback resumes.",
    ],
    [
      "hideStopped",
      "Hide when stopped",
      "Hide a stopped track instead of keeping its last details visible.",
    ],
    ["hideLoading", "Hide while loading", "Keep the overlay out of the way while a track buffers."],
    [
      "providerColors",
      "Use provider colors",
      "YouTube red, SoundCloud orange, TIDAL pale blue. Overrides the accent only.",
    ],
    [
      "remainingTime",
      "Default to remaining time",
      "Applies to combined timers without a layer override.",
    ],
  ]) {
    const label = node("label", "behavior-option"),
      input = node("input");
    input.type = "checkbox";
    input.id = id;
    input.onchange = () => {
      config[id] = input.checked;
      if (id === "providerColors")
        config.accentSource = input.checked
          ? "provider"
          : config.followAppColors === false
            ? "custom"
            : "theme";
      changed(true);
      status("Behavior updated locally. Save overlay to apply.");
    };
    const text = node("span");
    text.append(node("strong", "", title), node("small", "", help));
    label.append(input, text);
    playback.lastElementChild.insertBefore(label, test);
    if (id === "hidePaused") {
      const delay = node("label", "behavior-delay", "Pause delay (seconds)"),
        seconds = node("input");
      seconds.id = "pauseHideSeconds";
      seconds.type = "number";
      seconds.min = 1;
      seconds.max = 120;
      seconds.value = 5;
      seconds.onchange = () => {
        if (seconds.reportValidity()) {
          config.pauseHideSeconds = Number(seconds.value);
          changed(true);
          status("Pause delay updated locally. Save overlay to apply.");
        }
      };
      delay.append(seconds);
      playback.lastElementChild.insertBefore(delay, test);
    }
  }
  test.classList.add("behavior-test");
  const colors = node("div", "behavior-buttons");
  colors.setAttribute("aria-label", "Preview provider");
  for (const [provider, name] of [
    ["youtube", "YouTube"],
    ["tidal", "TIDAL"],
    ["soundcloud", "SoundCloud"],
  ]) {
    const button = node("button", "", name);
    button.type = "button";
    button.dataset.previewProvider = provider;
    button.onclick = () => {
      demoProvider = provider;
      for (const row of colors.children) row.setAttribute("aria-pressed", String(row === button));
      renderPreview();
    };
    button.setAttribute("aria-pressed", String(provider === demoProvider));
    colors.append(button);
  }
  const actions = node("div", "behavior-buttons");
  for (const [state, name] of [
    ["paused", "Pause preview"],
    ["playing", "Resume preview"],
    ["stopped", "Stop preview"],
  ]) {
    const button = node("button", "", name);
    button.type = "button";
    button.onclick = () => {
      demoStatus = state;
      demoObservedAt = Date.now();
      SongOverlayRenderer.reset($("preview"));
      $("preview").dataset.testVisibility = "true";
      renderPreview();
      status("Preview " + state + ". Live playback is unchanged.");
    };
    actions.append(button);
  }
  test.lastElementChild.append(colors, actions);
  syncBehaviorControls();
  const timer = setInterval(() => SongOverlayRenderer.update($("preview")), 250);
  addEventListener("pagehide", () => clearInterval(timer), { once: true });
}
function updatePieceInspector() {
  updateCanvasInspector();
  const ids = designerSelectedIds();
  const target = canvasTarget();
  const selected = ids.length === 1 && selectedPreviewPiece ? target : null;
  const inspector = $("selection-inspector");
  inspector.hidden = !selected;
  for (const el of $("preview").querySelectorAll("[data-block-id]")) {
    const piece = config.segments.flatMap((s) => s.blocks).find((b) => b.id === el.dataset.blockId);
    el.tabIndex = 0;
    el.setAttribute("role", "button");
    el.setAttribute("aria-label", "Select " + (piece?.name || NAMES[piece?.kind] || "widget"));
    el.classList.toggle("selected-piece", ids.includes(el.dataset.blockId));
  }
  if (selected && (selected !== inspectedPiece || inspector.dataset.layout !== config.layoutMode)) {
    inspectedPiece = selected;
    inspector.dataset.layout = config.layoutMode;
    const tray = formatBlock(selected, true);
    tray.hidden = false;
    function layerChoice(key, label, choices) {
      const style = blockStyle(selected);
      const mode = select(Object.keys(choices), style[key] || "default", (value) => {
        if (value === "default") delete style[key];
        else style[key] = value;
        changed();
      });
      mode.dataset.nativeChoice = "";
      mode.id = "layer-" + key.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
      for (const option of mode.options) option.textContent = choices[option.value];
      const field = labeled(label, mode);
      field.classList.add("layer-format");
      tray.prepend(field);
    }
    if (["remaining", "time", "meta"].includes(selected.kind))
      layerChoice("clockMode", "Time format", {
        default: selected.kind === "remaining" ? "Default (remaining)" : "Use overlay default",
        remaining: "Remaining · −1:56",
        elapsed: "Elapsed · 2:04",
        total: "Duration · 4:00",
        "remaining-total": "Remaining / duration",
        "elapsed-total": "Elapsed / duration",
      });
    if (["title", "artists"].includes(selected.kind))
      layerChoice("overflowMode", "Long text", {
        default: "Use overlay default",
        scroll: "Scroll",
        wrap: "Wrap onto multiple lines",
        ellipsis: "Shorten with …",
      });
    if (selected.kind === "artwork")
      layerChoice("artFit", "Artwork fit", { default: "Fill frame", contain: "Show entire cover" });
    if (selected.kind === "progress")
      layerChoice("barDirection", "Progress direction", {
        default: "Left to right",
        reverse: "Right to left",
      });
    if (selected.kind === "queue") {
      const count = select(["1", "2", "3", "4", "5"], String(selected.count || 3), (value) => {
        selected.count = Number(value);
        changed();
      });
      tray.prepend(labeled("Queued songs shown", count));
    }
    $("selected-piece-controls").replaceChildren(tray);
  }
  if (selected)
    inspector.hidden = !$("selected-piece-controls").firstElementChild?.childElementCount;
}
async function renderPresetGallery() {
  if (designerPresetLoad) return designerPresetLoad;
  designerPresetLoad = (async () => {
    for (const entry of presets) {
      if (!designerPresetConfigs.has(entry.id)) {
        const result = await call("song.overlay.read.v1", "preset", {
          id: entry.id,
        });
        if (result.ok) designerPresetConfigs.set(entry.id, result.config);
      }
    }
    const gallery = $("preset-gallery");
    gallery.replaceChildren(
      ...presets.map((entry) => {
        const button = node("button", "preset-card"),
          thumb = node("div", "preset-thumb"),
          canvas = node("div", "preset-canvas"),
          stage = node("div");
        button.type = "button";
        button.dataset.preset = entry.id;
        button.title = entry.description;
        canvas.append(stage);
        thumb.append(canvas);
        button.append(
          thumb,
          node("strong", "", entry.name),
          node("span", "preset-dimensions", presetDimensions(designerPresetConfigs.get(entry.id))),
          node("span", "preset-description", entry.description),
        );
        button.onclick = () => {
          $("preset").value = entry.id;
          void $("preset").onchange();
        };
        return button;
      }),
    );
    updatePresetThumbnails();
    renderQuickControls();
  })().catch(() => {
    designerPresetLoad = null;
    $("preset-gallery").textContent =
      "Presets could not be loaded. Use the preset selector to retry.";
  });
  return designerPresetLoad;
}
function presetDimensions(config) {
  if (!config) return "";
  return config.autoHeight
    ? config.width + " px wide"
    : config.width + " \u00d7 " + config.height + " px";
}
function updatePresetThumbnails() {
  for (const card of $("preset-gallery").querySelectorAll(".preset-card")) {
    const c = designerPresetConfigs.get(card.dataset.preset);
    if (!c) continue;
    const thumb = card.querySelector(".preset-thumb"),
      canvas = card.querySelector(".preset-canvas"),
      stage = canvas.firstChild;
    if (!thumb.clientWidth) continue;
    canvas.style.width = c.width + 32 + "px";
    canvas.style.height = "600px";
    SongOverlayRenderer.render(
      stage,
      { ...c, motion: "off", titleMode: "ellipsis" },
      demoTrack(),
      [{ id: "next", query: "Next: After Hours" }],
      appTheme,
    );
    const scale = Math.min(
      thumb.clientWidth / (c.width + 32),
      thumb.clientHeight / (stage.scrollHeight + 24),
    );
    canvas.style.width = thumb.clientWidth / scale + "px";
    canvas.style.height = thumb.clientHeight / scale + "px";
    canvas.style.transform = "scale(" + scale + ")";
  }
}
function setupDesignerControls() {
  const tellHost = (type) =>
    parent.postMessage({ channel: CHANNEL, type, overlayId: selectedProfileId }, "*");
  $("designer-obs").onclick = () => {
    $("designer-obs-dialog").showModal();
    $("designer-obs-status").textContent = "";
    tellHost("overlay-source-url");
  };
  $("designer-obs-copy").onclick = () => tellHost("overlay-source-copy");
  $("designer-obs-done").onclick = () => $("designer-obs-dialog").close();
  window.addEventListener("message", (event) => {
    if (event.source !== parent || event.data?.channel !== CHANNEL) return;
    if (event.data.type === "overlay-source-url") {
      $("designer-obs-url").value = event.data.url;
      $("designer-obs-copy").disabled = false;
    }
    if (event.data.type === "overlay-source-copied") {
      if (!event.data.ok) $("designer-obs-url").select();
      $("designer-obs-status").textContent = event.data.ok
        ? "URL copied."
        : "URL selected. Press Ctrl+C to copy.";
    }
  });
  const preview = $("clean-preview"),
    tasks = $("designer-tasks");
  preview.onclick = () => {
    const active = tasks.toggleAttribute("data-clean-preview");
    preview.setAttribute("aria-pressed", String(active));
    preview.textContent = active ? "Back to editing" : "Preview";
    $("preview").inert = active;
    renderPreview();
  };
  document.querySelector(".designer-sidebar").prepend(document.querySelector(".appearance"));
  setupStyleInspector();
  setupContentInspector();
  setupBehaviorControls();
  $("skin").onchange = () => {
    config.skin = $("skin").value;
    changed(true);
  };
  $("demo-long-title").onchange = () => {
    demoLongTitle = $("demo-long-title").checked;
    renderPreview();
  };
  $("preview-mode").onchange = () => {
    document.querySelector(".preview-wrap").dataset.mode = $("preview-mode").value;
    renderPreview();
  };
  $("preset-library").ontoggle = () => {
    if ($("preset-library").open) requestAnimationFrame(updatePresetThumbnails);
  };
  new ResizeObserver(() => {
    requestAnimationFrame(updatePresetThumbnails);
  }).observe($("preset-gallery"));
  setupCanvasControls();
  setupEditingWorkspace();
  updateCanvasInspector();
  void renderPresetGallery();
}
function setupStyleInspector() {
  const appearance = document.querySelector(".appearance");
  const quick = inspectorSection("Appearance"),
    fields = quick.lastElementChild;
  fields.classList.add("fields");
  fields.append(
    $("overlay-position").closest("label"),
    $("width").closest("label"),
    $("opacity").closest("label"),
    $("followAppColors").closest("label"),
  );
  const groups = [
    ["Look", ["skin", "font", "titleMode", "motion"]],
    ["Spacing", ["radius", "padding", "scale", "gap", "blockGap"]],
    ["Colors", ["accent", "surface", "text", "muted"]],
    ["Borders", ["accentPosition", "accentWidth", "borderWidth", "borderColor"]],
    ["Sizing", ["artworkSize", "heightMode", "height", "contentAlign", "shadow", "flow"]],
  ];
  const panels = [];
  for (const [name, ids] of groups) {
    const panel = inspectorSection(name, false),
      fields = panel.lastElementChild;
    panel.classList.add("style-panel");
    fields.classList.add("fields");
    panel.dataset.stylePanel = name;
    for (const id of ids) fields.append($(id).closest("label"));
    panels.push(panel);
  }
  appearance.querySelectorAll(".control-group,.fields").forEach((el) => el.remove());
  appearance.replaceChildren(quick, ...panels);
  const colorFields = panels
    .find((p) => p.dataset.stylePanel === "Colors")
    .querySelector(".fields");
  const accent = select(
    ["theme", "custom", "provider", "artwork"],
    config.accentSource || "theme",
    (value) => {
      config.accentSource = value;
      config.providerColors = value === "provider";
      if (value === "theme") config.followAppColors = true;
      changed(true);
    },
  );
  accent.id = "accent-source";
  const names = {
    theme: "Server theme",
    custom: "Custom accent",
    provider: "Music provider",
    artwork: "Album artwork",
  };
  for (const option of accent.options) option.textContent = names[option.value];
  const fade = node("input");
  fade.id = "color-fade";
  fade.type = "checkbox";
  fade.onchange = () => {
    config.colorFade = fade.checked;
    changed(true);
  };
  colorFields.prepend(labeled("Accent follows", accent), labeled("Fade between colors", fade));
  const effect = select(
    ["preset", "solid", "glass", "transparent"],
    config.surfaceEffect || "preset",
    (value) => {
      config.surfaceEffect = value;
      changed(true);
    },
  );
  effect.id = "surface-effect";
  panels
    .find((p) => p.dataset.stylePanel === "Look")
    .querySelector(".fields")
    .append(labeled("Surface finish", effect));
}
function setupContentInspector() {
  const panel = document.querySelector(".content-panel"),
    information = inspectorSection("Information"),
    composition = $("composition");
  information.id = "designer-information";
  information.name = composition.name = "song-content-controls";
  information.lastElementChild.append($("content-controls"));
  composition.classList.add("inspector-section");
  composition.querySelector("summary").textContent = "Arrangement";
  panel.replaceChildren(information, composition);
  const selector = node("div", "section-picker");
  selector.id = "section-picker";
  composition.querySelector(".builder").prepend(selector);
  const general = node("div", "arrangement-options");
  general.append($("flow").closest("label"), $("separated").closest("label"));
  selector.after(general);
  const add = $("addSegment").onclick;
  $("addSegment").onclick = () => {
    add();
    inspectedSectionId = config.segments.at(-1)?.id || "";
    updateArrangementSelection();
  };
  updateArrangementSelection();
}
function updateArrangementSelection() {
  const selector = $("section-picker");
  if (!selector) return;
  if (!config.segments.some((row) => row.id === inspectedSectionId))
    inspectedSectionId = config.segments[0]?.id || "";
  selector.replaceChildren(
    ...config.segments.map((row, index) => {
      const button = node("button", "", row.name || "Section " + (index + 1));
      button.type = "button";
      button.dataset.sectionId = row.id;
      button.title = "Select section, or drop a piece here to move it into this section";
      const select = () => {
        inspectedSectionId = row.id;
        showInspectedSection();
      };
      button.onclick = select;
      button.ondragover = (event) => event.preventDefault();
      button.ondrop = (event) => {
        event.preventDefault();
        if (!drag) return;
        inspectedSectionId = row.id;
        dropInto(index);
      };
      return button;
    }),
  );
  showInspectedSection();
}
function showInspectedSection() {
  for (const button of $("section-picker").children)
    button.setAttribute("aria-pressed", String(button.dataset.sectionId === inspectedSectionId));
  for (const [index, card] of [...$("workspace").children].entries())
    card.hidden = config.segments[index]?.id !== inspectedSectionId;
}

function setupOverlayTools(overall, layout, canvas, playback, shortcuts) {
  const shelf = node("div", "designer-tools");
  overall.firstElementChild.textContent = "Overlay style";
  shelf.append($("designer-presets"), overall, layout, canvas, playback, shortcuts);
  for (const section of shelf.querySelectorAll(":scope > details, #preset-library")) {
    section.open = false;
    section.name = "overlay-tools";
  }
  $("designer-tasks").prepend(shelf);
  document.addEventListener("pointerdown", (event) => {
    if (!shelf.contains(event.target) && !event.target.closest("dialog,[role=listbox]")) {
      const opened = shelf.querySelector('details[name="overlay-tools"][open]');
      if (opened) opened.open = false;
    }
  });
  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
      const opened = shelf.querySelector('details[name="overlay-tools"][open]');
      if (opened) {
        opened.open = false;
        opened.firstElementChild.focus();
        event.stopImmediatePropagation();
      }
    },
    true,
  );
}
