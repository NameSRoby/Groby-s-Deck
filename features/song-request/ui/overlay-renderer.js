/**
 * Shared designer and OBS rendering engine.
 * DOM replacement is separate from clock/progress updates. Retain marquee identity
 * across unchanged metadata so playback ticks do not restart scrolling. Measure text
 * overflow after layout and wait for fonts where needed. Visibility timers are per
 * stage; one preview must not hide or reset another rendered overlay.
 */
// One renderer is embedded into both the designer and the OBS page at build time.
(function (root) {
  const visibility = new WeakMap();
  const resizeObservers = new WeakMap();
  const providerColors = {
    youtube: "#ff6978",
    tidal: "#c3d6f2",
    soundcloud: "#ff9655",
    spotify: "#6ed9aa",
    "apple-music": "#fa819c",
  };
  function trackVisibility(stage, config, current) {
    const item = current.candidate || current,
      key = JSON.stringify([item.provider, item.providerItemId, item.title, item.artists]),
      old = visibility.get(stage);
    const pausedSince =
      current.status === "paused"
        ? old?.key === key && old.status === "paused"
          ? old.pausedSince
          : Date.now()
        : 0;
    visibility.set(stage, { key, status: current.status, pausedSince, config });
  }
  function updateVisibility(stage) {
    const state = visibility.get(stage);
    if (!state) return;
    const c = state.config,
      preview = stage.id === "preview" && stage.dataset.testVisibility !== "true";
    const hidden =
      !preview &&
      ((c.hidePaused &&
        state.status === "paused" &&
        Date.now() - state.pausedSince >= (c.pauseHideSeconds || 5) * 1000) ||
        (c.hideStopped && state.status === "stopped") ||
        (c.hideLoading && state.status === "loading"));
    stage.classList.toggle("behavior-hidden", Boolean(hidden));
    stage.setAttribute("aria-hidden", String(Boolean(hidden)));
  }
  const sizes = { small: 10, medium: 14, large: 19, display: 27 },
    artSizes = { small: 52, medium: 80, large: 110, display: 150 };
  const fonts = {
    system:
      '"Segoe UI","Yu Gothic UI",Meiryo,"Microsoft YaHei UI","Malgun Gothic",Arial,sans-serif',
    serif: 'Georgia,"Yu Mincho",serif',
    mono: 'Consolas,"MS Gothic",monospace',
    cjk: '"Yu Gothic UI",Meiryo,"Microsoft YaHei UI",sans-serif',
  };
  const node = (tag, cls, text) => {
    const n = document.createElement(tag);
    n.className = cls || "";
    if (text !== undefined) n.textContent = String(text);
    return n;
  };
  const rgba = (hex, opacity) =>
    "rgba(" +
    [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(",") +
    "," +
    opacity / 100 +
    ")";
  const clock = (ms) => {
    const s = Math.max(0, Math.floor(ms / 1000));
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  };
  function clockData(n, current) {
    n.dataset.playbackClock = "";
    n.dataset.position = String(current.positionMs || 0);
    n.dataset.duration = String(current.durationMs || 0);
    n.dataset.observed = String(current.observedAt || Date.now());
    n.dataset.status = current.status || "";
    return n;
  }
  const colorPointFills = new Map();
  function colorPointFill(points, width, height, opacity) {
    const aspect = width / height;
    const key = JSON.stringify([points, aspect, opacity]);
    if (colorPointFills.has(key)) return colorPointFills.get(key);
    const canvas = node("canvas");
    canvas.width = canvas.height = 32;
    const context = canvas.getContext("2d");
    if (!context) return "";
    const image = context.createImageData(canvas.width, canvas.height);
    const colors = points.map((point) => {
      const color = parseInt(point.color.slice(1), 16);
      return {
        x: point.x / 100,
        y: point.y / 100,
        rgb: [color >> 16, (color >> 8) & 255, color & 255],
      };
    });
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        const rgb = [0, 0, 0];
        let weights = 0;
        for (const point of colors) {
          const dx = (x / (canvas.width - 1) - point.x) * aspect;
          const dy = y / (canvas.height - 1) - point.y;
          const weight = 1 / Math.max(0.00001, dx * dx + dy * dy);
          weights += weight;
          for (let channel = 0; channel < 3; channel++) rgb[channel] += weight * point.rgb[channel];
        }
        const offset = (y * canvas.width + x) * 4;
        for (let channel = 0; channel < 3; channel++)
          image.data[offset + channel] = rgb[channel] / weights;
        image.data[offset + 3] = (255 * opacity) / 100;
      }
    }
    context.putImageData(image, 0, 0);
    const fill = 'url("' + canvas.toDataURL() + '")';
    if (colorPointFills.size >= 64) colorPointFills.delete(colorPointFills.keys().next().value);
    colorPointFills.set(key, fill);
    return fill;
  }
  function gradientFill(gradient, frame, opacity) {
    const points = gradient?.points || [];
    if (points.length < 2) return "";
    const width = frame?.width || 320,
      height = frame?.height || 100;
    const color = (point) => rgba(point.color, opacity);
    if (gradient.mode === "points") return colorPointFill(points, width, height, opacity);
    const first = points[0],
      last = points.at(-1);
    const offset = (point) => [
      ((point.x - first.x) * width) / 100,
      ((point.y - first.y) * height) / 100,
    ];
    const [dx, dy] = offset(last),
      distance = Math.max(1, Math.hypot(dx, dy));
    if (gradient.mode === "radial") {
      const stops = points
        .map((point) => ({ point, stop: (100 * Math.hypot(...offset(point))) / distance }))
        .sort((a, b) => a.stop - b.stop);
      return `radial-gradient(circle ${distance}px at ${first.x}% ${first.y}%, ${stops.map(({ point, stop }) => color(point) + " " + stop + "%").join(", ")})`;
    }
    const ux = dx === 0 && dy === 0 ? 1 : dx / distance,
      uy = dy / distance;
    const length = Math.abs(width * ux) + Math.abs(height * uy);
    const stops = points
      .map((point) => ({
        point,
        stop: 50 + ((point.x - 50) * width * ux + (point.y - 50) * height * uy) / length,
      }))
      .sort((a, b) => a.stop - b.stop);
    return `linear-gradient(${(Math.atan2(ux, -uy) * 180) / Math.PI}deg, ${stops.map(({ point, stop }) => color(point) + " " + stop + "%").join(", ")})`;
  }
  function update(stage) {
    updateVisibility(stage);
    stage.querySelectorAll("[data-playback-clock]").forEach((n) => {
      const d = n.dataset,
        duration = Number(d.duration),
        base = Number(d.position),
        position = Math.min(
          duration || Infinity,
          base + (d.status === "playing" ? Math.max(0, Date.now() - Number(d.observed)) : 0),
        );
      if (n.classList.contains("playbackRemaining") || n.classList.contains("playbackTime")) {
        const mode =
          d.clockMode ||
          (n.classList.contains("playbackRemaining")
            ? "remaining"
            : visibility.get(stage)?.config.remainingTime
              ? "remaining-total"
              : "elapsed-total");
        const value =
          mode === "total"
            ? clock(duration)
            : mode.startsWith("remaining")
              ? "-" + clock(Math.ceil(Math.max(0, duration - position) / 1000) * 1000)
              : clock(position);
        n.textContent = duration
          ? value + (mode.endsWith("-total") ? " / " + clock(duration) : "")
          : "";
      } else
        n.style.width = duration
          ? Math.min(100, Math.max(0, (position / duration) * 100)) + "%"
          : "0%";
    });
  }
  function block(raw, item, current, next, config) {
    if (raw.enabled === false) return null;
    let n;
    const kind = raw.kind;
    if (kind === "label") n = node("div", "label", "NOW PLAYING");
    else if (kind === "title") {
      n = node("div", "titleViewport title");
      const track = node("div", "marqueeTrack");
      track.append(node("h1", "", item.title || "Untitled"));
      n.append(track);
    } else if (kind === "artists") {
      n = node("div", "artists muted artistViewport");
      const track = node("div", "artistTrack");
      track.append(node("p", "", (item.artists || []).join(", ")));
      n.append(track);
    } else if (kind === "album") {
      if (!item.album) return null;
      n = node("p", "album muted", item.album);
    } else if (kind === "artwork") {
      n = node("div", "artwork");
      if (item.artworkUrl) {
        const img = node("img");
        img.style.objectFit = raw.style?.artFit === "contain" ? "contain" : "cover";
        img.src = item.artworkUrl;
        img.alt = "";
        img.referrerPolicy = "no-referrer";
        n.append(img);
      }
    } else if (kind === "provider")
      n = node(
        "div",
        "provider",
        String(item.provider || current.provider || current.source || "").toUpperCase(),
      );
    else if (kind === "meta" || kind === "time") {
      n = node("div", "meta");
      if (kind === "meta")
        n.append(
          node(
            "span",
            "",
            String(item.provider || current.provider || current.source || "").toUpperCase(),
          ),
        );
      const timer = clockData(node("span", "playbackTime"), current);
      timer.dataset.clockMode = raw.style?.clockMode || "";
      n.append(timer);
    } else if (kind === "remaining") {
      n = clockData(node("div", "meta playbackRemaining"), current);
      n.dataset.clockMode = raw.style?.clockMode || "";
      n.setAttribute("aria-label", raw.style?.clockMode ? "Playback time" : "Time remaining");
    } else if (kind === "progress") {
      n = node("div", "bar progress");
      n.append(clockData(node("span", "playbackProgress"), current));
      n.firstElementChild.style.marginLeft = raw.style?.barDirection === "reverse" ? "auto" : "";
    } else if (kind === "queue") {
      if (!next.length) return null;
      n = node("div", "queue", "NEXT  //  " + next.slice(0, raw.count || 3).join("  /  "));
    } else return null;
    n.classList.add("block", "pv");
    n.dataset.blockId = raw.id;
    const s = raw.style || {},
      target =
        kind === "title" ? n.querySelector("h1") : kind === "artists" ? n.querySelector("p") : n;
    if (kind === "title" || kind === "artists")
      n.classList.add("overflow-" + (s.overflowMode || config.titleMode || "scroll"));
    if (s.align) {
      n.style.textAlign = s.align;
      if (["title", "artists", "remaining"].includes(kind)) n.dataset.textAlign = s.align;
    }
    if (sizes[s.size]) {
      if (kind === "artwork")
        n.style.setProperty("--oart", (artSizes[s.size] * config.scale) / 100 + "px");
      else if (kind === "progress")
        n.style.height = { small: 4, medium: 7, large: 10, display: 14 }[s.size] + "px";
      else target.style.fontSize = (sizes[s.size] * config.scale) / 100 + "px";
    }
    if (fonts[s.font]) target.style.fontFamily = fonts[s.font];
    if (s.color) {
      target.style.color = s.color;
      if (kind === "progress") n.firstElementChild.style.background = s.color;
    }
    if (s.bold) target.style.fontWeight = "800";
    if (s.italic) target.style.fontStyle = "italic";
    if (s.uppercase) target.style.textTransform = "uppercase";
    if (config.layoutMode === "canvas" && raw.frame) {
      place(n, raw.frame);
      if (raw.stack) n.style.zIndex = raw.stack;
      // Keep the saved frame in overlay pixels. Render the contents at their
      // original logical size, then scale the whole block, including nested
      // title tracks, artwork, and progress fill. This survives save/reload and
      // uses the same representation in OBS and the designer.
      const scale = Math.max(0.05, Math.min(20, Number(raw.contentScale) || 1));
      n.style.width = raw.frame.width / scale + "px";
      n.style.height = raw.frame.height / scale + "px";
      n.style.transformOrigin = "0 0";
      n.style.transform = "scale(" + scale + ")";
    }
    if (raw.gradient && !["progress", "artwork"].includes(kind)) {
      const scale = raw.contentScale || 1;
      const fill = gradientFill(
        raw.gradient,
        raw.frame && { width: raw.frame.width / scale, height: raw.frame.height / scale },
        100,
      );
      if (fill) {
        target.style.backgroundImage = fill;
        target.style.backgroundClip = "text";
        target.style.backgroundSize = "100% 100%";
        target.style.webkitTextFillColor = "transparent";
        target.style.textShadow = "none";
      }
    }
    return n;
  }
  function marquee(stage) {
    stage.querySelectorAll(".overflow-scroll").forEach((view) => {
      const track = view.firstElementChild,
        title = track?.firstElementChild,
        width = Math.ceil(title?.scrollWidth || 0),
        available = view.clientWidth;
      if (!available || !width) return;
      const measurement = available + ":" + width;
      if (view.dataset.marqueeReady === measurement) return;
      view.dataset.marqueeReady = measurement;
      view.classList.remove("scrolling");
      track.querySelectorAll("[aria-hidden]").forEach((n) => n.remove());
      if (width <= available + 1) return;
      const gap = Math.max(28, available * 0.12),
        distance = width + gap,
        copy = title.cloneNode(true);
      copy.setAttribute("aria-hidden", "true");
      track.append(copy);
      view.style.setProperty("--marquee-gap", gap + "px");
      view.style.setProperty("--marquee-distance", distance + "px");
      view.style.setProperty("--marquee-duration", Math.max(8, distance / 32) + "s");
      view.classList.add("scrolling");
    });
  }
  function place(n, f) {
    n.classList.add("positioned");
    Object.assign(n.style, {
      left: f.x + "px",
      top: f.y + "px",
      width: f.width + "px",
      height: f.height + "px",
    });
  }
  function renderHierarchy(stage, c, clips) {
    const shapes = new Map(
      [...stage.children]
        .filter((el) => el.dataset.segmentId)
        .map((el) => [el.dataset.segmentId, el]),
    );
    const widgets = new Map(
      [...stage.querySelectorAll("[data-block-id]")].map((el) => [el.dataset.blockId, el]),
    );
    const items = c.segments.flatMap((row) => [row, ...row.blocks]);
    const children = new Map();
    for (const layer of items) {
      const key = layer.parent || "";
      if (!children.has(key)) children.set(key, []);
      children.get(key).push(layer);
    }
    function hasContent(id) {
      return (children.get(id) || []).some(
        (layer) => layer.enabled !== false && (widgets.has(layer.id) || hasContent(layer.id)),
      );
    }
    const ordered = [],
      seen = new Set();
    function walk(id, clip) {
      for (const layer of (children.get(id) || []).sort(
        (a, b) => (a.stack || 0) - (b.stack || 0),
      )) {
        if (
          layer.enabled === false ||
          seen.has(layer.id) ||
          (layer.hideWhenEmpty && !hasContent(layer.id))
        )
          continue;
        seen.add(layer.id);
        const element = shapes.get(layer.id) || widgets.get(layer.id);
        const f = layer.frame;
        if (element && f) {
          element.style.zIndex = String(ordered.length + 1);
          if (layer.blocks && layer.style?.opacity === 0) element.style.opacity = "0";
          if (clip) clips.set(element, clip);
          if (layer.kind) {
            const owner = node("div", element.parentElement.className + " overlay-independent");
            owner.dataset.layerOwner = element.parentElement.dataset.layerOwner || "";
            owner.append(element);
            ordered.push(owner);
          } else ordered.push(element);
        }
        let next = clip;
        if (!layer.freeform && f)
          next = {
            left: Math.max(f.x, clip?.left ?? -Infinity),
            top: Math.max(f.y, clip?.top ?? -Infinity),
            right: Math.min(f.x + f.width, clip?.right ?? Infinity),
            bottom: Math.min(f.y + f.height, clip?.bottom ?? Infinity),
          };
        walk(layer.id, next);
      }
    }
    walk("", null);
    stage.replaceChildren(...ordered);
  }
  function render(stage, config, current, rows = [], theme = {}, options = {}) {
    const c = { ...config };
    if (c.followAppColors !== false) {
      for (const [key, source] of Object.entries({
        accent: "accent",
        surface: "surface",
        text: "text",
        muted: "muted",
      }))
        if (/^#[0-9a-f]{6}$/i.test(theme[source] || "")) c[key] = theme[source];
    }
    const provider = (current.candidate || current).provider;
    const source = c.providerColors ? "provider" : c.accentSource || "theme";
    if (source === "custom") c.accent = config.accent;
    if (["provider", "artwork"].includes(source) && providerColors[provider])
      c.accent = providerColors[provider];
    trackVisibility(stage, c, current);
    const vars = {
      owidth: c.width + "px",
      oheight: c.height + "px",
      oscale: c.scale / 100,
      ogap: c.gap + "px",
      obgap: c.blockGap + "px",
      opad: c.padding + "px",
      oradius: c.radius + "px",
      oedge: c.accentWidth + "px",
      oshadow: c.shadow / 100,
      oaccent: c.accent,
      osurface: rgba(c.surface, c.opacity),
      otext: c.text,
      omuted: c.muted,
      ofont: fonts[c.font] || fonts.system,
      oart: ((c.artworkSize || 110) * c.scale) / 100 + "px",
      oborder: (c.borderWidth || 0) + "px",
      oborderColor: c.borderColor || c.accent,
    };
    for (const [key, value] of Object.entries(vars)) stage.style.setProperty("--" + key, value);
    const idClass = stage.id === "preview" ? "preview" : "stage";
    stage.className =
      idClass +
      " song-overlay skin-" +
      (c.skin || "classic") +
      " " +
      c.flow +
      " " +
      c.anchor +
      " content-" +
      c.contentAlign +
      " edge-" +
      (c.accentPosition || "left") +
      " title-" +
      (c.titleMode || "scroll") +
      (c.separated ? " separated" : "") +
      (c.autoHeight ? "" : " height-fixed");
    stage.classList.toggle("canvas-layout", c.layoutMode === "canvas");
    stage.classList.toggle("hierarchical-layout", c.hierarchy === true);
    stage.classList.toggle("accent-fade", c.colorFade === true);
    stage.classList.add("surface-" + (c.surfaceEffect || "preset"));
    const item = current.candidate || current,
      next = rows.filter((r) => r.id !== current.entryId).map((r) => r.candidate?.title || r.query);
    if (source === "artwork") root.SongOverlayPalette?.apply(stage, item.artworkUrl);
    else root.SongOverlayPalette?.clear(stage);
    stage.replaceChildren(
      ...c.segments
        .filter((s) => s.enabled)
        .map((s) => {
          const n = node(
            "section",
            "segment preview-segment " +
              s.direction +
              " " +
              s.size +
              " align-" +
              s.align +
              (s.wrap === false ? " no-wrap" : ""),
          );
          n.dataset.segmentId = s.id;
          n.append(
            ...s.blocks
              .filter((b) => c.layoutMode !== "canvas" || !b.absolute)
              .map((b) => block(b, item, current, next, c))
              .filter(Boolean),
          );
          const style = s.style || {};
          const gradient = gradientFill(s.gradient, s.frame, style.opacity ?? c.opacity);
          if (style.surface || (style.opacity !== null && style.opacity !== undefined))
            n.style.background = rgba(style.surface || c.surface, style.opacity ?? c.opacity);
          if (gradient) {
            n.style.backgroundColor = "transparent";
            n.style.backgroundImage = gradient;
            n.style.backgroundSize = "100% 100%";
          }
          if (style.accent) n.style.borderLeftColor = style.accent;
          for (const [key, prop] of Object.entries({
            padding: "padding",
            radius: "borderRadius",
            accentWidth: "borderLeftWidth",
          }))
            if (style[key] !== null && style[key] !== undefined) n.style[prop] = style[key] + "px";
          if (style.accentWidth) n.style.borderLeftStyle = "solid";
          return n;
        })
        .filter((n) => n.childElementCount || c.layoutMode === "canvas"),
    );
    const hierarchyClips = new WeakMap();
    if (c.layoutMode === "canvas") {
      // Empty shapes are useful surfaces and must also be visible in OBS.
      for (const s of c.segments.filter((s) => s.enabled)) {
        let n = [...stage.children].find((n) => n.dataset.segmentId === s.id);
        if (!n) {
          n = node("section", "segment preview-segment");
          n.dataset.segmentId = s.id;
          stage.append(n);
        }
        if (s.frame) place(n, s.frame);
        if (s.stack) n.style.zIndex = s.stack;
        n.classList.add("shape-" + (s.shape || "rectangle"));
        if (!s.gradient && (c.hierarchy || s.style?.surface || !s.blocks.length)) {
          const opacity = s.style?.opacity ?? c.opacity;
          n.style.backgroundColor = rgba(s.style?.surface || c.surface, opacity);
          if (c.hierarchy && c.surfaceEffect === "glass" && opacity > 0) {
            n.classList.add("glass-panel");
            n.style.setProperty("--glass-reflection", rgba("#ffffff", opacity * 0.09));
            n.style.setProperty(
              "--glass-accent",
              rgba(s.style?.accent || c.accent, opacity * 0.16),
            );
            n.style.setProperty("--glass-edge", rgba("#ffffff", opacity * 0.19));
          }
        }
      }
      // Restore layer order even when some surfaces contain no information.
      for (const s of c.segments) {
        const n = [...stage.children].find((n) => n.dataset.segmentId === s.id);
        if (n) stage.append(n);
        const independent = s.blocks
          .filter((entry) => entry.absolute)
          .map((entry) => block(entry, item, current, next, c))
          .filter(Boolean);
        if (independent.length) {
          const owner = node(
            "div",
            "segment overlay-independent " + s.direction + " align-" + s.align,
          );
          owner.dataset.layerOwner = s.id;
          owner.append(...independent);
          stage.append(owner);
        }
      }
      if (c.hierarchy) renderHierarchy(stage, c, hierarchyClips);
    }
    if (c.layoutMode === "canvas")
      for (const segment of c.segments) {
        const layer = [...stage.children].find((n) => n.dataset.segmentId === segment.id);
        for (const [data, element] of [
          [segment, layer],
          ...segment.blocks.map((block) => [
            block,
            (block.absolute ? stage : layer)?.querySelector('[data-block-id="' + block.id + '"]'),
          ]),
        ]) {
          if (!element || !data.frame) continue;
          const clip = hierarchyClips.get(element);
          if (!clip && !data.crop) continue;
          const { x, y, width, height } = data.frame,
            crop = data.crop || {};
          const top = Math.max(crop.top || 0, clip ? clip.top - y : 0);
          const right = Math.min(width - (crop.right || 0), clip ? clip.right - x : width);
          const bottom = Math.min(height - (crop.bottom || 0), clip ? clip.bottom - y : height);
          const left = Math.max(crop.left || 0, clip ? clip.left - x : 0);
          const scale = data.contentScale || 1;
          element.style.clip = `rect(${top / scale}px, ${Math.max(left, right) / scale}px, ${Math.max(top, bottom) / scale}px, ${left / scale}px)`;
        }
      }
    resizeObservers.get(stage)?.disconnect();
    const observer = new ResizeObserver(() => marquee(stage));
    resizeObservers.set(stage, observer);
    stage.querySelectorAll(".titleViewport,.artistViewport").forEach((n) => observer.observe(n));
    document.fonts?.ready.then(() => marquee(stage));
    if (options.animate && c.motion !== "off") stage.classList.add(c.motion);
    stage.classList.toggle("hidden", !stage.childElementCount);
    update(stage);
    requestAnimationFrame(() => requestAnimationFrame(() => marquee(stage)));
  }
  root.SongOverlayRenderer = {
    render,
    update,
    marquee,
    clockData,
    observe: trackVisibility,
    reset: (stage) => visibility.delete(stage),
  };
})(window);
