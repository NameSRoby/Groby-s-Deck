/** Update steps and the status reported by the Windows launcher. */
globalThis.initCoreUpdates = ({ byId, request }) => {
  const status = byId("updateStatus");
  const notice = byId("updateNotice");
  const progress = byId("updateProgress");
  const checkOnLaunch = byId("checkUpdatesOnLaunch");
  const check = byId("checkForUpdate");
  const download = byId("downloadUpdate");
  const install = byId("applyUpdate");
  const installer = byId("updateInstaller");
  const rollback = byId("rollbackUpdate");
  let current;
  let busy = false;
  let timer;
  let revision = 0;
  let reconnectUntil = 0;
  let preparingSince;

  const working = () =>
    current?.checking ||
    current?.downloading ||
    ["preparing", "restarting"].includes(current?.operation?.phase);
  const read = () =>
    request("/system/update/status", { cache: "no-store", signal: AbortSignal.timeout(8000) });
  const post = (action, body = {}) =>
    request("/system/update/" + action, { method: "POST", body: JSON.stringify(body) });

  function controls() {
    const locked = busy || working();
    check.disabled = locked;
    checkOnLaunch.disabled = locked || !current;
    const ready =
      current?.staged?.verified &&
      (!current.latest?.available || current.latest.version === current.staged.version);
    install.hidden = locked || !(current?.canRestart && ready);
    install.disabled = locked;
    download.hidden =
      locked || !current?.canRestart || ready || current.latest?.available === false;
    download.textContent = current?.latest?.available
      ? "Download " + current.latest.version
      : "Update now";
    download.disabled = locked;
    installer.hidden =
      locked || Boolean(current?.canRestart && current.operation?.phase !== "failed");
    installer.href =
      current?.latest?.installerUrl || "https://github.com/NameSRoby/Groby-s-Deck/releases/latest";
    rollback.disabled = locked || !current?.canRestart || !current.rollback;
  }

  function message(title, text, failed = false) {
    status.textContent = title;
    notice.textContent = text;
    notice.classList.toggle("bad", failed);
  }

  function render(value) {
    current = value;
    byId("installedVersion").textContent = value.currentVersion || "Unknown";
    byId("latestVersion").textContent = value.latest?.version || "Not checked";
    byId("stagedVersion").textContent = value.staged?.version || "None";
    byId("rollbackVersion").textContent = value.rollback?.version || "None";
    checkOnLaunch.checked = value.checkOnLaunch === true;
    const phase = value.operation?.phase;
    progress.hidden = !(value.downloading || value.checking || working());
    const { received, total } = value.progress || {};
    if (value.downloading && total > 0) {
      progress.max = total;
      progress.value = received;
    } else progress.removeAttribute("value");

    if (phase !== "preparing") preparingSince = undefined;
    const target = value.operation?.version;
    if (phase === "restarting") {
      message(
        "Restarting",
        "Restart requested. The app will close and reopen automatically. No further click is needed.",
      );
    } else if (phase === "preparing") {
      preparingSince ??= Date.now();
      const seconds = Math.floor((Date.now() - preparingSince) / 1000);
      const detail =
        value.operation.action === "Rollback"
          ? "Checking your recovery snapshot."
          : "Unpacking files and backing up your current version.";
      message(
        "Preparing · " + seconds + "s",
        detail + " Keep the app open. It will restart automatically when ready.",
      );
    } else if (value.downloading) {
      message(
        total > 0 ? "Downloading · " + Math.floor((100 * received) / total) + "%" : "Downloading",
        "Verifying the download. You choose when to restart.",
      );
    } else if (value.checking) {
      message("Checking", "Checking for stable releases…");
    } else if (value.hosted && !value.canRestart) {
      message(
        "Launcher update required",
        "Run the Windows installer in your existing installation folder to update the launcher and keep your settings.",
      );
    } else if (phase === "failed" || phase === "rolled-back") {
      message(
        phase === "rolled-back" ? "Previous version restored" : "Update failed",
        "Check runtime/updates/update.log. Retry here or run the Windows installer in your existing folder after exiting the app.",
        true,
      );
    } else if (value.lastError) {
      message(
        "Check failed",
        "Could not check for updates. " + value.lastError.replaceAll("_", " "),
        true,
      );
    } else if (value.staged?.verified) {
      message(
        "Ready to install",
        "Version " +
          value.staged.version +
          " is verified. " +
          (value.canRestart
            ? "Save your work, then choose Restart to install when ready. You can keep working until then."
            : "Use the Windows installer to update."),
      );
    } else if (value.stagedInvalid) {
      message(
        "Download needs verification",
        "The staged update changed or uses an older verification record. Download the update again.",
        true,
      );
    } else if (value.latest?.available) {
      message("Update available", "Version " + value.latest.version + " is ready to download.");
    } else if (!value.latest && (phase === "installed" || phase === "restored")) {
      message(
        phase === "installed" ? "Update installed" : "Version restored",
        "Groby’s Deck " + target + " is running.",
      );
    } else if (value.latest) {
      message("Up to date", "You have the latest stable release.");
    } else {
      message(
        "Not checked",
        value.canRestart
          ? "Update now downloads the latest release. You choose when to restart."
          : "Check for a stable release.",
      );
    }
    reconnectUntil = 0;
    controls();
  }

  function poll() {
    clearTimeout(timer);
    if (!busy && !working()) return;
    timer = setTimeout(async () => {
      const started = revision;
      try {
        const value = await read();
        if (
          revision === started &&
          (!busy || value.downloading || value.checking || value.operation?.phase === "preparing")
        )
          render(value);
      } catch {
        if (revision === started && !busy) {
          reconnectUntil ||= Date.now() + 90000;
          if (Date.now() >= reconnectUntil) {
            current = null;
            progress.hidden = true;
            reconnectUntil = 0;
            message(
              "Waiting for the app",
              "Connection lost. Reopen the app from Windows to check progress. If the update failed, exit the app and run Setup in the same folder.",
              true,
            );
            controls();
          }
        }
      }
      poll();
    }, 1000);
  }

  async function run(task, title, text, failure) {
    if (busy || working()) return;
    revision++;
    busy = true;
    progress.removeAttribute("value");
    progress.hidden = false;
    message(title, text);
    controls();
    poll();
    try {
      render(await task());
    } catch (error) {
      if (current) {
        current.downloading = false;
        current.checking = false;
      }
      progress.hidden = true;
      checkOnLaunch.checked = current?.checkOnLaunch === true;
      message(
        current ? "Try again" : "Unavailable",
        failure + " " + error.message.replaceAll("_", " "),
        true,
      );
    } finally {
      revision++;
      busy = false;
      controls();
      poll();
    }
  }

  checkOnLaunch.onchange = () =>
    run(
      () => post("configure", { checkOnLaunch: checkOnLaunch.checked }),
      "Saving",
      "Saving preference…",
      "Could not save the preference.",
    );
  check.onclick = () =>
    run(
      () => post("check"),
      "Checking",
      "Checking for stable releases…",
      "Could not check for updates.",
    );
  download.onclick = () =>
    run(
      async () => {
        const checked = await post("check");
        if (!checked.canRestart || !checked.latest?.available) return checked;
        render(checked);
        progress.hidden = false;
        message("Downloading", "Downloading and verifying the update...");
        const staged = await post("download");
        if (
          !staged.canRestart ||
          !staged.staged?.verified ||
          staged.staged.version !== checked.latest.version
        )
          throw new Error("Update changed. Check again before restarting.");
        return staged;
      },
      "Checking",
      "Checking for a newer stable release…",
      "Could not finish the update.",
    );
  install.onclick = () =>
    run(
      () => post("apply"),
      "Preparing",
      "Preparing to install the verified update…",
      "Could not start the update.",
    );
  rollback.onclick = () => {
    if (confirm("Restore Groby’s Deck " + current.rollback.version + " and restart?"))
      return run(
        () => post("rollback"),
        "Preparing",
        "Checking the recovery snapshot…",
        "Could not start recovery.",
      );
  };
  return () => run(read, "Loading", "Loading update status…", "Could not load update status.");
};
