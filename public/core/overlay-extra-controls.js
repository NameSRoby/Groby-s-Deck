/** Compact, editable controls for record, game and schedule widgets. */
/* global OverlayGameRules, OverlayRecordFormat, OverlayBoardControls */
globalThis.OverlayExtraControls = (a, { host, num, select, check, field }) => {
  const note = (text) => {
    const p = document.createElement("small");
    p.textContent = text;
    host.append(p);
  };
  const board = OverlayBoardControls(a, { host, num, select, check, field }, button, note);
  function button(name, fn) {
    const b = document.createElement("button");
    b.textContent = name;
    b.type = "button";
    b.onclick = async () => {
      b.disabled = true;
      try {
        await fn();
      } catch (e) {
        a.notice(e.message);
      } finally {
        b.disabled = false;
      }
    };
    host.append(b);
    return b;
  }
  function entries(w, title, max) {
    const label = document.createElement("label"),
      input = document.createElement("input");
    input.id = "overlay-list-" + w.id;
    input.setAttribute("aria-label", title);
    label.textContent = title + " (Enter to add)";
    label.append(input);
    host.append(label);
    void import("/pill-input.js").then(({ createPillInput }) => {
      if (!host.contains(label)) return;
      let ready = false;
      const pills = createPillInput(input, {
        label: title,
        maxItems: max,
        maxLength: 200,
        onChange: (values) => {
          if (ready)
            a.change(() => {
              w.items = values;
            }, false);
        },
      });
      pills.set(w.items);
      ready = true;
    });
  }
  function schedule(w) {
    field("Schedule timezone (for example Europe/Lisbon)", "timezone");
    const table = document.createElement("div");
    table.className = "scheduleEntries";
    const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    w.schedule.forEach((row, index) => {
      const line = document.createElement("div"),
        day = document.createElement("select"),
        time = document.createElement("input"),
        title = document.createElement("input"),
        remove = document.createElement("button");
      days.forEach((name, i) => day.append(new Option(name, String(i))));
      day.value = String(row.day);
      day.setAttribute("aria-label", "Day " + (index + 1));
      time.type = "time";
      time.value = row.time;
      time.required = true;
      time.setAttribute("aria-label", "Time " + (index + 1));
      title.value = row.title;
      title.maxLength = 100;
      title.setAttribute("aria-label", "Stream title " + (index + 1));
      const update = () => {
        if (!time.reportValidity()) return;
        a.change(() => {
          w.schedule[index] = { day: Number(day.value), time: time.value, title: title.value };
        }, false);
      };
      day.onchange = time.onchange = title.onchange = update;
      remove.textContent = "Remove";
      remove.onclick = () => a.change(() => w.schedule.splice(index, 1));
      line.append(day, time, title, remove);
      table.append(line);
    });
    host.append(table);
    button("Add schedule entry", () =>
      a.change(() => {
        if (w.schedule.length >= 28) throw Error("Use up to 28 weekly entries.");
        w.schedule.push({ day: 0, time: "18:00", title: "Live stream" });
      }),
    );
    note(
      "An editable weekly schedule, independent of Twitch's schedule. Times use the timezone you choose.",
    );
  }
  function game(w) {
    const controls = document.createElement("div");
    controls.className = "gameControls";
    const run = async (operation, input) => a.gameControl(w, operation, input);
    const b = (name, operation, input) => {
      const node = button(name, () => run(operation, input));
      controls.append(node);
    };
    if (w.type === "wheel") {
      const source = select("Wheel entries from", "entrySource", [
        ["manual", "My editable list"],
        ["chat", "Viewers joining through chat"],
      ]);
      const sourceChange = source.onchange;
      source.onchange = () => {
        sourceChange();
        a.draw();
      };
      if (w.entrySource === "manual") entries(w, "Wheel entries", 100);
      else {
        field("Join command", "joinCommand");
        b("Open entries", "collect");
        b("Close entries", "close-entries");
        note(
          "One entry per Twitch user, up to 100. Viewers type " +
            w.joinCommand +
            " while entries are open. Spinning closes entries.",
        );
      }
      num("Spin duration (seconds)", "spinSeconds", 1, 20);
      check("Remove the selected entry before the next spin", "removeWinner");
      b("Spin wheel", "spin");
      const palette = document.createElement("details"),
        summary = document.createElement("summary");
      summary.textContent = "Wheel colors";
      palette.append(summary);
      w.palette.forEach((value, index) => {
        const input = document.createElement("input");
        input.type = "color";
        input.value = value;
        input.setAttribute("aria-label", "Wheel color " + (index + 1));
        input.onchange = () =>
          a.change(() => {
            w.palette[index] = input.value;
          }, false);
        palette.append(input);
      });
      host.append(palette);
    }
    if (w.type === "chat-vote") {
      field("Vote title", "text");
      entries(w, "Voting choices", 10);
      field("Chat vote command", "votePrefix");
      num("Voting duration (seconds)", "duration", 1, 86400);
      b("Start vote", "start");
      b("Close vote", "close");
      note(
        "Viewers type the command and a choice number, for example !vote 2. One vote per Twitch user, up to 20,000 voters. App-sent replies never vote.",
      );
    }
    const finish = () => {
      b("Reset game", "reset");
      host.append(controls);
    };
    if (
      w.type === "challenge-board" &&
      (w.showEncounterTotals || w.customConditions.some(({ id }) => id === "caught"))
    )
      check("Show encounter totals", "showEncounterTotals");
    const target = document.createElement("p");
    target.className = "gameTarget";
    for (const text of [
      "Live controls affect the saved game. Choose Test game for a local rehearsal.",
      "Local test only. Game controls affect the sample.",
    ]) {
      const label = document.createElement("span");
      label.textContent = text;
      target.append(label);
    }
    if (OverlayGameRules.boardTypes.includes(w.type)) {
      host.append(target);
      board.content(w, run, finish);
    } else {
      host.append(target);
      finish();
    }
  }
  return {
    content(w) {
      if (w.type === "schedule") schedule(w);
      if (w.type === "speedrun") {
        check("Show current split", "speedrunSplit");
        check("Show comparison delta", "speedrunDelta");
        note(
          "Open LiveSplit Desktop on this Windows PC. LiveSplit supplies the time and split data.",
        );
      }
      if (w.type === "automation-timer") {
        const picker = select("Saved automation timer", "automationTimerId", [
          ["", "Loading timers…"],
        ]);
        picker.disabled = true;
        void a
          .request("/timers")
          .then(({ timers }) => {
            if (!host.contains(picker)) return;
            picker.replaceChildren(
              new Option("Choose a timer", ""),
              ...timers.map(({ id, name }) => new Option(name, id)),
            );
            if (w.automationTimerId && !timers.some(({ id }) => id === w.automationTimerId))
              picker.append(new Option("Saved timer unavailable", w.automationTimerId));
            picker.value = w.automationTimerId;
            picker.disabled = !timers.length;
          })
          .catch(() => {
            if (host.contains(picker))
              picker.replaceChildren(new Option("Could not load timers", ""));
          });
      }
      if (OverlayGameRules.types.includes(w.type)) game(w);
      if (w.type === "counter") {
        if (!a.workflowWidgetsReady) {
          field("Saved counter name", "counterName");
          return;
        }
        const rows = w.counterRows || [];
        const add = document.createElement("select"),
          addLabel = document.createElement("label");
        addLabel.append("Add a saved counter", add);
        add.append(new Option("Loading counters…", ""));
        add.disabled = true;
        host.append(addLabel);
        add.onchange = () => {
          if (!add.value || rows.length >= 12) return;
          const option = add.selectedOptions[0];
          a.change(() => {
            w.counterRows = [...rows, { key: add.value, label: option.dataset.label }];
          });
        };
        void a
          .request("/counters")
          .then(({ counters }) => {
            if (!host.contains(addLabel)) return;
            const available = counters.filter(
              (counter) => !rows.some((row) => row.key === counter.key),
            );
            add.replaceChildren(
              new Option(available.length ? "Choose a counter" : "No additional counters", ""),
            );
            for (const { key, label } of available) {
              const option = new Option(label === key ? key : label + " · " + key, key);
              option.dataset.label = label;
              add.append(option);
            }
            add.disabled = !available.length || rows.length >= 12;
          })
          .catch(() => {
            if (host.contains(addLabel))
              add.replaceChildren(new Option("Could not load saved counters", ""));
          });
        if (!rows.length) field("Saved counter name", "counterName");
        if (rows.length)
          select("Counter layout", "counterLayout", [
            ["list", "Stacked"],
            ["row", "Side by side"],
          ]);
        rows.forEach(({ key, label }, index) => {
          const row = document.createElement("div"),
            name = document.createElement("input"),
            caption = document.createElement("label");
          row.className = "counterEditorRow";
          name.value = label;
          name.maxLength = 32;
          name.setAttribute("aria-label", "Label for " + key);
          name.onchange = () =>
            a.change(() => {
              w.counterRows[index].label = name.value.trim();
            });
          caption.append(key, name);
          const remove = document.createElement("button");
          remove.type = "button";
          remove.textContent = "Remove";
          remove.setAttribute("aria-label", "Remove " + key);
          remove.onclick = () =>
            a.change(() => {
              w.counterRows.splice(index, 1);
            });
          row.append(caption, remove);
          host.append(row);
        });
      }
      if (w.type === "leaderboard") {
        select("Leaderboard source", "statSource", [
          ["stats", "Saved player stat"],
          ["watchtime", "Watchtime"],
          ["points", "Loyalty points"],
        ]);
        if (w.statSource === "stats")
          field("Saved stat name (for example xp or wins)", "statField");
        if (w.statSource === "watchtime")
          select("Watchtime display format", "watchtimeFormat", OverlayRecordFormat.formats);
        num("Maximum visible players", "maxItems", 1, 20);
        check("Show rank numbers", "showRank");
        note(
          w.statSource === "stats"
            ? "Shows existing player records. Use the same stat name as your command recipes."
            : w.statSource === "watchtime"
              ? "Shows recorded watchtime. Formatting only changes the display; months use 30 days and years use 365 days."
              : "Shows existing loyalty point balances in this channel.",
        );
      }
      if (w.type === "player-card") {
        field("Player Twitch username", "player");
        entries(w, "Saved stat names", 12);
        note(
          "Choose any saved numeric player fields. Viewing a new name does not create or change their record.",
        );
      }
      if (w.type === "redemptions") {
        num("Maximum visible redemptions", "maxItems", 1, 20);
        note(
          "Backfills pending rewards created through this app and receives new redemptions live. Twitch restricts reading older redemptions to rewards owned by this app. Viewer input is kept private.",
        );
      }
      if (w.type === "prediction")
        note(
          "Reads the current or latest Twitch prediction and its result. Enable Prediction widgets & events in Twitch Connection. This widget never opens or resolves a prediction.",
        );
      if (w.type === "soundboard") {
        num("Keep last played label (seconds, 0 = only while playing)", "lingerSeconds", 0, 60);
        note(
          "Shows native soundboard names. Last played stays for 3 seconds by default so short sounds remain visible. No extra audio player or output is started by the overlay.",
        );
      }
    },
    boardStyle: board.style,
    tileColors: board.tileColors,
  };
};
