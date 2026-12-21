// A bounded scalar expression language shared by Studio and Core.
((root, factory) => {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.GrobyRoomEffectFormulas = factory();
})(globalThis, () => {
  const wrap = (x) => x - Math.floor(x);
  const clamp = (x) => Math.min(1, Math.max(0, x));
  const ease = (x) => {
    const t = clamp(x);
    return t * t * (3 - 2 * t);
  };
  const crest = (x) => 0.5 + 0.5 * Math.cos(x * Math.PI * 2);
  const noise = (x) => wrap(Math.sin(x * 127.1 + 311.7) * 43758.5453);
  const functions = {
    abs: Math.abs,
    floor: Math.floor,
    min: Math.min,
    max: Math.max,
    sin: Math.sin,
    cos: Math.cos,
    wrap,
    clamp,
    ease,
    crest,
    noise,
    choose: (condition, yes, no) => (condition ? yes : no),
  };
  const arity = { min: 2, max: 2, choose: 3 };
  const inputs = [
    "t",
    "x",
    "y",
    "z",
    "axis",
    "radius",
    "radial",
    "strip",
    "width",
    "seed",
    "colors",
    "phase",
    "pi",
    "clip_progress",
  ];
  const outputs = ["color", "level", "mix"];
  const precedence = {
    "<": 1,
    ">": 1,
    ">=": 1,
    "<=": 1,
    "==": 1,
    "+": 2,
    "-": 2,
    "*": 3,
    "/": 3,
    "%": 3,
    "^": 4,
  };
  const apply = {
    "+": (a, b) => a + b,
    "-": (a, b) => a - b,
    "*": (a, b) => a * b,
    "/": (a, b) => a / b,
    "%": (a, b) => a % b,
    "^": (a, b) => a ** b,
    "<": (a, b) => +(a < b),
    ">": (a, b) => +(a > b),
    ">=": (a, b) => +(a >= b),
    "<=": (a, b) => +(a <= b),
    "==": (a, b) => +(a === b),
  };
  const maximum = 16000;
  const defaults = "color = 0\nlevel = 1";
  const describe = (evaluate, syntax) => Object.assign(evaluate, { syntax });
  function compile(raw, inspect = false) {
    if (typeof raw !== "string" || raw.length > maximum) throw Error("Formula is too long.");
    const source = raw.trim();
    const slots = new Map(inputs.map((name, index) => [name, index]));
    const rows = [];
    for (const [index, rawLine] of source.split("\n").entries()) {
      const line = rawLine.split("#", 1)[0].trim();
      if (!line) continue;
      try {
        const row = /^([a-z][a-z0-9_]{0,23})\s*=\s*(.+)$/i.exec(line);
        if (!row) throw Error("Use name = expression.");
        const [, name, expression] = row;
        if (slots.has(name) || Object.hasOwn(functions, name))
          throw Error(`The name ${name} is already in use.`);
        if (rows.length >= 64) throw Error("Use at most 64 calculation rows.");
        const tokens = expression.match(/\d*\.\d+|\d+|[a-z][a-z0-9_]*|>=|<=|==|[^\s]/gi) || [];
        if (tokens.length > 1024) throw Error("This expression has too many terms.");
        let cursor = 0;
        const consume = (expected) => {
          if (tokens[cursor++] !== expected) throw Error(`Expected '${expected}'.`);
        };
        function parse(minimum) {
          const token = tokens[cursor++];
          let left;
          if (token === "-" || token === "+") {
            const child = parse(4);
            left =
              token === "-"
                ? describe((v) => -child(v), { op: "negate", args: [child.syntax] })
                : child;
          } else if (token === "(") {
            left = parse(1);
            consume(")");
          } else if (token && /^\d|^\.\d/.test(token)) {
            const value = Number(token);
            if (!Number.isFinite(value)) throw Error("Use a finite number.");
            left = describe(() => value, value);
          } else if (Object.hasOwn(functions, token)) {
            const operation = functions[token];
            const size = arity[token] || 1;
            consume("(");
            const args = [];
            for (let i = 0; i < size; i++) {
              if (i) consume(",");
              args.push(parse(1));
            }
            consume(")");
            if (token === "choose") left = (v) => (args[0](v) ? args[1](v) : args[2](v));
            else if (size === 1) left = (v) => operation(args[0](v));
            else left = (v) => operation(args[0](v), args[1](v));
            describe(left, { op: token, args: args.map((arg) => arg.syntax) });
          } else if (slots.has(token)) {
            const position = slots.get(token);
            left = describe((v) => v[position], token);
          } else throw Error(`Unknown input '${token || "end of line"}'.`);
          while (
            Object.hasOwn(precedence, tokens[cursor]) &&
            precedence[tokens[cursor]] >= minimum
          ) {
            const symbol = tokens[cursor++];
            const operation = apply[symbol];
            const first = left;
            const second = parse(precedence[symbol] + (symbol === "^" ? 0 : 1));
            left = describe((v) => operation(first(v), second(v)), {
              op: symbol,
              args: [first.syntax, second.syntax],
            });
          }
          return left;
        }
        const evaluate = parse(1);
        if (cursor !== tokens.length) throw Error(`Unexpected '${tokens[cursor]}'.`);
        slots.set(name, inputs.length + rows.length);
        rows.push({ name, evaluate });
      } catch (error) {
        throw Error(`Line ${index + 1}. ${error.message}`);
      }
    }
    if (!slots.has("color") || !slots.has("level")) throw Error("Add color and level outputs.");
    if (inspect) return rows.map(({ name, evaluate }) => ({ name, value: evaluate.syntax }));
    const [colorIndex, levelIndex, mixIndex] = outputs.map((name) => slots.get(name));
    const finite = (value) => (Number.isFinite(value) ? value : 0);
    return (values) => {
      while (values.length < inputs.length) values.push(0);
      for (const { evaluate } of rows) values.push(finite(evaluate(values)));
      const color = finite(values[colorIndex]);
      return {
        color,
        level: clamp(values[levelIndex]),
        mix: mixIndex === undefined ? wrap(color) : clamp(values[mixIndex]),
      };
    };
  }
  const cache = new Map();
  function evaluator(source) {
    if (!cache.has(source)) {
      const renderer = compile(source);
      if (cache.size >= 128) cache.delete(cache.keys().next().value);
      cache.set(source, renderer);
    }
    return cache.get(source);
  }
  const graphOperations = new Set([
    ...Object.keys(functions),
    ...Object.keys(precedence),
    "negate",
    "value",
    "curve",
  ]);
  const graphPorts = (op) =>
    op.startsWith("input:") || op === "curve"
      ? 0
      : Object.hasOwn(precedence, op)
        ? 2
        : arity[op] || 1;
  const graphLimit = 200;
  function normalizeGraph(raw) {
    if (!Array.isArray(raw) || raw.length > graphLimit)
      throw Error("The graph has too many nodes.");
    const ids = new Set();
    const destinations = new Set();
    const graph = raw.map(({ id, op, args, x, y, name, frames, interpolation }) => {
      if (!Number.isInteger(id) || id < 1 || id > 1e9 || ids.has(id))
        throw Error("The graph has an invalid node.");
      ids.add(id);
      if (op?.startsWith("output:")) {
        if (!outputs.includes(op.slice(7)) || destinations.has(op))
          throw Error("The graph has an invalid output.");
        destinations.add(op);
      } else if (
        !graphOperations.has(op) &&
        !(op?.startsWith("input:") && inputs.includes(op.slice(6)))
      ) {
        throw Error("The graph has an unknown tool.");
      }
      if (!Array.isArray(args) || args.length !== graphPorts(op))
        throw Error("The graph has an invalid input.");
      return {
        id,
        op,
        args: args.map((arg) => {
          if (typeof arg === "number" && Number.isFinite(arg)) return arg;
          if (Number.isInteger(arg?.from)) return { from: arg.from };
          if (arg === null && op === "output:mix") return null;
          throw Error("Use a finite input value.");
        }),
        ...(typeof name === "string" && name.trim() && { name: name.trim().slice(0, 40) }),
        ...(Number.isFinite(x) &&
          Number.isFinite(y) && {
            x: Math.max(12, Math.min(12000, Math.round(x))),
            y: Math.max(12, Math.min(12000, Math.round(y))),
          }),
        ...(op === "curve" && {
          frames: normalizeCurve(frames),
          interpolation: curveStyle(interpolation),
        }),
      };
    });
    if (!destinations.has("output:color") || !destinations.has("output:level"))
      throw Error("Add Color and Brightness outputs.");
    return graph;
  }
  function curveStyle(style) {
    return ["linear", "ease", "step"].includes(style) ? style : "linear";
  }
  function normalizeCurve(frames) {
    if (!Array.isArray(frames) || !frames.length || frames.length > 24)
      throw Error("A curve needs between 1 and 24 keyframes.");
    const result = frames
      .map(({ time, brightness }) => {
        if (
          !Number.isFinite(time) ||
          time < 0 ||
          time > 1 ||
          !Number.isFinite(brightness) ||
          brightness < 0 ||
          brightness > 100
        )
          throw Error("A keyframe is outside its allowed range.");
        return { time, brightness };
      })
      .sort((a, b) => a.time - b.time);
    if (new Set(result.map(({ time }) => time)).size !== result.length)
      throw Error("Place keyframes at different times.");
    return result;
  }
  function decimal(value) {
    const [significand, exponent] = Math.abs(value).toString().split("e");
    let digits = significand;
    if (exponent !== undefined) {
      const decimalPoint = (significand.indexOf(".") + 1 || significand.length + 1) - 1;
      const point = decimalPoint + Number(exponent);
      const integer = significand.replace(".", "");
      digits =
        point <= 0
          ? "0." + "0".repeat(-point) + integer
          : point >= integer.length
            ? integer.padEnd(point, "0")
            : integer.slice(0, point) + "." + integer.slice(point);
    }
    return value < 0 || Object.is(value, -0) ? `(-${digits})` : digits;
  }
  function graphSource(graph) {
    const nodes = new Map(graph.map((node) => [node.id, node]));
    const memo = new Map();
    const visited = new Set();
    const rows = new Map();
    function expression(id, activeRows) {
      const node = nodes.get(id);
      if (!node) throw Error("An input is missing its source.");
      if (visited.has(id)) throw Error("That connection would create a loop.");
      if (memo.has(id)) return memo.get(id);
      visited.add(id);
      const args = node.args.map((arg) =>
        arg === null
          ? ""
          : typeof arg === "number"
            ? decimal(arg)
            : expression(arg.from, activeRows),
      );
      const { op } = node;
      let value;
      if (op.startsWith("input:")) value = op.slice(6);
      else if (op === "value" || op === "curve" || op.startsWith("output:")) {
        const key = op.startsWith("output:") ? op.slice(7) : `node${id}`;
        const content = op === "curve" ? curveExpression(node) : args[0];
        if (!content) {
          if (!activeRows) value = "0";
          else throw Error("Connect a value to the blend output first.");
        } else {
          if (activeRows) rows.set(key, content);
          value = key;
        }
      } else if (Object.hasOwn(precedence, op)) value = `(${args[0]} ${op} ${args[1]})`;
      else if (op === "negate") value = `(-(${args[0]}))`;
      else value = `${op}(${args.join(", ")})`;
      if (value.length > maximum)
        throw Error("This branch is too large. Connect it through a Value node.");
      visited.delete(id);
      memo.set(id, value);
      return value;
    }
    for (const { id, op, args } of graph)
      if (op.startsWith("output:") && args[0] !== null) expression(id, true);
    for (const { id } of graph) expression(id, false);
    const source = [...rows].map(([key, value]) => `${key} = ${value}`).join("\n");
    evaluator(source);
    return source;
  }
  function curveExpression({ frames, interpolation }) {
    const points = normalizeCurve(frames);
    const level = (point) => decimal(point.brightness / 100);
    let tail = level(points.at(-1));
    for (let index = points.length - 2; index >= 0; index--) {
      const start = points[index];
      const end = points[index + 1];
      const progress = `(clip_progress - ${decimal(start.time)}) / ${decimal(end.time - start.time)}`;
      const between =
        interpolation === "step"
          ? level(start)
          : `${level(start)} + ${decimal((end.brightness - start.brightness) / 100)} * ${interpolation === "ease" ? "ease" : "clamp"}(${progress})`;
      tail = `choose(clip_progress < ${decimal(end.time)}, ${between}, ${tail})`;
    }
    return tail;
  }
  function monitorGraph(graph) {
    const nodes = new Map(graph.map((node) => [node.id, node]));
    const color = graph.find(({ op }) => op === "output:color")?.id;
    const mix = graph.find(({ op }) => op === "output:mix")?.id;
    const curves = new Map(
      graph
        .filter(({ op }) => op === "curve")
        .map((node) => [node.id, evaluator(`color = 0\nlevel = ${curveExpression(node)}`)]),
    );
    const inputSlots = new Map(inputs.map((name, index) => ["input:" + name, index]));
    // An editor commit builds a new reader. Resolve edges once, including
    // forward references, while retaining a separate result map per frame.
    const plan = new Map(),
      visiting = new Set();
    function argument(arg) {
      if (typeof arg === "number") return () => arg;
      compileNode(arg.from);
      return (values) => values.get(arg.from);
    }
    function compute({ id, op, args }) {
      if (inputSlots.has(op)) {
        const index = inputSlots.get(op);
        return (_, input) => input[index];
      }
      if (op === "curve") {
        const curve = curves.get(id);
        return (_, input) => curve([...input]).level;
      }
      if (id === mix && args[0] === null) {
        compileNode(color);
        return (values) => wrap(values.get(color));
      }
      const [a, b, c] = args.map(argument);
      const fn =
        op === "negate"
          ? negate
          : op === "value" || op.startsWith("output:")
            ? finite
            : apply[op] || functions[op];
      switch (args.length) {
        case 1:
          return (values) => fn(a(values));
        case 2:
          return (values) => fn(a(values), b(values));
        case 3:
          return (values) => fn(a(values), b(values), c(values));
        default:
          throw Error("Invalid graph arguments.");
      }
    }
    const negate = (value) => -value,
      finite = (value) => (Number.isFinite(value) ? value : 0);
    function compileNode(id) {
      if (plan.has(id)) return;
      if (visiting.has(id) || !nodes.has(id)) throw Error("Invalid graph connection.");
      visiting.add(id);
      plan.set(id, compute(nodes.get(id)));
      visiting.delete(id);
    }
    for (const id of nodes.keys()) compileNode(id);
    const steps = Array.from(plan);
    return (input) => {
      const values = new Map();
      for (const [id, read] of steps) values.set(id, read(values, input));
      return values;
    };
  }
  function graphFromSource(source) {
    const graph = [];
    const names = new Map();
    const add = (op, args, name) => {
      const id = graph.length + 1;
      graph.push({ id, op, args, ...(name && { name }) });
      return { from: id };
    };
    function branch(value) {
      if (typeof value === "number") return value;
      if (typeof value === "string") {
        if (!names.has(value)) names.set(value, add("input:" + value, []));
        return names.get(value);
      }
      if (value.op === "negate" && typeof value.args[0] === "number") return -value.args[0];
      return add(value.op, value.args.map(branch));
    }
    for (const { name, value } of compile(source, true)) {
      const result = branch(value);
      names.set(
        name,
        outputs.includes(name)
          ? add("output:" + name, [result])
          : add("value", [result], name.replaceAll("_", " ")),
      );
    }
    if (!names.has("mix")) add("output:mix", [null]);
    return graph;
  }
  function savedGraph(raw, source) {
    if (raw === undefined) return {};
    try {
      const graph = normalizeGraph(raw);
      return graphSource(graph) === source ? { graph } : {};
    } catch {
      // The persisted calculation remains playable if editor metadata is invalid.
    }
    return {};
  }
  return {
    compile,
    evaluator,
    defaults,
    maximum,
    inputs,
    outputs,
    graphPorts,
    graphLimit,
    graphFromSource,
    graphSource,
    savedGraph,
    monitorGraph,
  };
});
