/** Widget picker shared by mouse and keyboard. */
globalThis.setupOverlayCatalog = (a, addWidget) => {
  const $ = a.$;
  const keywords = {
    text: "title headline caption subtitle channel name lower third",
    countdown: "brb break timer starting soon be right back",
    image: "logo photo picture graphic",
    shape: "panel background rectangle camera frame",
    "now-playing": "song music track artist album artwork",
    goal: "progress bar target tracker",
    alerts: "notification pop up",
    clock: "time timezone",
  };
  function drawCatalog(preservePosition = false) {
    const host = $("widgetCatalog"),
      query = $("widgetSearch").value.trim().toLowerCase();
    const position = preservePosition === true ? host.scrollTop : 0;
    const focusedType =
      preservePosition === true && host.contains(document.activeElement)
        ? document.activeElement.dataset.widgetType
        : "";
    const catalog = a.catalog.some((row) => row.type === "challenge-board")
      ? [
          ...a.catalog,
          {
            type: "challenge-board",
            preset: "nuzlocke",
            name: "Nuzlocke encounter board",
            group: "Games",
            width: 720,
            height: 480,
          },
        ]
      : a.catalog;
    const words = query.split(/\s+/);
    host.replaceChildren();
    host.scrollTop = 0;
    let group = "";
    const groups = [
      "Static",
      "Music",
      "Labels",
      "Twitch",
      "Alerts",
      "Records",
      "Games",
      "Tools",
      "Custom",
    ];
    const selectedGroup =
      groups.includes($("widgetGroup").value) &&
      catalog.some((row) => row.group === $("widgetGroup").value)
        ? $("widgetGroup").value
        : "";
    $("widgetGroup").replaceChildren(
      new Option("All categories", ""),
      ...groups
        .filter((group) => catalog.some((row) => row.group === group))
        .map((group) => new Option(group, group)),
    );
    $("widgetGroup").value = selectedGroup;
    const choices = catalog
      .filter(
        (row) =>
          words.every((word) =>
            [row.name, row.group, keywords[row.type]].join(" ").toLowerCase().includes(word),
          ) &&
          (!selectedGroup || row.group === selectedGroup),
      )
      .sort(
        (a, b) => groups.indexOf(a.group) - groups.indexOf(b.group) || a.name.localeCompare(b.name),
      );
    for (const row of choices) {
      if (row.group !== group) {
        group = row.group;
        const title = document.createElement("h3");
        title.textContent = group;
        host.append(title);
      }
      const button = document.createElement("button");
      button.dataset.widgetType = row.preset || row.type;
      const name = document.createElement("span");
      name.textContent = row.name;
      button.append(name);
      if (row.requirement) {
        const hint = document.createElement("small");
        hint.id = "widget-requirement-" + row.type;
        hint.textContent = row.requirement;
        button.setAttribute("aria-label", row.name);
        button.setAttribute("aria-describedby", hint.id);
        button.append(hint);
      }
      button.onclick = () => {
        if (addWidget(row) !== false) $("catalogDialog").close();
      };
      host.append(button);
    }
    if (!choices.length) {
      const empty = document.createElement("p");
      empty.className = "catalogEmpty";
      empty.textContent = !a.catalogReady
        ? "Loading widgets…"
        : query
          ? "No matching widgets."
          : "No widgets available.";
      host.append(empty);
      if (a.catalogReady && (query || selectedGroup)) {
        const clear = document.createElement("button");
        clear.textContent = "Show all widgets";
        clear.onclick = () => {
          $("widgetSearch").value = "";
          $("widgetGroup").value = "";
          drawCatalog();
          $("widgetSearch").focus();
        };
        host.append(clear);
      }
    }
    $("catalogHelp").textContent =
      "You can design with sample data. Setup hints show what each live widget needs.";
    host.scrollTop = position;
    if (focusedType) {
      const focused = [...host.querySelectorAll("button")].find(
        (button) => button.dataset.widgetType === focusedType,
      );
      (focused || $("widgetSearch")).focus({ preventScroll: true });
    }
  }
  $("add").onclick = () => {
    drawCatalog();
    $("catalogDialog").showModal();
    $("widgetSearch").focus();
    void a
      .request()
      .then((result) => {
        a.catalog = result.catalog;
        if ($("catalogDialog").open) drawCatalog(true);
      })
      .catch((error) => a.notice(error.message));
  };
  $("widgetSearch").oninput = drawCatalog;
  $("widgetSearch").onkeydown = (event) => {
    if (!["Enter", "ArrowDown"].includes(event.key) || event.isComposing) return;
    const first = $("widgetCatalog").querySelector("button");
    if (!first) return;
    event.preventDefault();
    if (event.key === "Enter") first.click();
    else first.focus();
  };
  $("widgetGroup").onchange = drawCatalog;

  return drawCatalog;
};
