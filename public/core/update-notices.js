export function showUpdateNotices(data, review, auto) {
  if (!data?.version || !Array.isArray(data.sections)) return;
  const make = (tag, label) => {
    const el = document.createElement(tag);
    el.textContent = label;
    return el;
  };
  const title = "What’s new in v" + data.version;
  const dialog = document.createElement("dialog");
  dialog.className = "patchPage";
  dialog.setAttribute("aria-labelledby", "patchHeading");
  const heading = make("h2", title);
  heading.id = "patchHeading";
  const close = make("button", "Close");
  close.autofocus = true;
  close.onclick = () => dialog.close();
  const header = document.createElement("header");
  header.append(heading, close);
  dialog.append(header);
  for (const { title, items } of data.sections) {
    dialog.append(make("h3", title));
    for (const item of items) dialog.append(make("p", item));
  }
  if (!data.sections.length) dialog.append(make("p", "This update is installed. "));

  document.body.append(dialog);
  const open = () => {
    document.getElementById("themePanel").hidden = true;
    dialog.showModal();
    dialog.scrollTop = 0;
  };
  const again = make("button", "Patch notes");
  again.onclick = open;
  review.after(again);
  const dismiss = async (notice) => {
    try {
      return (
        await fetch("/api/presentation/update-notices", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ version: data.version, notice }),
          keepalive: true,
        })
      ).ok;
    } catch {
      return false;
    }
  };
  if (data.review) {
    const bar = document.createElement("aside");
    bar.className = "updateReview";
    const start = make("button", "Review setup"),
      hide = make("button", "Dismiss"),
      notes = make("button", "Patch notes");
    const remove = async () => {
      bar.hidden = true;
      if (!(await dismiss("review"))) {
        bar.hidden = false;
        hide.textContent = "Retry dismissal";
      }
    };
    start.onclick = () => {
      void remove();
      review.click();
    };
    hide.onclick = remove;
    notes.onclick = open;
    bar.append(make("strong", "Updated to v" + data.version), notes, start, hide);
    document.querySelector(".dashboardHero")?.after(bar);
  }
  if (data.patch && auto) {
    const present = () => {
      if (document.hidden || document.querySelector("dialog[open]")) return;
      document.removeEventListener("close", present, true);
      document.removeEventListener("visibilitychange", present);
      open();
      void dismiss("patch");
    };
    document.addEventListener("close", present, true);
    document.addEventListener("visibilitychange", present);
    present();
  }
}
