/**
 * Feature enabled server.
 * Developer context and change constraints:
 * docs/DEVELOPMENT.md#startup-and-shutdown
 */
// Default profile: core plus the first-party feature loader. Installed features
// still control their own activation and supervised worker lifecycle.
const path = require("node:path");
const startCoreServer = require("../runtime/start-core-server");
const createFeaturePlatformExtension = require("./create-default-platform-extension");
const rootDir = path.resolve(__dirname, "../../..");
if (!process.allowedNodeEnvironmentFlags.has("--allow-net")) {
  console.warn(
    "[SETUP] Use the bundled Windows runtime or Node 26 for feature and mod network isolation.",
  );
}
startCoreServer({
  rootDir,
  label: "CORE+FEATURES+MODS",
  capabilities: { features: true, mods: true },
  extend: createFeaturePlatformExtension({
    rootDir,
    installBundledDefaults: true,
    maxActiveMods: Number(process.env.RAVELINK_MAX_ACTIVE_MODS || 4),
    allowUnsafeRuntime: process.env.RAVELINK_ALLOW_UNSAFE_FEATURE_RUNTIME !== "0",
  }),
});
