/** Coalesce edits per form. Never replace a newer draft with a late acknowledgement. */
export function autoSaveSettings({ form, retry, reload, report, persist, saved }) {
  let timer,
    writing = false,
    dirty = false,
    failed = false;
  function reset() {
    clearTimeout(timer);
    failed = dirty = false;
    retry.hidden = reload.hidden = true;
  }
  async function flush() {
    clearTimeout(timer);
    if (writing || !dirty) return;
    if (!form.checkValidity()) {
      reload.hidden = false;
      report("Check the highlighted values. These changes have not been saved.", true);
      return;
    }
    dirty = false;
    writing = true;
    retry.hidden = reload.hidden = true;
    report("Saving...");
    try {
      await persist();
      failed = false;
      if (!dirty) report(saved);
    } catch (error) {
      failed = true;
      if (!dirty) {
        retry.hidden = false;
        reload.hidden = false;
        report("Not saved. " + error.message, true);
      }
    } finally {
      writing = false;
      if (dirty) schedule();
    }
  }
  function schedule() {
    dirty = true;
    clearTimeout(timer);
    report("Changes pending...");
    timer = setTimeout(flush, 350);
  }
  form.addEventListener("input", (event) => {
    if (event.target.type === "range" && event.target.matches(":active")) {
      clearTimeout(timer);
      dirty = true;
      report("Release to save.");
    } else schedule();
  });
  // Number inputs already schedule on input. Their blur change can run between
  // pointerdown and click on Retry or Reload, before the click reaches the button.
  form.addEventListener("change", (event) => {
    if (event.target.type !== "number") schedule();
  });
  form.addEventListener("pointerup", (event) => {
    if (dirty && event.target.type === "range") schedule();
  });
  form.onsubmit = (event) => {
    event.preventDefault();
    dirty = true;
    void flush();
  };
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && dirty) void flush();
  });
  window.addEventListener("beforeunload", (event) => {
    if (dirty || writing || failed) {
      event.preventDefault();
      event.returnValue = true;
    }
  });
  return { reset, pending: () => dirty || writing || failed };
}
