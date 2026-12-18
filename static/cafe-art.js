// The café room and everything she can buy for it, drawn in SVG. Items are drawn with their base at (0, 0) on the
// floor (or their centre, on the wall); the café scales floor items by how far back they stand.
/* exported CafeArt */
const CafeArt = (() => {
  const r = (v) => Math.round(v * 10) / 10;

  // ---------------------------------------------------------------- the room
  const DEFS = `
  <pattern id="wp_cream" width="60" height="60" patternUnits="userSpaceOnUse"><rect width="60" height="60" fill="#f4e6d2"/><circle cx="30" cy="30" r="2" fill="#ead6bb"/></pattern>
  <pattern id="wp_stripes" width="56" height="20" patternUnits="userSpaceOnUse"><rect width="56" height="20" fill="#fbeee8"/><rect width="22" height="20" fill="#f6cdd5"/></pattern>
  <pattern id="wp_dots" width="44" height="44" patternUnits="userSpaceOnUse"><rect width="44" height="44" fill="#bfe3d3"/><circle cx="11" cy="11" r="4" fill="#f2fbf6"/><circle cx="33" cy="33" r="4" fill="#f2fbf6"/></pattern>
  <pattern id="wp_stars" width="90" height="90" patternUnits="userSpaceOnUse"><rect width="90" height="90" fill="#2a3768"/>
    <path d="M20 14 l3 7 7 1 -5 5 1 7 -6 -3 -6 3 1 -7 -5 -5 7 -1z" fill="#f4d36b"/><circle cx="66" cy="58" r="2.5" fill="#f4d36b"/><circle cx="48" cy="22" r="1.5" fill="#fff"/><circle cx="14" cy="70" r="1.5" fill="#fff"/></pattern>
  <pattern id="fl_tiles" width="80" height="80" patternUnits="userSpaceOnUse"><rect width="80" height="80" fill="#f3efe6"/><rect width="40" height="40" fill="#2f2c34"/><rect x="40" y="40" width="40" height="40" fill="#2f2c34"/></pattern>
  <pattern id="fl_carpet" width="24" height="24" patternUnits="userSpaceOnUse"><rect width="24" height="24" fill="#b9a5d8"/><circle cx="6" cy="6" r="1.4" fill="#c9b8e3"/><circle cx="18" cy="16" r="1.2" fill="#a993cc"/></pattern>
  <linearGradient id="floor-shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".22"/><stop offset=".3" stop-color="#000" stop-opacity="0"/></linearGradient>
  <linearGradient id="wall-shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".12"/><stop offset=".25" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".08"/></linearGradient>
  <radialGradient id="lamp-glow"><stop offset="0" stop-color="#ffd98a" stop-opacity=".55"/><stop offset="1" stop-color="#ffd98a" stop-opacity="0"/></radialGradient>
  <clipPath id="window-clip"><rect x="272" y="152" width="256" height="266" rx="6"/></clipPath>`;

  function floorLines(style) {
    if (style !== "fl_wood") return "";
    let s = "";
    for (let i = 1; i < 12; i++) {
      const y = 600 + 400 * Math.pow(i / 12, 1.25);
      s += `<line x1="0" y1="${r(y)}" x2="800" y2="${r(y)}" stroke="#a7743f" stroke-width="2" opacity=".55"/>`;
      const prev = 600 + 400 * Math.pow((i - 1) / 12, 1.25);
      for (let x = (i % 2) * 90 + 40; x < 800; x += 180) s += `<line x1="${x}" y1="${r(prev)}" x2="${x}" y2="${r(y)}" stroke="#a7743f" stroke-width="2" opacity=".4"/>`;
    }
    return s;
  }

  function room(st) {
    const floorFill = st.floor === "fl_wood" ? "#c99560" : `url(#${st.floor})`;
    return `
    <rect width="800" height="600" fill="url(#${st.wallpaper})"/><rect width="800" height="600" fill="url(#wall-shade)"/>
    <rect y="600" width="800" height="400" fill="${floorFill}"/>${floorLines(st.floor)}<rect y="600" width="800" height="400" fill="url(#floor-shade)"/>
    <rect y="590" width="800" height="14" fill="#efe3d0"/><rect y="602" width="800" height="3" fill="#00000022"/>
    ${door()}${windowArt()}
    <g class="sign"><line x1="340" y1="40" x2="340" y2="84" stroke="#8a6a4a" stroke-width="3"/><line x1="460" y1="40" x2="460" y2="84" stroke="#8a6a4a" stroke-width="3"/>
      <rect x="250" y="80" width="300" height="52" rx="14" fill="#7a5537"/><rect x="256" y="86" width="288" height="40" rx="10" fill="#93694a"/>
      <text class="sign-text" x="400" y="113" text-anchor="middle"></text></g>`;
  }

  function door() {
    return `<g class="door"><rect x="38" y="322" width="128" height="280" rx="10" fill="#8e6342"/><rect x="48" y="332" width="108" height="270" rx="6" fill="#a8774f"/>
      <rect x="62" y="350" width="80" height="90" rx="6" fill="#9a6b45"/><rect x="62" y="456" width="80" height="80" rx="6" fill="#9a6b45"/>
      <circle cx="144" cy="470" r="6" fill="#e6c36a"/><rect x="80" y="552" width="46" height="40" rx="8" fill="#7d553a"/><rect x="84" y="556" width="38" height="34" rx="6" fill="#6a472f"/>
      <path d="M92 566 l4 -8 4 8 M106 566 l4 -8 4 8" stroke="#a8774f" stroke-width="2" fill="none"/>
      <ellipse cx="104" cy="612" rx="70" ry="10" fill="#c4555f"/><ellipse cx="104" cy="611" rx="60" ry="7" fill="#d97079"/></g>`;
  }

  function windowArt() {
    return `<g class="window"><rect x="262" y="142" width="276" height="286" rx="10" fill="#f7efe4"/>
      <g clip-path="url(#window-clip)"><rect class="sky" x="272" y="152" width="256" height="266"/>
        <g class="stars room-anim">${[[300, 180], [350, 210], [430, 175], [480, 230], [505, 190], [320, 260], [460, 280], [390, 240]].map(([x, y], i) =>
          `<circle cx="${x}" cy="${y}" r="${i % 3 ? 1.6 : 2.4}" fill="#fff" style="animation-delay:-${i * 0.7}s"/>`).join("")}</g>
        <circle class="sun" r="26" fill="#ffd25e"/><g class="moon"><circle r="22" fill="#f6f0d8"/><circle cx="9" cy="-6" r="20" class="moon-cut"/></g>
        <g class="clouds room-anim"><path d="M0 0 a16 16 0 0 1 28 -8 a20 20 0 0 1 36 6 a12 12 0 0 1 4 22 h-62 a12 12 0 0 1 -6 -20z" fill="#fff" opacity=".9" transform="translate(300 200)"/>
          <path d="M0 0 a12 12 0 0 1 22 -6 a15 15 0 0 1 28 4 a10 10 0 0 1 2 17 h-48 a9 9 0 0 1 -4 -15z" fill="#fff" opacity=".8" transform="translate(440 270)"/></g>
        <g class="bird room-anim"><path d="M0 0 q6 -6 12 0 q6 -6 12 0" fill="none" stroke="#3a3f4a" stroke-width="2.2" stroke-linecap="round"/></g>
        <rect x="272" y="330" width="256" height="88" fill="#7fb36e" class="hills"/><path d="M272 340 q60 -30 128 -4 q70 -26 128 8 v74 h-256z" fill="#6aa35c" class="hills"/></g>
      <rect x="396" y="150" width="8" height="270" fill="#f7efe4"/><rect x="270" y="282" width="260" height="8" fill="#f7efe4"/>
      <rect x="250" y="418" width="300" height="18" rx="6" fill="#efe0cb"/><rect x="250" y="432" width="300" height="6" rx="3" fill="#00000018"/></g>`;
  }

  // The window and the light in the room follow her clock.
  function timeOfDay(d = new Date()) {
    const h = d.getHours() + d.getMinutes() / 60;
    if (h >= 20 || h < 5.5) return "night";
    if (h < 8) return "dawn";
    if (h < 17.5) return "day";
    return "dusk";
  }
  const SKY = { night: ["#0d1734", "#2b3f72"], dawn: ["#f3a89a", "#fde2c0"], day: ["#78bdee", "#d3ecfb"], dusk: ["#6f4c92", "#f6a66c"] };

  // ---------------------------------------------------------------- items
  // draw(): the item, base at (0, 0). front(): drawn in front of a cat in it. spots: where cats go (local), with the
  // poses they take there. Wall items are drawn around their slot centre.
  const ITEMS = {
    box: {
      draw: () => `<path d="M-52 -58 l-10 -26 l46 8 z" fill="#c9965a"/><path d="M52 -58 l12 -24 l-44 6 z" fill="#c9965a"/>
        <rect x="-52" y="-62" width="104" height="10" fill="#7a5530"/>`,
      front: () => `<rect x="-54" y="-58" width="108" height="58" rx="3" fill="#d8aa6c"/><rect x="-54" y="-58" width="108" height="58" rx="3" fill="url(#cat-shade)"/>
        <rect x="-8" y="-58" width="16" height="58" fill="#e8c89a" opacity=".7"/><path d="M-30 -30 l8 6 l8 -6" stroke="#a87a47" stroke-width="2" fill="none"/>`,
      spots: [{ x: 0, y: -34, pose: ["loaf"], kind: "hide", inside: true }],
    },
    cushion: {
      draw: () => `<ellipse cx="0" cy="-6" rx="60" ry="14" fill="#00000022"/><ellipse cx="0" cy="-16" rx="58" ry="19" fill="#ef9fb3"/>
        <ellipse cx="0" cy="-21" rx="46" ry="11" fill="#f6bccb"/><circle cx="0" cy="-20" r="3" fill="#d9849a"/>`,
      spots: [{ x: 0, y: -18, pose: ["sleep", "loaf"], kind: "sleep" }],
    },
    basket: {
      draw: () => `<ellipse cx="0" cy="-2" rx="66" ry="9" fill="#00000026"/><ellipse cx="0" cy="-34" rx="62" ry="14" fill="#6e4524"/><ellipse cx="0" cy="-32" rx="54" ry="10" fill="#9fc6e8"/>`,
      front: () => `<path d="M-64 -36 q0 36 64 36 q64 0 64 -36 z" fill="#8a5a2e"/>${[-44, -22, 0, 22, 44].map((x) => `<path d="M${x} -33 q2 16 0 31" stroke="#6e4524" stroke-width="3" fill="none"/>`).join("")}
        ${[-20, -10].map((y) => `<path d="M-60 ${y - 8} q60 ${30 + y} 120 0" stroke="#a87445" stroke-width="2.5" fill="none" opacity=".8"/>`).join("")}
        <path d="M-64 -36 q64 14 128 0" stroke="#b98450" stroke-width="6" fill="none" stroke-linecap="round"/>`,
      spots: [{ x: 0, y: -22, pose: ["sleep", "loaf"], kind: "sleep", inside: true }],
    },
    post: {
      draw: () => `<rect x="-40" y="-14" width="80" height="14" rx="5" fill="#b28657"/><rect x="-12" y="-124" width="24" height="112" fill="#e2cb98"/>
        ${[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => `<line x1="-12" y1="${-18 - i * 12}" x2="12" y2="${-24 - i * 12}" stroke="#c4a873" stroke-width="3"/>`).join("")}
        <rect x="-34" y="-134" width="68" height="12" rx="5" fill="#b28657"/><ellipse cx="0" cy="-136" rx="30" ry="5" fill="#d3b8e6"/>`,
      spots: [{ x: 0, y: -134, pose: ["loaf", "sit"], kind: "perch" }],
    },
    plant: {
      draw: () => `<path d="M-26 -50 h52 l-8 50 h-36 z" fill="#d27d55"/><rect x="-29" y="-56" width="58" height="10" rx="3" fill="#bf6c46"/>
        <path d="M0 -56 q-40 -40 -38 -96 q22 30 38 96 M0 -56 q34 -50 50 -88 q-4 50 -50 88 M0 -56 q-6 -60 6 -120 q14 60 -6 120" fill="#5fa36a"/>
        <path d="M0 -56 q-20 -30 -50 -40 q26 0 50 40 M0 -56 q24 -20 54 -26 q-30 10 -54 26" fill="#4e8f59"/>`,
      spots: [],
    },
    tree: {
      draw: () => `<rect x="-50" y="-16" width="100" height="16" rx="6" fill="#b28657"/><rect x="-10" y="-200" width="20" height="186" fill="#e2cb98"/>
        ${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((i) => `<line x1="-10" y1="${-20 - i * 13}" x2="10" y2="${-26 - i * 13}" stroke="#c4a873" stroke-width="3"/>`).join("")}
        <rect x="-74" y="-104" width="78" height="12" rx="5" fill="#b28657"/><ellipse cx="-35" cy="-106" rx="36" ry="5" fill="#bfe0d0"/>
        <rect x="-20" y="-206" width="86" height="12" rx="5" fill="#b28657"/><ellipse cx="23" cy="-208" rx="40" ry="6" fill="#f2b4c4"/>
        <line x1="-62" y1="-92" x2="-62" y2="-58" stroke="#8a6a4a" stroke-width="1.5"/><circle class="dangle room-anim" cx="-62" cy="-52" r="7" fill="#e9796f"/>`,
      spots: [{ x: -34, y: -104, pose: ["loaf", "sit"], kind: "perch" }, { x: 22, y: -206, pose: ["sit", "loaf", "sleep"], kind: "perch" }],
    },
    armchair: {
      draw: () => `<rect x="-74" y="-150" width="148" height="100" rx="30" fill="#4f8f93"/><rect x="-62" y="-140" width="124" height="80" rx="24" fill="#5ea2a6"/>
        <rect x="-70" y="-66" width="140" height="22" rx="10" fill="#68adb1"/><rect x="-66" y="-14" width="10" height="14" fill="#7a5537"/><rect x="56" y="-14" width="10" height="14" fill="#7a5537"/>`,
      front: () => `<rect x="-86" y="-96" width="30" height="84" rx="14" fill="#4a868a"/><rect x="56" y="-96" width="30" height="84" rx="14" fill="#4a868a"/>
        <rect x="-60" y="-46" width="120" height="34" rx="8" fill="#4f8f93"/>`,
      spots: [{ x: 0, y: -60, pose: ["sleep", "loaf"], kind: "sleep", inside: true }],
    },
    mouse: {
      draw: () => `<g class="toy-body"><ellipse cx="0" cy="-8" rx="14" ry="8" fill="#9aa0a8"/><circle cx="12" cy="-10" r="6" fill="#9aa0a8"/>
        <circle cx="10" cy="-16" r="4" fill="#f0a9b6"/><circle cx="16" cy="-10" r="1.4" fill="#222"/><path d="M-14 -6 q-14 4 -20 -6" stroke="#f0a9b6" stroke-width="2" fill="none"/></g>`,
      spots: [{ x: 0, y: 0, kind: "play" }],
    },
    yarn: {
      draw: () => `<g class="toy-body"><circle cx="0" cy="-15" r="15" fill="#e88fa8"/><path d="M-12 -24 q12 8 24 0 M-14 -14 q14 8 28 0 M-10 -5 q10 6 20 0 M-4 -29 q-6 14 0 28" stroke="#c96583" stroke-width="2" fill="none"/>
        <path d="M14 -10 q16 6 10 12 q-8 6 6 8" stroke="#e88fa8" stroke-width="2" fill="none"/></g>`,
      spots: [{ x: 0, y: 0, kind: "play" }],
    },
    rug: {
      draw: () => `<ellipse cx="0" cy="0" rx="190" ry="58" fill="#c98390"/><ellipse cx="0" cy="0" rx="176" ry="50" fill="#e9b5bd"/>
        <ellipse cx="0" cy="0" rx="130" ry="36" fill="none" stroke="#f6d8dc" stroke-width="6" stroke-dasharray="14 10"/>`,
      spots: [],
    },
    painting: {
      draw: () => `<rect x="-50" y="-40" width="100" height="80" rx="4" fill="#c9a24d"/><rect x="-42" y="-32" width="84" height="64" fill="#2c3d6b"/>
        <circle cx="22" cy="-14" r="10" fill="#f6efcf"/><path d="M-26 32 q0 -26 8 -32 l-4 -12 l9 7 h8 l9 -7 l-4 12 q8 6 8 32 z" fill="#1b1d2c"/>
        <path d="M14 30 q14 -6 10 -20" stroke="#1b1d2c" stroke-width="4" fill="none" stroke-linecap="round"/>`,
      spots: [],
    },
    clock: {
      draw: () => `<circle r="38" fill="#8e6342"/><circle r="32" fill="#fbf6ec"/>${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => {
        const a = (i * Math.PI) / 6; return `<circle cx="${r(Math.sin(a) * 26)}" cy="${r(-Math.cos(a) * 26)}" r="${i % 3 ? 1.4 : 2.6}" fill="#6a4a33"/>`; }).join("")}
        <line class="hand-h" x1="0" y1="0" x2="0" y2="-15" stroke="#3a2a20" stroke-width="4" stroke-linecap="round"/>
        <line class="hand-m" x1="0" y1="0" x2="0" y2="-24" stroke="#3a2a20" stroke-width="2.5" stroke-linecap="round"/><circle r="3" fill="#c4555f"/>
        <path d="M-12 -36 l-6 -12 l10 6 M12 -36 l6 -12 l-10 6" fill="#8e6342"/>`,
      spots: [],
    },
    shelves: {
      draw: () => [[-40, 70], [30, 0], [-30, -74]].map(([x, y]) => `<rect x="${x - 42}" y="${y}" width="84" height="11" rx="4" fill="#a8774f"/>
        <path d="M${x - 30} ${y + 11} l0 12 l10 -12 M${x + 30} ${y + 11} l0 12 l-10 -12" fill="#8e6342"/>`).join(""),
      spots: [{ x: -40, y: 70, pose: ["sit", "loaf"], kind: "perch" }, { x: 30, y: 0, pose: ["loaf", "sit"], kind: "perch" }, { x: -30, y: -74, pose: ["sit", "loaf"], kind: "perch" }],
    },
    perch: {
      draw: () => `<rect x="-66" y="-14" width="132" height="16" rx="8" fill="#e6a7b8"/><rect x="-62" y="-18" width="124" height="8" rx="4" fill="#f4c6d2"/>`,
      spots: [{ x: -20, y: -14, pose: ["sit", "loaf"], kind: "window" }],
    },
    sillplant: {
      draw: () => `<path d="M-14 -24 h28 l-4 24 h-20 z" fill="#d27d55"/><path d="M0 -24 q-12 -10 -6 -40 q6 -10 12 0 q4 22 -6 40" fill="#6aa35c"/>
        <path d="M-6 -46 q-14 -2 -14 -14 q8 0 12 8 M6 -40 q12 0 12 -12 q-8 0 -10 8" fill="#6aa35c"/><circle cx="2" cy="-66" r="4" fill="#f28fb0"/>`,
      spots: [],
    },
    lamp: {
      draw: () => `<line x1="0" y1="0" x2="0" y2="96" stroke="#5a4a3a" stroke-width="2.5"/><path d="M-34 136 l12 -40 h44 l12 40 z" fill="#f3c969"/>
        <ellipse cx="0" cy="136" rx="34" ry="6" fill="#e3b04f"/><circle class="bulb" cx="0" cy="140" r="8" fill="#fff4c4"/>`,
      glow: [0, 160, 190],
      spots: [],
    },
    lights: {
      draw: () => {
        let s = `<path d="M-170 14 q85 50 170 0 q85 50 170 0" fill="none" stroke="#4a5a3a" stroke-width="2"/>`;
        const cols = ["#ff8fa3", "#ffd36b", "#8fd3ff", "#b7f59a"];
        for (let i = 0; i <= 12; i++) {
          const t = i / 12, x = -170 + 340 * t, local = (t * 2) % 1;
          const y = 14 + 50 * 0.5 * (4 * local * (1 - local)) * 1.0;
          s += `<circle class="twinkle room-anim" cx="${r(x)}" cy="${r(y + 6)}" r="5" fill="${cols[i % 4]}" style="animation-delay:-${(i * 0.37).toFixed(2)}s"/>`;
        }
        return s;
      },
      glow: [0, 40, 260],
      spots: [],
    },
  };

  // What a thing looks like in the shop.
  function thumb(id) {
    const a = ITEMS[id];
    if (!a) {  // wallpapers and floors
      return `<svg viewBox="0 0 100 80" class="thumb"><defs>${DEFS}</defs><rect width="100" height="80" rx="10" fill="${id === "fl_wood" ? "#c99560" : `url(#${id})`}"/></svg>`;
    }
    const views = { box: "-80 -100 160 110", cushion: "-70 -50 140 60", post: "-60 -150 120 160", basket: "-75 -60 150 70", plant: "-70 -160 140 170",
      tree: "-110 -230 210 240", armchair: "-95 -160 190 170", mouse: "-40 -30 70 40", yarn: "-30 -40 70 50", rug: "-200 -65 400 130",
      painting: "-60 -50 120 100", clock: "-50 -55 100 105", shelves: "-90 -90 180 190", perch: "-75 -30 150 40", sillplant: "-30 -80 60 85",
      lamp: "-60 -5 120 160", lights: "-180 0 360 80" };
    return `<svg viewBox="${views[id] || "-80 -100 160 110"}" class="thumb"><defs>${CatArtDefs()}</defs>${a.draw()}${a.front ? a.front() : ""}</svg>`;
  }
  const CatArtDefs = () => (typeof CatArt !== "undefined" ? CatArt.DEFS.replace(/^<defs>|<\/defs>$/g, "") : "");

  function giftBox() {
    return `<g class="gift"><ellipse cx="0" cy="0" rx="62" ry="12" fill="#00000026"/>
      <rect x="-52" y="-86" width="104" height="86" rx="6" fill="#e56b7e"/><rect x="-10" y="-86" width="20" height="86" fill="#ffd36b"/>
      <g class="gift-lid"><rect x="-60" y="-104" width="120" height="24" rx="6" fill="#ef8394"/><rect x="-10" y="-104" width="20" height="24" fill="#ffd36b"/>
      <path d="M0 -104 q-30 -34 -40 -10 q-4 12 40 10 q30 -34 40 -10 q4 12 -40 10" fill="#ffd36b" stroke="#e8b84c" stroke-width="2"/></g></g>`;
  }

  function bowl(full) {
    return `<ellipse cx="0" cy="-2" rx="40" ry="8" fill="#00000022"/><path d="M-34 -22 q4 22 34 22 q30 0 34 -22 z" fill="#5b8fd6"/>
      <ellipse cx="0" cy="-22" rx="34" ry="8" fill="#4a79bd"/>${full ? `<ellipse cx="0" cy="-24" rx="28" ry="6" fill="#b5783f"/>
      ${[[-14, -26], [-4, -28], [8, -26], [16, -24], [0, -24], [-10, -23]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.2" fill="#8a5528"/>`).join("")}` : ""}
      <text x="0" y="-6" text-anchor="middle" font-size="9" font-weight="700" fill="#fff">CAT</text>`;
  }

  return { DEFS, room, ITEMS, thumb, giftBox, bowl, timeOfDay, SKY };
})();
