const { fault } = require("../control-deck/control-deck-config");
module.exports = ({ getProvider, account, counterOwner, getGoals, now, playerMigrationError }) => {
  let templateChain = Promise.resolve();
  function templateContext(context, owner, preview = false, sample) {
    const status = getProvider().status();
    context = {
      ...context,
      channel: context?.channel || status.login || "sample_channel",
      target: context?.argv?.[0]?.replace(/^@/, "") || context?.raider || context?.user,
    };
    const lookup = preview
      ? async () => ({
          game: "Sample category",
          title: "Sample stream title",
          live: true,
          viewers: 25,
          startedAt: now() - 3600000,
        })
      : (name) =>
          getProvider()
            .templateChannel({ login: name })
            .then((row) => (row.ok ? row : null));
    return {
      ...context,
      render: (source, signal) => {
        const operation = async () => {
          if (signal?.aborted || account() !== owner) throw fault("control_deck_cancelled");
          const counter = sample?.counter || counterOwner(owner, preview, true);
          const goals = sample?.goals || getGoals()?.transaction(owner, preview);
          if (playerMigrationError) throw Error(playerMigrationError);
          const text = await require("./command-template").render(source, {
            context,
            lookup,
            counter,
            goals,
            preview,
            now: sample?.now || now,
            random: sample?.random,
          });
          if (signal?.aborted || account() !== owner) throw fault("control_deck_cancelled");
          counter.commit();
          goals?.commit();
          return text;
        };
        const promise = templateChain.then(operation);
        templateChain = promise.catch(() => {});
        return promise;
      },
    };
  }
  return templateContext;
};
