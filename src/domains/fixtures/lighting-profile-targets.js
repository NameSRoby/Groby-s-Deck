/** Use the same fixture routing for light delivery and the deck's backlight preview.
 * Public profiles deliberately carry no installation-specific fixture assignments.
 */
module.exports = function lightingProfileTargets(profile, availableIds) {
  if (profile.public) return Array.from(availableIds, (id) => [id, profile.sharedTarget]);
  return Object.entries(profile.fixtureTargets).map(([id, target]) => [
    id,
    profile.strategy === "shared" ? profile.sharedTarget : target,
  ]);
};
