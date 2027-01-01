/** Inspector field validation and draft editing. */
globalThis.setupOverlayField = (a, host) => {
  function field(name, key, type = "text", options = {}) {
    const row = document.createElement("label"),
      input = document.createElement(
        type === "select" ? "select" : type === "textarea" ? "textarea" : "input",
      );
    row.textContent = name;
    input.setAttribute("aria-label", name);
    if (type === "select")
      for (const [value, title] of options.choices) input.append(new Option(title, value));
    else if (type !== "textarea") input.type = type;
    if (type === "number" || key === "counterName") input.required = true;
    if (key === "counterName") input.maxLength = 80;
    if (options.maxLength) input.maxLength = options.maxLength;
    if (options.min !== undefined) input.min = options.min;
    if (options.max !== undefined) input.max = options.max;
    if (options.step !== undefined) input.step = options.step;
    input.disabled = options.disabled === true;
    if (options.code) {
      input.className = "codeField";
      input.spellcheck = false;
    }
    input.dataset.field = key;
    const w = a.selected()[0],
      targetIds = a.selected().map((row) => row.id);
    const value = options.read ? options.read() : w[key];
    if (options.mixed) {
      input.placeholder = "Mixed";
      input.setAttribute("aria-description", "Selected layers have different values.");
    }
    if (type === "checkbox") {
      row.className = "check";
      input.checked = Boolean(value);
      input.indeterminate = options.mixed === true;
    } else input.value = value ?? "";
    input.onchange = () => {
      if (options.commit && type === "number") {
        if (input.value === "" && !input.validity.badInput) {
          input.value = options.read() ?? "";
          return;
        }
        if (input.validity.rangeUnderflow) input.value = input.min;
        if (input.validity.rangeOverflow) input.value = input.max;
      }
      if (key === "timezone") {
        try {
          new Intl.DateTimeFormat("en", { timeZone: input.value });
        } catch {
          input.setCustomValidity("Enter a timezone such as Europe/Lisbon or America/New_York.");
        }
      }
      if (["votePrefix", "joinCommand"].includes(key) && !/^![a-z0-9_]{1,23}$/i.test(input.value))
        input.setCustomValidity(
          "Use ! followed by letters, numbers or underscores, without spaces.",
        );
      if (key === "statField" && !/^[a-z][a-z0-9_]{0,23}$/i.test(input.value))
        input.setCustomValidity(
          "Use a stat name starting with a letter, with letters, numbers or underscores (up to 24 characters).",
        );
      if (key === "player" && input.value && !/^@?[a-z0-9_]{1,25}$/i.test(input.value))
        input.setCustomValidity("Enter a Twitch username, with or without @.");
      if (!input.reportValidity()) return;
      if (key === "fields")
        try {
          const parsed = JSON.parse(input.value);
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw Error();
        } catch {
          input.setCustomValidity('Use a JSON object, such as {"name":"Hello"}.');
          input.reportValidity();
          return;
        }
      input.setCustomValidity("");
      const nextValue =
        type === "checkbox"
          ? input.checked
          : type === "number" || type === "range"
            ? Number(input.value)
            : input.value;
      const targets = a.doc.widgets.filter((row) => targetIds.includes(row.id));
      if (options.commit) {
        options.commit(targets, nextValue);
        input.value = type === "number" ? (options.read() ?? "") : input.value;
        return;
      }
      if (!targets.some((row) => row[key] !== nextValue)) return;
      a.change(() => {
        for (const target of targets)
          target[key] =
            type === "checkbox"
              ? input.checked
              : type === "number" || type === "range"
                ? Number(input.value)
                : input.value;
      }, ["font", "goalSource", "goalTracking", "goalTargetCounter", "goalBar", "statSource", "creditsSource", "chatMode", "textEffect", "accentStyle"].includes(key));
    };
    // Preview copy while typing, with one undo step per focus session.
    let typing = false;
    input.onblur = () => {
      typing = false;
    };
    input.oninput = () => {
      input.setCustomValidity("");
      if (
        key !== "text" ||
        targetIds.length !== 1 ||
        !a.doc.widgets.includes(w) ||
        w.text === input.value
      )
        return;
      if (!typing) a.checkpoint();
      typing = true;
      w.text = input.value;
      a.draw(false);
    };
    row.append(input);
    host.append(row);
    return input;
  }
  return field;
};
