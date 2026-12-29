// Resolve from the installation, never a shortcut or shell working directory.
// Callers with an explicit data or package root still take precedence.
module.exports = require("node:path").resolve(__dirname, "../../..");
