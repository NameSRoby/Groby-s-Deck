/** Keep a weight attached to its choice during edits, moves and duplication. */
export function choiceWeights(list, options) {
  const weights = new WeakMap();
  let fields = [];
  function refresh() {
    const values = fields.map(({ input }) => (input.checkValidity() ? Number(input.value) : 0));
    const total = values.reduce((sum, weight) => sum + weight, 0);
    for (const [index, { field, probability }] of fields.entries()) {
      field.hidden = !options.showWeights();
      probability.textContent =
        total && values.every(Boolean)
          ? new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 2 }).format(
              values[index] / total,
            )
          : "";
    }
  }
  function draw(steps) {
    fields = steps.map((step, index) => {
      const field = document.createElement("label");
      field.className = "deckField";
      const input = document.createElement("input");
      input.type = "number";
      input.min = 1;
      input.max = 1000000;
      input.step = 1;
      input.required = true;
      input.value = weights.get(step) ?? 1;
      input.setAttribute("aria-label", "Weight for choice " + (index + 1));
      input.oninput = refresh;
      const probability = document.createElement("output");
      field.append("Weight", input, probability);
      list.children[index].append(field);
      return { field, input, probability };
    });
    refresh();
  }
  return {
    seed(steps, initial) {
      steps.forEach((step, index) => weights.set(step, initial[index] ?? 1));
    },
    capture(steps) {
      steps.forEach((step, index) => weights.set(step, fields[index]?.input.value ?? 1));
    },
    transfer(from, to) {
      weights.set(to, weights.get(from));
    },
    draw,
    refresh,
    read(validate) {
      return fields.map(({ input }) => {
        if (validate && !input.reportValidity())
          throw Error("Use a whole-number weight between 1 and 1,000,000.");
        return input.value === "" ? 0 : Number(input.value);
      });
    },
  };
}
