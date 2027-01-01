/** Emit only from a successfully saved game change. */
const rules = require("../../../public/core/overlay-game-rules");
module.exports =
  ({ emit }) =>
  (doc, widget, before, next, operation, owner) => {
    if (!owner || widget.visible === false) return;
    const fields = { document_id: doc.id, widget_id: widget.id, round_id: next.roundId };
    const publish = (name, information) => {
      try {
        emit(owner, "local.overlay." + name, { ...fields, ...information });
      } catch {
        // A listener cannot invalidate an already committed game change.
      }
    };
    if (widget.type === "bingo" && operation !== "reset") {
      const earlier = new Set(rules.board(widget, before).wins);
      const lines = rules.board(widget, next).wins.filter((win) => !earlier.has(win));
      if (lines.length) publish("bingo-line", { lines });
    }
    if (widget.type === "wheel" && operation === "spin")
      publish("wheel-landed", { winner: next.winner });
    if (widget.type === "tile-match" && next.marks.length > before.marks.length)
      publish("pair-matched", { pairs: next.marks.length / 2 });
    if (widget.type === "chat-vote" && operation === "close" && before.open) {
      const top = Math.max(0, ...next.counts);
      const leaders = widget.items.filter((_, index) => top > 0 && next.counts[index] === top);
      publish("vote-closed", {
        challenge: next.challenge === true,
        status: leaders.length > 1 ? "tie" : leaders.length ? "winner" : "no_votes",
        winner: leaders.length === 1 ? leaders[0] : "",
        votes: next.counts.reduce((sum, votes) => sum + votes, 0),
        tied: leaders.length > 1,
        choices: widget.items.map((title, index) => ({ title, votes: next.counts[index] })),
      });
    }
    if (
      operation === "reset" &&
      (before.marks.length || Object.keys(before.tileConditions || {}).length)
    )
      publish("board-cleared", { round_id: before.roundId || fields.round_id });
  };
