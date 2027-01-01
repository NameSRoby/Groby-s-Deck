/** Keep only portable trigger settings and explicitly map local targets. */
(() => {
  function recipeTrigger(input, binding, importing, { object, text, number, option, requested }) {
    if (!object(input) || !["command", "reward", "timer", "event", "group"].includes(input.type))
      requested("trigger");
    const trigger = { type: input.type };
    if (input.type === "command") {
      const command = text(input.command);
      trigger.command = /^![a-z0-9][a-z0-9_]{0,39}$/.test(command) ? command : "!recipe";
      if (typeof input.onlyLive === "boolean") trigger.onlyLive = input.onlyLive;
      for (const key of ["aliases", "keywords"])
        if (Array.isArray(input[key]))
          trigger[key] = input[key]
            .slice(0, 32)
            .map((value) => text(value).slice(0, 80).trim())
            .filter(Boolean);
    }
    if (input.type === "timer") {
      trigger.repeatLimit = number(input.repeatLimit ?? 0, 0, 100000);
      trigger.onlyLive = input.onlyLive !== false;
      trigger.minMessages = number(input.minMessages ?? 0, 0, 100000);
      if (input.weekdays !== undefined || input.localTime !== undefined) {
        if (
          !Array.isArray(input.weekdays) ||
          !input.weekdays.length ||
          input.weekdays.length > 7 ||
          typeof input.localTime !== "string" ||
          !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.localTime)
        )
          requested("weekly schedule");
        trigger.weekdays = [...new Set(input.weekdays.map((day) => number(day, 0, 6)))];
        trigger.localTime = input.localTime;
      } else if (input.calendarMonths !== undefined) {
        trigger.calendarMonths = number(input.calendarMonths, 1, 120);
        trigger.calendarDay = number(input.calendarDay ?? 1, 1, 31);
        if (importing) {
          const next = new Date();
          next.setUTCDate(1);
          next.setUTCMonth(next.getUTCMonth() + trigger.calendarMonths);
          next.setUTCDate(
            Math.min(
              trigger.calendarDay,
              new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate(),
            ),
          );
          trigger.nextAt = next.getTime();
        }
      } else trigger.intervalMs = number(input.intervalMs, 1000, 86400000);
    }
    if (input.type === "group") {
      const inputs = input.inputs ?? [];
      if (
        !Array.isArray(inputs) ||
        inputs.length > 5 ||
        new Set(inputs).size !== inputs.length ||
        !inputs.every((name) => typeof name === "string" && /^[a-z][a-z0-9_]{0,20}$/.test(name))
      )
        requested("input names");
      trigger.inputs = [...inputs];
      if (input.streamMode === true) {
        if (inputs.length) requested("mode inputs");
        trigger.streamMode = true;
      }
    }
    if (input.type === "reward") trigger.rewardId = "";
    if (input.type === "event") {
      if (
        typeof input.event !== "string" ||
        !/^(channel|stream|local)\.[a-z._-]{2,100}$/.test(input.event)
      )
        requested("event");
      trigger.event = input.event;
      if (input.event === "channel.poll.end" && input.pollMode !== undefined)
        trigger.pollMode = option(input.pollMode, ["result", "lifecycle"]);
      if (input.event === "local.milestone.crossed") {
        trigger.localSource = option(input.localSource, ["counter", "goal"]);
        trigger.threshold = number(
          input.threshold,
          Number.MIN_SAFE_INTEGER,
          Number.MAX_SAFE_INTEGER,
        );
        trigger.reset = option(input.reset, ["below", "explicit", "stream"]);
      }
      if (
        input.event === "local.milestone.crossed" ||
        (input.localKey && /^local\.(obs|overlay)\./.test(input.event))
      )
        trigger.localKey = binding("trigger", input.localKey, {
          event: input.event,
          source: trigger.localSource,
        });
    }
    return trigger;
  }
  if (typeof module !== "undefined") module.exports = recipeTrigger;
  else window.GrobyRecipeTrigger = recipeTrigger;
})();
