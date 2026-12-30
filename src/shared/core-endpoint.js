/** Core can bind port zero. Persistent clients need the actual listening port. */
const DEFAULT_CORE_PORT = 5050;

function corePort(value, env = process.env) {
  const port = Number(value ?? (env.PORT || DEFAULT_CORE_PORT));
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new RangeError("PORT must be an integer from 0 to 65535");
  return port;
}

function loopbackOrigin(port) {
  const actual = corePort(port);
  if (!actual) throw new RangeError("Specify the listening Core URL when PORT is zero.");
  return "http://127.0.0.1:" + actual;
}

module.exports = { corePort, loopbackOrigin };
