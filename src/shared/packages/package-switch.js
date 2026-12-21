const fs = require("node:fs/promises");

// Each destination must be vacant before its move. Undo in reverse order so
// a failed last move never leaves the replacement at the live path.
async function moveInOrder(steps) {
  const completed = [];
  try {
    for (const [from, to] of steps) {
      await fs.rename(from, to);
      completed.push([from, to]);
    }
  } catch (error) {
    for (const [from, to] of completed.reverse()) {
      try {
        await fs.rename(to, from);
      } catch (restoreError) {
        // Stop here. Another reversal could overwrite the copy we need.
        throw new Error("package_restore_failed: " + restoreError.message, { cause: error });
      }
    }
    throw error;
  }
}

async function replacePackage(target, staging, rollback) {
  if (!rollback) {
    // Keep an invalid installation for recovery, outside the verified slot.
    return moveInOrder([
      [target, staging + ".previous"],
      [staging, target],
    ]);
  }
  const prior = staging + ".prior";
  const steps = [];
  try {
    await fs.lstat(rollback);
    steps.push([rollback, prior]);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const hadPrevious = steps.length > 0;
  steps.push([target, rollback], [staging, target]);
  await moveInOrder(steps);
  if (hadPrevious) {
    try {
      await fs.rm(prior, { recursive: true, force: true });
    } catch (error) {
      // The switch is complete. A cleanup error must not trigger a retry.
      console.warn("[PACKAGE] Previous backup cleanup failed", error.code);
    }
  }
}

function swapPackages(target, rollback, swap) {
  return moveInOrder([
    [target, swap],
    [rollback, target],
    [swap, rollback],
  ]);
}

module.exports = { replacePackage, swapPackages };
