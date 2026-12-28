/**
 * Features.
 * Developer context and change constraints:
 * docs/DEVELOPMENT.md#request-security-and-the-feature-ui-relay
 */
import {
  syncFeatureNavigation,
  openFeaturePage,
  selectMainTab,
  workspacePages,
} from "./feature-navigation.js";
import { confirmFeatureDrafts } from "./feature-drafts.js";
import { describeFeatureFailure, createFeatureFailureDetails } from "./feature-failure.js";
import "./feature-events-client.js";
const byId = (id) => document.getElementById(id);
let state = { features: [] };
let available = { features: [] };
let lifecycleEvents;
let refreshRevision = 0;
let installedMarkup, availableMarkup, failureText;

function acceptSnapshot(snapshot, catalogChanged = false) {
  if (snapshot.instanceId === state.instanceId && snapshot.revision < state.revision) {
    if (catalogChanged) render();
    return;
  }
  state = snapshot;
  const overview = byId("dashboardOverview");
  if (overview)
    overview.textContent = `${state.features.filter((row) => row.lifecycle === "active").length} ACTIVE / ${state.features.length} INSTALLED`;
  render();
}

function connectLifecycle() {
  if (lifecycleEvents) return;
  lifecycleEvents = window.ravelinkFeatureEvents.subscribe({ lifecycle: true }, (message) => {
    if (message.type === "error") {
      notice(message.error, true);
      return;
    }
    if (message.type !== "lifecycle") return;
    try {
      acceptSnapshot(message.value);
    } catch {
      notice("Feature status update failed.", true);
    }
  });
}

function escapeHtml(value) {
  const entities = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  };
  return String(value ?? "").replace(/[&<>"']/g, (character) => entities[character]);
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...(options.headers || {}),
    },
  });
  const body = await response.json().catch(() => ({ ok: false, error: `HTTP ${response.status}` }));
  if (body.error === "feature_state_write_failed")
    throw new Error(
      "Could not save the package setting. Check access to the settings folder and try again.",
    );
  if (!response.ok || body.ok === false)
    throw new Error(body.error?.message || body.error || `HTTP ${response.status}`);
  return body;
}

function permissionText(permissions = {}) {
  const values = [];
  if (permissions.storage) values.push("STORAGE");
  if (permissions.process) values.push("PROCESS");
  if (permissions.network?.length) values.push(`NETWORK ${permissions.network.join(", ")}`);
  if (permissions.secrets?.length) values.push(`SECRETS ${permissions.secrets.length}`);
  if (permissions.hardware?.length) values.push(`HARDWARE ${permissions.hardware.join(", ")}`);
  return values.join(" // ") || "NONE";
}

function render() {
  syncFeatureNavigation(state.features);
  const failed = state.features.filter(
    (row) =>
      row.lifecycle !== "active" &&
      (["crashed", "quarantined", "incompatible", "permission-required"].includes(row.lifecycle) ||
        ["active_rss_limit", "idle_cpu_limit"].includes(row.stateReason)),
  );
  const warning = byId("featureCrashWarning");
  warning.hidden = failed.length === 0;
  const warningText = failed
    .map((row) =>
      ["active_rss_limit", "idle_cpu_limit"].includes(row.stateReason)
        ? `${row.name} stopped after exceeding its ${row.stateReason === "active_rss_limit" ? "memory" : "CPU"} limit.`
        : `${row.name} stopped unexpectedly or could not start. ${describeFeatureFailure(row).description} (${describeFeatureFailure(row).code})`,
    )
    .join(" ");
  if (warning.dataset.message !== warningText) {
    warning.dataset.message = warningText;
    warning.replaceChildren();
    if (failed.length) {
      const text = document.createElement("span");
      text.textContent = `${warningText} Open Packages to review and restart.`;
      const manage = document.createElement("button");
      manage.type = "button";
      manage.textContent = "Open Packages";
      manage.onclick = () => {
        selectMainTab("features");
        byId("featureRows").scrollIntoView({ block: "center" });
        byId("featureRows").querySelector("details")?.setAttribute("open", "");
      };
      warning.append(text, manage);
    }
  }
  byId("featureHostStatus").textContent =
    `${state.active || 0} ACTIVE // ${state.total || 0} INSTALLED`;
  byId("featureHostStatus").className = `statusLine${state.active > 0 ? " ok" : ""}`;
  const packageState = new Map(available.features.map((row) => [row.id, row]));
  const installedRows = state.features.length
    ? state.features
        .map((row) => {
          const active = row.lifecycle === "active";
          const recoverable = row.lifecycle === "crashed" || row.lifecycle === "quarantined";
          const bundled = packageState.get(row.id);
          const pages = workspacePages(row)
            .map(
              (page) =>
                `<button type="button" data-feature-page="${escapeHtml(row.id)}" data-page-id="${escapeHtml(page.id)}" ${active ? "" : "disabled"}>${escapeHtml(page.title).toUpperCase()}</button>`,
            )
            .join("");
          const update = bundled?.updateAvailable
            ? `<button type="button" data-feature-update="${escapeHtml(row.id)}">UPDATE TO ${escapeHtml(bundled.version)}</button>`
            : "";
          const rollback = row.rollbackAvailable
            ? `<button type="button" data-feature-rollback="${escapeHtml(row.id)}">ROLLBACK</button>`
            : "";
          const resource = row.resource
            ? `${Number(row.resource.rssMiB || 0).toFixed(1)} / ${Number(row.resource.limits?.activeRssMiB || 0).toFixed(0)} MiB`
            : `LIMIT ${Number(row.resources?.activeRssMiB || 0).toFixed(0)} MiB`;
          const lifecycleAction = recoverable
            ? `<button type="button" data-feature-restart="${escapeHtml(row.id)}">RESTART</button>`
            : `<button type="button" data-feature-toggle="${escapeHtml(row.id)}" data-enable="${active ? "0" : "1"}">${active ? "DISABLE" : "ENABLE"}</button>`;
          return `<tr><td><div class="modIdentity"><strong>${escapeHtml(row.name)}</strong><span>${escapeHtml(row.id)} // ${escapeHtml(row.version)}</span></div></td><td>${escapeHtml(row.lifecycle).toUpperCase()}<br><span class="muted">STARTUP ${row.enabledOnStartup ? "ON" : "OFF"}</span></td><td class="permissionList">${escapeHtml(permissionText(row.permissions))}</td><td class="resourceCell">${escapeHtml(resource)}</td><td><div class="modActions">${lifecycleAction}${pages}${update}${rollback}<button class="danger" type="button" data-feature-remove="${escapeHtml(row.id)}">UNINSTALL</button></div></td></tr>`;
        })
        .join("")
    : '<tr><td colspan="5">NO FEATURES INSTALLED</td></tr>';
  if (installedRows !== installedMarkup || warningText !== failureText) {
    const table = byId("featureRows");
    const open = new Set(
      [...table.querySelectorAll("details[open]")].map(
        (details) =>
          details.closest("tr").querySelector("[data-feature-remove]")?.dataset.featureRemove,
      ),
    );
    table.innerHTML = installedMarkup = installedRows;
    failureText = warningText;
    for (const feature of failed) {
      const row = [...table.rows].find(
        (row) => row.querySelector("[data-feature-remove]")?.dataset.featureRemove === feature.id,
      );
      if (row) {
        const details = createFeatureFailureDetails(feature);
        details.open = open.has(feature.id);
        row.cells[1].append(details);
      }
    }
  }
  const installedIds = new Set(state.features.map((row) => row.id));
  const installable = available.features.filter((row) => !installedIds.has(row.id));
  const availableRows = installable.length
    ? installable
        .map(
          (row) =>
            `<tr><td><div class="modIdentity"><strong>${escapeHtml(row.name)}</strong><span>${escapeHtml(row.description || row.id)}</span></div></td><td>${escapeHtml(row.version)}</td><td class="resourceCell">LIMIT ${Number(row.resources?.activeRssMiB || 0).toFixed(0)} MiB<br><span>${row.downloadRequired ? "DOWNLOAD FROM GITHUB" : `${Math.ceil(Number(row.bytes || 0) / 1024)} KiB PACKAGE`}</span></td><td><button type="button" data-feature-install="${escapeHtml(row.id)}" data-feature-download="${row.downloadRequired ? "1" : "0"}">${row.downloadRequired ? "DOWNLOAD & INSTALL" : "INSTALL"}</button></td></tr>`,
        )
        .join("")
    : `<tr><td colspan="4">${available.warnings?.length ? "No additional local packages. Online check incomplete." : available.features.length ? "All available packages are installed." : "No packages available."}</td></tr>`;
  if (availableRows !== availableMarkup)
    byId("availableFeatureRows").innerHTML = availableMarkup = availableRows;
}

function packageWarning({ featureId, error }) {
  const row = [...state.features, ...available.features].find((item) => item.id === featureId);
  const reason =
    error === "remote_feature_timeout"
      ? "GitHub timed out"
      : /^remote_feature_http_\d+$/.test(error)
        ? "GitHub returned HTTP " + error.split("_").pop()
        : ["remote_feature_manifest_invalid", "remote_feature_version_retired"].includes(error)
          ? "Package version or manifest rejected"
          : "Online check failed";
  return `${row?.name || featureId} — ${reason}.`;
}

async function refresh(manual = false) {
  const revision = ++refreshRevision;
  const [snapshot, packages] = await Promise.all([
    api("/api/features", { cache: "no-store" }),
    api("/api/features-available", { cache: "no-store" }),
  ]);
  if (revision !== refreshRevision) return;
  available = packages;
  acceptSnapshot(snapshot, true);
  if (packages.warnings?.length) {
    const missing = packages.warnings.some(
      ({ featureId }) =>
        ![...state.features, ...packages.features].some((item) => item.id === featureId),
    );
    notice(
      packages.warnings.map(packageWarning).join(" ") +
        (missing ? " Try checking again." : " Local packages are still available."),
      missing,
    );
  } else if (manual) {
    notice(
      packages.features.some((row) => row.updateAvailable)
        ? "Package updates available."
        : "Package check complete.",
    );
  }
}

function notice(message, bad = false) {
  byId("featureNotice").textContent = message;
  byId("featureNotice").className = `notice${bad ? " bad" : ""}`;
}

export async function initFeaturePlatform() {
  const check = byId("refreshFeatures");
  check.onclick = async () => {
    check.disabled = true;
    notice("Checking packages…");
    try {
      await refresh(true);
    } catch (error) {
      notice(error.message, true);
    } finally {
      check.disabled = false;
    }
  };
  byId("featureRows").onclick = async (event) => {
    const page = event.target.closest("[data-feature-page]");
    if (page) {
      openFeaturePage(page.dataset.featurePage, page.dataset.pageId);
      return;
    }
    const update = event.target.closest("[data-feature-update]");
    if (update) {
      if (!confirmFeatureDrafts(update.dataset.featureUpdate)) return;
      if (
        !confirm(
          `Update ${update.dataset.featureUpdate}? Its current version will be retained for rollback.`,
        )
      )
        return;
      try {
        await api(`/api/features/${encodeURIComponent(update.dataset.featureUpdate)}/update`, {
          method: "POST",
          body: "{}",
        });
        notice(`${update.dataset.featureUpdate} updated.`);
        await refresh();
      } catch (error) {
        notice(error.message, true);
      }
      return;
    }
    const rollback = event.target.closest("[data-feature-rollback]");
    if (rollback) {
      if (!confirmFeatureDrafts(rollback.dataset.featureRollback)) return;
      if (!confirm(`Roll back ${rollback.dataset.featureRollback} to its retained version?`))
        return;
      try {
        await api(
          `/api/features/${encodeURIComponent(rollback.dataset.featureRollback)}/rollback`,
          { method: "POST", body: "{}" },
        );
        notice(`${rollback.dataset.featureRollback} rolled back.`);
        await refresh();
      } catch (error) {
        notice(error.message, true);
      }
      return;
    }
    const restart = event.target.closest("[data-feature-restart]");
    if (restart) {
      if (!confirmFeatureDrafts(restart.dataset.featureRestart)) return;
      try {
        await api(`/api/features/${encodeURIComponent(restart.dataset.featureRestart)}/restart`, {
          method: "POST",
          body: "{}",
        });
        notice(`${restart.dataset.featureRestart} restarted.`);
        await refresh();
      } catch (error) {
        notice(error.message, true);
      }
      return;
    }
    const remove = event.target.closest("[data-feature-remove]");
    if (remove) {
      if (!confirmFeatureDrafts(remove.dataset.featureRemove)) return;
      if (!confirm(`Uninstall ${remove.dataset.featureRemove}? Feature data will be retained.`))
        return;
      try {
        await api(`/api/features/${encodeURIComponent(remove.dataset.featureRemove)}`, {
          method: "DELETE",
        });
        notice(`${remove.dataset.featureRemove} uninstalled; data retained.`);
        await refresh();
      } catch (error) {
        notice(error.message, true);
      }
      return;
    }
    const toggle = event.target.closest("[data-feature-toggle]");
    if (!toggle) return;
    if (toggle.dataset.enable === "0" && !confirmFeatureDrafts(toggle.dataset.featureToggle))
      return;
    try {
      const operation = toggle.dataset.enable === "1" ? "enable" : "disable";
      await api(`/api/features/${encodeURIComponent(toggle.dataset.featureToggle)}/${operation}`, {
        method: "POST",
        body: "{}",
      });
      notice(`${toggle.dataset.featureToggle} ${operation}d.`);
      await refresh();
    } catch (error) {
      notice(error.message, true);
    }
  };
  byId("availableFeatureRows").onclick = async (event) => {
    const install = event.target.closest("[data-feature-install]");
    if (!install) return;
    if (
      install.dataset.featureDownload === "1" &&
      !confirm(
        `Download and install ${install.dataset.featureInstall} from the official Groby’s Deck GitHub repository? The package will be verified before it is activated.`,
      )
    )
      return;
    try {
      install.disabled = true;
      await api(`/api/features/${encodeURIComponent(install.dataset.featureInstall)}/install`, {
        method: "POST",
        body: "{}",
      });
      notice(`${install.dataset.featureInstall} installed and enabled.`);
      await refresh();
    } catch (error) {
      notice(error.message, true);
    }
  };
  await refresh();
  connectLifecycle();
  window.addEventListener("pagehide", () => {
    lifecycleEvents?.();
    lifecycleEvents = null;
  });
  window.addEventListener("pageshow", connectLifecycle);
}
