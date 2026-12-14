export const element = (tag, properties = {}) =>
  Object.assign(document.createElement(tag), properties);
export function button(text, click, disabled = false, className = "") {
  return element("button", {
    type: "button",
    textContent: text,
    onclick: click,
    disabled,
    className,
  });
}
export function field(text, control) {
  const label = element("label", { className: "roomVisualField" });
  label.append(text, control);
  return label;
}
export function numberInput(value, change, min, max, step = "any") {
  const control = element("input", { type: "number", value, step, required: true });
  if (min !== undefined) control.min = min;
  if (max !== undefined) control.max = max;
  control.onchange = () => {
    if (control.validity.valid && Number.isFinite(control.valueAsNumber))
      change(control.valueAsNumber);
    else control.value = value;
  };
  return control;
}
export function svgElement(tag, attributes = {}) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
  return el;
}
