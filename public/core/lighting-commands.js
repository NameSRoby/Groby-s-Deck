/**
 * Lighting commands.
 * Developer context and change constraints:
 * docs/DEVELOPMENT.md#lighting-and-dynamic-effects
 */
(() => {
  const ui = window.RaveLinkCoreUi;
  if (!ui) return;
  const element = (id) => document.getElementById(id);
  let loading = null;
  let activeGuide = null;
  let format = "plain";
  let length = "compact";
  let part = 0;
  function formatted(text) {
    if (format === "plain") return [text];
    const lines = text.split("\n");
    if (format === "twitch")
      return [
        lines
          .map((line) => {
            if (!line) return "";
            const escaped = line
              .replace(/[\\`*_\[\]#]/g, "\\$&")
              .replaceAll("<", "&lt;")
              .replaceAll(">", "&gt;");
            return /^[A-Z][A-Z /’—-]+$/.test(line) ? `\n**${escaped}**\n` : `${escaped}  `;
          })
          .join("\n"),
      ];
    const chunks = [];
    let current = "";
    for (const line of lines) {
      const safe = line.replaceAll("`", "'").replaceAll("@", "@\u200b");
      for (let offset = 0; offset < Math.max(safe.length, 1); offset += 1750) {
        const slice = safe.slice(offset, offset + 1750);
        if (current.length + slice.length + 1 > 1800) {
          chunks.push(current);
          current = "";
        }
        current += `${slice}\n`;
      }
    }
    if (current) chunks.push(current);
    return chunks.map((chunk) => `\`\`\`text\n${chunk}\`\`\``);
  }
  function renderGuide() {
    if (!activeGuide) return;
    for (const key of ["compact", "detailed"]) {
      const chunks = formatted(activeGuide[key]);
      if (key === length) part = Math.min(part, chunks.length - 1);
      element(key + "LightCommands").textContent = chunks[key === length ? part : 0];
      document.querySelector(`[data-guide-card="${key}"]`).hidden = key !== length;
    }
    document
      .querySelectorAll("[data-guide-format]")
      .forEach((button) =>
        button.setAttribute("aria-pressed", String(button.dataset.guideFormat === format)),
      );
    document
      .querySelectorAll("[data-guide-length]")
      .forEach((button) =>
        button.setAttribute("aria-pressed", String(button.dataset.guideLength === length)),
      );
    const total = formatted(activeGuide[length]).length;
    element("lightGuideFormatHint").textContent =
      format === "discord"
        ? `Discord message ${part + 1} of ${total}. Copy each part in order.`
        : format === "twitch"
          ? "Markdown for a Twitch About panel. Use Plain text for a chat command."
          : "Plain text works in chat commands and unformatted notes.";
    element("lightGuideNextPart").hidden = total === 1;
    element("lightGuideNextPart").textContent =
      part + 1 === total ? "First message" : "Next message";
  }

  const unique = (values) => [...new Set(values)];
  const effectDescriptions = Object.freeze({
    cycle: "Hard steps through two to twelve colors; device latency is left unchanged.",
    fade: "Smoothly blends the whole selected route between two to twelve colors.",
    breathe: "Pulses the brightness of one color.",
    rainbow: "Moves a spread rainbow across saved fixture positions.",
    wave: "Moves a color gradient across saved fixture positions; without colors it uses a rainbow.",
    sweep: "Sends a directional bright pulse across saved fixture positions.",
    ripple: "Expands a bright pulse from the saved room origin.",
    chase: "Uses hard color steps with a configurable gap between fixtures.",
    rave: "Starts audio-reactive lighting using the selected music source, Rave settings and allowed fixtures. Requires Rave to be enabled in Music.",
  });

  function buildGuides({ routing, effects, fixtures, colorNames }) {
    const names = new Map(fixtures.map((row) => [row.id, row.name || row.id]));
    const fixtureNames = (ids) => ids.map((id) => names.get(id) || "Saved fixture");
    const describeRoute = (label, ids) =>
      `${label} (${ids.length}): ${fixtureNames(ids).join(", ") || "no fixtures"}`;
    const staticEnabled = routing.mode !== "off";
    const staticRules = (routing.rules || []).filter(
      (row) => row.enabled && row.fixtureIds?.length,
    );
    const baseRules = staticRules.filter((row) => !row.prefix);
    const prefixedRules = staticRules.filter((row) => row.prefix);
    const allStaticIds = unique(staticRules.flatMap((row) => row.fixtureIds));
    const dynamicEnabled = effects.enabled && effects.fixtureIds?.length;
    const activeEffects = effects.commands;
    const dynamicPrefixes = Object.entries(effects.prefixes || {}).reduce(
      (groups, [id, prefix]) => {
        (groups[prefix] ||= []).push(id);
        return groups;
      },
      Object.create(null),
    );
    colorNames.sort((a, b) => a.localeCompare(b));
    const descriptors = routing.parser?.allowDescriptors
      ? "light, lighter, pale, pastel, soft, dark, darker, deep, muted, dusty, desaturated, vivid, saturated, intense, warm, cool"
      : "disabled";
    const typo = routing.parser?.allowFuzzy ? "on" : "off";
    const defaultBrightness = routing.parser?.defaultBrightness || 100;
    const compact = ["GROBY’S DECK LIGHT COMMANDS"];
    if (staticEnabled && allStaticIds.length) {
      compact.push(
        "Color: <color> [1%-100%]",
        "Brightness only: <1%-100%>",
        "Power: on | off | all on | all off",
        "Random: random [1%-100%]",
        "Every routed light: all <color> [1%-100%]",
      );
      for (const rule of prefixedRules)
        compact.push(`${rule.name}: ${rule.prefix} <color> [1%-100%]`);
      compact.push("Examples: red | deep blue 60% | all warm white | random 40%");
    } else
      compact.push("Static viewer color commands are currently off or have no routed fixtures.");
    if (dynamicEnabled) {
      compact.push(
        "",
        "TWITCH CHAT EFFECTS",
        "Use these when Change lights is enabled for chat and no Channel Points reward is assigned.",
        ...activeEffects.map(({ command }) => "!" + command),
        "!rave [colors] [slow|normal|fast|aggressive] | !rave stop",
        "Rave requires the broadcaster to enable it and select an audio source in Music.",
        "Use !lights <prefix> <effect> to select a route, or !stop to end viewer effects.",
      );
      for (const prefix of Object.keys(dynamicPrefixes))
        compact.push(`Dynamic subset: ${prefix} <effect>`);
    } else compact.push("", "Dynamic viewer effects are currently off or have no routed fixtures.");

    const detailed = [
      "GROBY’S DECK LIGHT COMMANDS — ACTIVE GUIDE",
      "",
      "ROUTING RULE",
      "Commands can control only fixtures in the relevant saved route. Available, disabled, or unrouted fixtures remain unchanged.",
      "",
    ];
    if (staticEnabled && allStaticIds.length) {
      detailed.push(
        "STATIC COLORS AND BRIGHTNESS",
        "on | off                        Switch the default group. Add a prefix for a specific group.",
        "<color>                         Set the default no-prefix route.",
        "<color> <1%-100%>               Set a color and brightness.",
        "<1%-100%>                       Change brightness without changing color.",
        "random [1%-100%]                Pick a random RGB color.",
        "all <color> [1%-100%]           Set the union of every enabled static route.",
        "bright                           Set the default route to 100% brightness.",
        "dim                              Set the default route to 70% brightness.",
        "",
        "ACTIVE STATIC ROUTES",
      );
      for (const rule of baseRules)
        detailed.push(describeRoute("No prefix / default route", rule.fixtureIds));
      for (const rule of prefixedRules)
        detailed.push(
          describeRoute(`Prefix “${rule.prefix}” / ${rule.name}`, rule.fixtureIds),
          `  Example: ${rule.prefix} deep blue 60%`,
        );
      detailed.push(
        describeRoute("ALL static route", allStaticIds),
        "",
        `Default brightness when omitted: ${defaultBrightness}%`,
        `Typo matching: ${typo}`,
        `Color descriptors: ${descriptors}`,
        "",
        "STATIC EXAMPLES",
        "red",
        "deep blue 60%",
        "all warm white 80%",
        "random 40%",
        "50%",
        "",
      );
    } else
      detailed.push(
        "STATIC COLORS",
        "Static viewer color commands are currently off or have no routed fixtures.",
        "",
      );
    if (dynamicEnabled) {
      detailed.push(
        "DYNAMIC EFFECTS",
        ...(routing.parser?.allowFuzzy
          ? [
              "Use a unique first word of four or more letters as a shortcut. For example, holiday selects Holiday Lights when enabled.",
            ]
          : []),
        describeRoute("No prefix / ALL dynamic route", effects.fixtureIds),
        "Commands without a prefix affect every fixture above. A configured prefix selects only its subset.",
        "Colors must be separated with commas. Add fast, normal, or slow at the end; normal is used when omitted.",
        "",
      );
      for (const [prefix, ids] of Object.entries(dynamicPrefixes))
        detailed.push(describeRoute(`Dynamic prefix “${prefix}”`, ids));
      detailed.push("");
      detailed.push(
        "TWITCH CHAT EFFECTS",
        "Chat runs when Change lights is enabled and no Channel Points reward is assigned.",
        ...activeEffects.map(
          ({ command, description, id, name }) =>
            `!${command} — ${effectDescriptions[id] || description || name}`,
        ),
        "",
        "Room effects accept their command without colors to use the default palette. Animations also accept their name directly with !.",
        "Put a fixture prefix before the effect, for example !lights wall animate celebration.",
        `RAVE: ${effectDescriptions.rave}`,
      );
      detailed.push(
        "",
        "!rave [colors] [slow|normal|fast|aggressive]",
        "!rave stop                     End viewer-started Rave and restore the previous lighting.",
        "!stop                          End viewer effects on the default route.",
        "!lights all <effect>           Select the entire dynamic route.",
        "",
      );
    } else
      detailed.push(
        "DYNAMIC EFFECTS",
        "Dynamic viewer effects are currently off or have no routed fixtures.",
        "",
      );
    detailed.push(
      "AVAILABLE COLOR NAMES",
      colorNames.join(", ") || "No colors available.",
      "",
      "Hex values are available in direct operator controls. Viewer commands use saved color names, including colors taught through the configured Teach Color reward.",
    );
    return { compact: compact.join("\n"), detailed: detailed.join("\n") };
  }

  const panel = document.querySelector('[data-light-panel="commands"]');
  const retry = element("refreshLightCommands");
  const status = element("lightCommandsStatus");
  const copyButtons = [element("copyCompactLightCommands"), element("copyDetailedLightCommands")];
  for (const button of copyButtons) button.disabled = true;
  const visible = () => !document.hidden && !panel.hidden && !panel.closest("[data-panel]").hidden;
  let revision = 0;
  function load() {
    revision++;
    if (loading || !visible()) return loading;
    retry.hidden = true;
    status.textContent = "Checking saved commands...";
    for (const button of copyButtons) button.disabled = true;
    loading = (async () => {
      while (visible()) {
        const version = revision;
        try {
          const values = await ui.request("/twitch/lights/guide");
          if (version !== revision) continue;
          const guide = buildGuides(values);
          if (guide.compact !== activeGuide?.compact || guide.detailed !== activeGuide?.detailed) {
            activeGuide = guide;
            renderGuide();
          }
          status.textContent = "Guide ready. Copy checks the latest saved settings.";
          for (const button of copyButtons) button.disabled = false;
          return true;
        } catch (error) {
          if (version !== revision) continue;
          status.textContent = "Could not verify the guide. " + error.message;
          retry.hidden = false;
          return false;
        }
      }
      return false;
    })().finally(() => {
      loading = null;
    });
    return loading;
  }
  async function copy(id) {
    const before = element(id).textContent;
    if (!(await (loading || load())) || !visible()) return;
    if (before !== element(id).textContent) {
      status.textContent = "Commands changed. Review the updated guide before copying.";
      return;
    }
    try {
      await navigator.clipboard.writeText(before);
      status.textContent = "Copied to clipboard.";
    } catch {
      status.textContent = "Copy failed. Select the list and copy it manually.";
    }
  }
  retry.onclick = load;
  document.querySelectorAll("[data-guide-format]").forEach(
    (button) =>
      (button.onclick = () => {
        format = button.dataset.guideFormat;
        part = 0;
        renderGuide();
      }),
  );
  document.querySelectorAll("[data-guide-length]").forEach(
    (button) =>
      (button.onclick = () => {
        length = button.dataset.guideLength;
        part = 0;
        renderGuide();
      }),
  );
  element("lightGuideNextPart").onclick = () => {
    part = (part + 1) % formatted(activeGuide[length]).length;
    renderGuide();
  };
  element("copyCompactLightCommands").onclick = () => copy("compactLightCommands");
  element("copyDetailedLightCommands").onclick = () => copy("detailedLightCommands");
  new MutationObserver(load).observe(panel, { attributes: true, attributeFilter: ["hidden"] });
  for (const name of [
    "ravelink:main-tab",
    "ravelink:fixtures-changed",
    "ravelink:light-commands-changed",
    "focus",
  ])
    window.addEventListener(name, load);
  document.addEventListener("visibilitychange", load);
  if (visible()) void load();
})();
