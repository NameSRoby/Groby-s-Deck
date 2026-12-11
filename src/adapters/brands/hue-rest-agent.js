const fs = require("node:fs");
const https = require("node:https");
const tls = require("node:tls");
const resolveSignifyPemPath = require("./hue-ca-path");

module.exports = (rootDir) => {
  let ca;
  return (bridgeId) => {
    if (!ca) {
      try {
        const path = resolveSignifyPemPath(rootDir);
        if (path) ca = fs.readFileSync(path, "utf8");
      } catch {
        // Node's default trusted roots still apply when the optional CA is unavailable.
      }
    }
    return new https.Agent({
      keepAlive: true,
      maxSockets: 24,
      keepAliveMsecs: 1000,
      rejectUnauthorized: true,
      ...(ca && { ca }),
      ...(bridgeId && {
        servername: bridgeId,
        checkServerIdentity: (_host, cert) => tls.checkServerIdentity(bridgeId, cert),
      }),
    });
  };
};
