/** Shared admission checks for the live runner and isolated draft rehearsal. */
const { fault } = require("./control-deck-config");
const { validateValue } = require("../../shared/contracts/bounded-json-schema");
module.exports = function describe(steps, items, slider = false) {
  return steps
    .filter((step) => !step.type)
    .map((step) => {
      const item = items.get(step.actionId);
      const fail = (code) => {
        throw Object.assign(fault(code), { failedAction: step.actionId });
      };
      if (!item?.available && !(slider && item?.control?.canStage))
        fail("control_deck_action_unavailable");
      if (!validateValue(item.parameters || {}, step.params))
        fail("control_deck_parameters_invalid");
      return item;
    });
};
