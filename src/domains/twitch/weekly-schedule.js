/** Core-local wall time. Skip nonexistent times and run a repeated hour only once. */
module.exports = function nextWeekly({ weekdays, localTime }, now) {
  const [hour, minute] = localTime.split(":").map(Number);
  for (let d = 0; d <= 14; d++) {
    const next = new Date(now);
    next.setHours(12, 0, 0, 0);
    next.setDate(next.getDate() + d);
    next.setHours(hour, minute, 0, 0);
    if (
      next.getTime() > now &&
      next.getHours() === hour &&
      next.getMinutes() === minute &&
      weekdays.includes(next.getDay())
    )
      return next.getTime();
  }
  throw Error("No matching time in the next two weeks.");
};
