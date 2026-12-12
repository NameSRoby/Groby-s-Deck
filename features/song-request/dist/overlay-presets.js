/**
 * Overlay presets.
 * Developer context and change constraints:
 * docs/DEVELOPMENT.md#song-requests-providers-and-playback
 */
const { DEFAULT_OVERLAY, overlayFrom } = require("./overlay-config");
const section = (id, kinds, extra = {}) => ({
  id,
  enabled: true,
  direction: "column",
  align: "left",
  size: "wide",
  ...extra,
  blocks: kinds.map((kind) => ({
    id: id + "-" + kind,
    kind,
    ...(kind === "queue" ? { count: 3 } : {}),
  })),
});
/** Pixel-defined presets keep the progress bar and countdown on the same row.
 * Every block belongs to one segment, so one corner resizes the entire card.
 * These use the ordinary saved canvas model, with no preset-only renderer path.
 */
const canvasCard = (width, height, blocks) => ({
  layoutMode: "canvas",
  autoHeight: false,
  width,
  height,
  radius: 10,
  padding: 0,
  accentWidth: 0,
  opacity: 94,
  shadow: 30,
  colorFade: true,
  surfaceEffect: "glass",
  segments: [
    {
      ...section("card", []),
      name: "Track card",
      shape: "rounded",
      frame: { x: 0, y: 0, width, height },
      blocks: blocks.map(([kind, x, y, width, height]) => ({
        id: "card-" + kind,
        kind,
        frame: { x, y, width, height },
        style: { size: kind === "title" ? "large" : kind === "artists" ? "medium" : "inherit" },
      })),
    },
  ],
});
const shape = (id, name, frame, widgets, style = {}, options = {}) => ({
  ...section(id, []),
  name,
  frame: { x: frame[0], y: frame[1], width: frame[2], height: frame[3] },
  shape: "rounded",
  style: { padding: 0, accentWidth: 0, ...style },
  scaleChildren: true,
  ...options,
  blocks: widgets.map(([kind, x, y, width, height, size, bold, align]) => ({
    id: id + "-" + kind,
    kind,
    parent: id,
    absolute: true,
    frame: { x, y, width, height },
    ...(kind === "queue" ? { count: 1 } : {}),
    style: { size: size || "inherit", bold: Boolean(bold), align },
  })),
});

const layout = (width, height, segments, style = {}) => ({
  width,
  height,
  segments,
  layoutMode: "canvas",
  hierarchy: true,
  autoHeight: false,
  skin: "classic",
  titleMode: "ellipsis",
  padding: 0,
  opacity: 96,
  accentWidth: 0,
  surfaceEffect: "solid",
  shadow: 18,
  radius: 12,
  ...style,
});

const palette = (surface, accent, text, muted) => ({
  surface,
  accent,
  text,
  muted,
  followAppColors: false,
});

const entries = [
  ["classic", "Classic", "The original compact now-playing card.", {}],
  [
    "album-card",
    "Album card",
    "Portrait layout for a music break or a tall sidebar.",
    layout(
      252,
      352,
      [
        shape(
          "record",
          "Album card",
          [0, 0, 252, 352],
          [
            ["artwork", 12, 12, 228, 228],
            ["title", 12, 248, 228, 65, "large", true],
            ["artists", 12, 314, 228, 19, "medium"],
            ["progress", 12, 340, 228, 4],
          ],
          { radius: 16 },
        ),
      ],
      {
        titleMode: "wrap",
        surfaceEffect: "glass",
        ...palette("#242021", "#e7ae63", "#fff9ef", "#ddd2c6"),
      },
    ),
  ],
  [
    "minimal",
    "Minimal footer",
    "Centered title and artist over a narrow translucent footer.",
    layout(
      396,
      58,
      [
        shape(
          "track",
          "Footer",
          [0, 0, 396, 58],
          [
            ["title", 12, 8, 372, 23, "large", true, "center"],
            ["artists", 12, 32, 372, 17, "medium", false, "center"],
          ],
          { opacity: 91, radius: 20 },
        ),
      ],
      {
        shadow: 35,
        anchor: "bottom-center",
        ...palette("#172221", "#8ddac7", "#f4fcf8", "#c3d8d1"),
      },
    ),
  ],
  [
    "split-panels",
    "Split panels",
    "Song details and a playback meter, with a matching strip for the next request.",
    layout(
      448,
      113,
      [
        shape(
          "track",
          "Now playing",
          [0, 0, 320, 74],
          [
            ["artwork", 8, 8, 58, 58],
            ["title", 76, 12, 232, 24, "large", true],
            ["artists", 76, 43, 232, 19, "medium"],
          ],
          { radius: 9 },
        ),
        shape(
          "meter",
          "Playback",
          [326, 0, 122, 74],
          [
            ["remaining", 338, 14, 98, 25, "large", true, "center"],
            ["progress", 338, 52, 98, 6],
          ],
          { radius: 9, opacity: 90 },
        ),
        shape(
          "next",
          "Up next strip",
          [0, 80, 448, 33],
          [["queue", 12, 88, 424, 18, "medium"]],
          { radius: 9, opacity: 90 },
          { hideWhenEmpty: true },
        ),
      ],
      {
        separated: true,
        anchor: "bottom-left",
        titleMode: "scroll",
        surfaceEffect: "glass",
        ...palette("#192331", "#90c6fa", "#f5faff", "#c9d8e6"),
      },
    ),
  ],
  [
    "ribbon",
    "Compact strip",
    "A slim glass ribbon for tight scenes, with readable song and artist text.",
    layout(
      376,
      50,
      [
        shape(
          "strip",
          "Compact strip",
          [0, 0, 376, 50],
          [
            ["artwork", 7, 6, 34, 34],
            ["title", 50, 5, 314, 22, "large", true],
            ["artists", 50, 27, 314, 17, "medium"],
            ["progress", 7, 46, 362, 3],
          ],
          { radius: 11 },
        ),
      ],
      {
        surfaceEffect: "glass",
        titleMode: "scroll",
        ...palette("#151c25", "#79e2d0", "#f7fbff", "#c5d5df"),
      },
    ),
  ],
  [
    "broadcast",
    "Provider badge",
    "Shows the music service above the track with a service-colored progress bar.",
    layout(
      304,
      90,
      [
        shape(
          "track",
          "Track card",
          [0, 0, 304, 90],
          [
            ["provider", 12, 9, 140, 16, "small", true],
            ["title", 12, 28, 280, 24, "large", true],
            ["artists", 12, 53, 280, 18, "medium"],
            ["progress", 12, 77, 280, 5],
          ],
          { radius: 10 },
        ),
      ],
      { providerColors: true },
    ),
  ],
  [
    "spotlight",
    "Cover chip",
    "A small corner label for scenes that only need the song and artist.",
    layout(262, 56, [
      shape(
        "chip",
        "Cover chip",
        [0, 0, 262, 56],
        [
          ["artwork", 6, 6, 44, 44],
          ["title", 58, 8, 196, 21, "medium", true],
          ["artists", 58, 30, 196, 17, "small"],
        ],
        { radius: 14, opacity: 94 },
      ),
    ]),
  ],
  [
    "compact-countdown",
    "Compact countdown",
    "Artwork, song, artist and countdown in a small card.",
    canvasCard(340, 72, [
      ["artwork", 8, 10, 52, 52],
      ["title", 68, 8, 264, 26],
      ["artists", 68, 32, 264, 20],
      ["progress", 68, 57, 208, 7],
      ["remaining", 282, 51, 50, 18],
    ]),
  ],
  [
    "lower-third",
    "Lower third",
    "Wide on-screen credit with room for long song and artist names.",
    layout(
      618,
      78,
      [
        shape(
          "banner",
          "Lower third",
          [0, 0, 618, 78],
          [
            ["title", 20, 10, 580, 33, "display", true],
            ["artists", 20, 45, 580, 22, "medium"],
            ["progress", 20, 72, 580, 3],
          ],
          { radius: 3, accentWidth: 5 },
        ),
      ],
      { anchor: "bottom-left", ...palette("#f6f2e9", "#48568b", "#211e2c", "#4d495c") },
    ),
  ],
  [
    "two-column",
    "Track + next",
    "A now-playing card and a separate strip for the next request.",
    layout(
      372,
      128,
      [
        shape(
          "track",
          "Now playing",
          [0, 0, 372, 86],
          [
            ["artwork", 10, 12, 62, 62],
            ["title", 84, 11, 276, 27, "large", true],
            ["artists", 84, 40, 276, 18, "medium"],
            ["progress", 84, 69, 276, 6],
          ],
          { radius: 10 },
        ),
        shape(
          "next",
          "Up next",
          [0, 92, 372, 36],
          [["queue", 12, 100, 348, 20, "medium"]],
          { radius: 8 },
          { hideWhenEmpty: true },
        ),
      ],
      palette("#282335", "#c8b3f1", "#fbf6ff", "#dfd3e6"),
    ),
  ],
];
const presets = entries.map(([id, name, description, extra]) => ({
  id,
  name,
  description,
  config: overlayFrom({ ...DEFAULT_OVERLAY, ...extra, preset: id }),
}));
module.exports = {
  list: () => presets.map(({ id, name, description }) => ({ id, name, description })),
  get: (id) => presets.find((p) => p.id === id)?.config,
};
