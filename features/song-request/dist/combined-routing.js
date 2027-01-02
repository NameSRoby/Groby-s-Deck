/** Combined mode routes intent only. Catalog adapters must still validate availability. */
const providers = [
  {
    id: "youtube",
    name: "YouTube",
    aliases: ["yt"],
    hosts: ["youtube.com", "www.youtube.com", "music.youtube.com", "m.youtube.com", "youtu.be"],
  },
  {
    id: "tidal",
    name: "TIDAL",
    aliases: [],
    hosts: ["tidal.com", "www.tidal.com", "listen.tidal.com"],
  },
  { id: "spotify", name: "Spotify", aliases: ["sp"], hosts: ["open.spotify.com"] },
  {
    id: "soundcloud",
    name: "SoundCloud",
    aliases: ["sc"],
    hosts: ["soundcloud.com", "www.soundcloud.com", "m.soundcloud.com", "on.soundcloud.com"],
  },
];
function validProfile(profile) {
  const ids = profile?.enabled;
  return (
    Array.isArray(ids) &&
    ids.length >= 2 &&
    new Set(ids).size === ids.length &&
    ids.includes(profile.main) &&
    ids.every((id) => providers.some((p) => p.id === id)) &&
    ["resume", "idle", "playlist"].includes(profile.background) &&
    (profile.background !== "playlist" ||
      (typeof profile.collectionId === "string" &&
        profile.collectionId.length > 0 &&
        profile.collectionId.length <= 100))
  );
}
function trackLink(url, id) {
  const path = url.pathname;
  if (id === "spotify") return /^\/(?:intl-[a-z]{2}\/)?track\/[a-zA-Z0-9]{22}\/?$/.test(path);
  if (id === "tidal") return /^\/(?:browse\/)?(?:album\/\d+\/)?track\/\d+\/?$/.test(path);
  if (id === "youtube")
    return path === "/watch"
      ? url.hostname !== "youtu.be" && /^[\w-]{11}$/.test(url.searchParams.get("v") || "")
      : url.hostname === "youtu.be"
        ? /^\/[\w-]{11}\/?$/.test(path)
        : /^\/(?:shorts|embed)\/[\w-]{11}\/?$/.test(path);
  return url.hostname === "on.soundcloud.com"
    ? /^\/[\w-]+\/?$/.test(path)
    : publicSoundCloudPath(path);
}
function publicSoundCloudPath(path) {
  try {
    return (
      /^\/(?!discover\/|search\/|you\/)[^/]+\/(?!(?:sets|likes|tracks|albums)\/?$)[^/]+\/?$/.test(
        path,
      ) &&
      path
        .split("/")
        .slice(1, 3)
        .every((part) => !/[\/\\\u0000-\u001f\u007f]/.test(decodeURIComponent(part)))
    );
  } catch {
    return false;
  }
}
function route(profile, input) {
  if (!validProfile(profile))
    return { error: "Choose a main player and at least one other provider." };
  let query = typeof input === "string" ? input.trim() : "";
  if (!query || query.length > 500)
    return { error: "Enter a song or track link up to 500 characters." };
  const first = query.split(/\s+/, 1)[0].toLowerCase();
  const prefix = providers.find((p) => p.id === first || p.aliases.includes(first));
  if (prefix) query = query.slice(first.length).trim();
  if (!query) return { error: "Add a song after the provider name." };
  let link;
  if (/(?:[a-z][\w+.-]*:\/\/|www\.|^spotify:|^[\w.-]+\.[a-z]{2,}\/)/i.test(query)) {
    if (/^spotify:track:[A-Za-z0-9]{22}$/.test(query)) link = "spotify";
    else {
      let url;
      try {
        url = new URL(query);
      } catch {
        return { error: "Use one complete HTTPS track link." };
      }
      link = providers.find((p) => p.hosts.includes(url.hostname))?.id;
      if (
        !link ||
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.port ||
        /\s|\\/.test(query) ||
        !trackLink(url, link)
      )
        return { error: "Use a supported HTTPS track link." };
    }
  }
  if (link && prefix && link !== prefix.id) return { error: "The provider and link disagree." };
  const provider = link || prefix?.id || profile.main;
  if (!profile.enabled.includes(provider))
    return { error: providers.find((p) => p.id === provider).name + " is disabled." };
  return { provider, query, via: link ? "link" : prefix ? "prefix" : "default" };
}
module.exports = { providers, validProfile, route };
