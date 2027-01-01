/** Keep each runner's shuffle bags independent, including rehearsals. */
module.exports = function createPicker(random) {
  const bags = new Map();
  return function pick(node, key) {
    if (node.mode === "weighted") {
      let target = random() * node.weights.reduce((sum, weight) => sum + weight, 0);
      return node.weights.findIndex((weight) => (target -= weight) < 0);
    }
    if (node.mode !== "shuffle") return Math.floor(random() * node.steps.length);
    const signature = JSON.stringify(node.steps);
    let bag = bags.get(key);
    if (bag?.signature !== signature) bag = { signature, remaining: [], last: null };
    if (!bag.remaining.length) {
      bag.remaining = node.steps.map((_, index) => index);
      const eligible = bag.remaining.filter((index) => index !== bag.last);
      const picked = eligible[Math.floor(random() * eligible.length)];
      const first = bag.remaining.indexOf(picked);
      [bag.remaining[0], bag.remaining[first]] = [bag.remaining[first], bag.remaining[0]];
      for (let index = bag.remaining.length - 1; index > 1; index--) {
        const other = 1 + Math.floor(random() * index);
        [bag.remaining[index], bag.remaining[other]] = [bag.remaining[other], bag.remaining[index]];
      }
    }
    bag.last = bag.remaining.shift();
    bags.delete(key);
    bags.set(key, bag);
    if (bags.size > 256) bags.delete(bags.keys().next().value);
    return bag.last;
  };
};
