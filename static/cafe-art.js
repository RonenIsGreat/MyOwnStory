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
  <pattern id="wp_panels" width="80" height="600" patternUnits="userSpaceOnUse"><rect width="80" height="600" fill="#9a6a45"/><rect x="4" y="0" width="72" height="600" fill="#a8774f"/>
    <rect x="12" y="40" width="56" height="300" rx="4" fill="#9f6f49"/><rect x="12" y="380" width="56" height="190" rx="4" fill="#9f6f49"/></pattern>
  <pattern id="fl_tiles" width="80" height="80" patternUnits="userSpaceOnUse"><rect width="80" height="80" fill="#f3efe6"/><rect width="40" height="40" fill="#2f2c34"/><rect x="40" y="40" width="40" height="40" fill="#2f2c34"/></pattern>
  <pattern id="fl_carpet" width="24" height="24" patternUnits="userSpaceOnUse"><rect width="24" height="24" fill="#b9a5d8"/><circle cx="6" cy="6" r="1.4" fill="#c9b8e3"/><circle cx="18" cy="16" r="1.2" fill="#a993cc"/></pattern>
  <linearGradient id="floor-shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".22"/><stop offset=".3" stop-color="#000" stop-opacity="0"/></linearGradient>
  <linearGradient id="wall-shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".12"/><stop offset=".25" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".08"/></linearGradient>
  <radialGradient id="lamp-glow"><stop offset="0" stop-color="#ffd98a" stop-opacity=".55"/><stop offset="1" stop-color="#ffd98a" stop-opacity="0"/></radialGradient>
  <clipPath id="window-clip"><rect x="272" y="152" width="256" height="266" rx="6"/></clipPath>
  <clipPath id="round-clip"><circle cx="1000" cy="250" r="88"/></clipPath>
  <clipPath id="glass-clip"><rect x="1226" y="84" width="364" height="508"/></clipPath>
  <linearGradient id="water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9fd8f0"/><stop offset="1" stop-color="#4f9ccc"/></linearGradient>
  <radialGradient id="fire-glow"><stop offset="0" stop-color="#ffb347" stop-opacity=".6"/><stop offset="1" stop-color="#ff7a2f" stop-opacity="0"/></radialGradient>`;

  function floorLines(style, W = 800) {
    if (style !== "fl_wood") return "";
    let s = "";
    for (let i = 1; i < 12; i++) {
      const y = 600 + 400 * Math.pow(i / 12, 1.25);
      s += `<line x1="0" y1="${r(y)}" x2="${W}" y2="${r(y)}" stroke="#a7743f" stroke-width="2" opacity=".55"/>`;
      const prev = 600 + 400 * Math.pow((i - 1) / 12, 1.25);
      for (let x = (i % 2) * 90 + 40; x < W; x += 180) s += `<line x1="${x}" y1="${r(prev)}" x2="${x}" y2="${r(y)}" stroke="#a7743f" stroke-width="2" opacity=".4"/>`;
    }
    return s;
  }

  // st.width: 800, or wider once the café has grown (level 4: the reading nook, level 5: the garden room).
  function room(st) {
    const W = st.width || 800, floorFill = st.floor === "fl_wood" ? "#c99560" : `url(#${st.floor})`;
    const gold = st.level >= 6;
    return `
    <rect width="${W}" height="600" fill="url(#${st.wallpaper})"/>${st.room >= 2 ? nookWall() : ""}<rect width="${W}" height="600" fill="url(#wall-shade)"/>
    <rect y="600" width="${W}" height="400" fill="${floorFill}"/>${floorLines(st.floor, W)}<rect y="600" width="${W}" height="400" fill="url(#floor-shade)"/>
    <rect y="590" width="${W}" height="14" fill="#efe3d0"/><rect y="602" width="${W}" height="3" fill="#00000022"/>
    ${door()}${windowArt()}${st.room >= 2 ? nook() : ""}${st.room >= 3 ? garden() : ""}
    <g class="sign${gold ? " gold" : ""}"><line x1="340" y1="40" x2="340" y2="84" stroke="#8a6a4a" stroke-width="3"/><line x1="460" y1="40" x2="460" y2="84" stroke="#8a6a4a" stroke-width="3"/>
      <rect x="250" y="80" width="300" height="52" rx="14" fill="${gold ? "#b8862a" : "#7a5537"}"/><rect x="256" y="86" width="288" height="40" rx="10" fill="${gold ? "#e8bd4f" : "#93694a"}"/>
      ${gold ? `<path d="M232 106 l10 -6 l-2 12 z M568 106 l-10 -6 l2 12 z" fill="#e8bd4f"/><text x="400" y="74" text-anchor="middle" font-size="22">⭐ ⭐ ⭐</text>` : ""}
      <text class="sign-text" x="400" y="113" text-anchor="middle"${gold ? ' fill="#5a3a12"' : ""}></text></g>`;
  }

  // A pillar where the old wall ended.
  const pillar = (x) => `<rect x="${x - 18}" y="0" width="36" height="604" fill="#e9dcc8"/><rect x="${x - 18}" y="0" width="6" height="604" fill="#00000012"/>
    <rect x="${x - 24}" y="576" width="48" height="28" rx="4" fill="#d8c6ab"/><rect x="${x - 24}" y="60" width="48" height="16" rx="4" fill="#d8c6ab"/>`;

  // Level 4: a cosy reading nook to the right, with wood panelling and a round window.
  function nookWall() {
    return `<rect x="800" y="420" width="400" height="172" fill="#a8774f"/><rect x="800" y="420" width="400" height="10" fill="#8e6342"/>
      ${[840, 940, 1040, 1140].map((x) => `<rect x="${x - 34}" y="446" width="68" height="128" rx="5" fill="#9f6f49"/>`).join("")}`;
  }
  function nook() {
    return `<g class="nook">${pillar(800)}
      <circle cx="1000" cy="250" r="100" fill="#f7efe4"/><circle cx="1000" cy="250" r="94" fill="#e9dcc8"/>
      <g clip-path="url(#round-clip)"><rect class="sky" x="900" y="150" width="200" height="200"/>
        <g class="stars room-anim">${[[950, 200], [1030, 190], [1060, 250], [975, 280], [1010, 230]].map(([x, y], i) =>
          `<circle cx="${x}" cy="${y}" r="${i % 2 ? 1.6 : 2.4}" fill="#fff" style="animation-delay:-${i * 0.9}s"/>`).join("")}</g>
        <g class="clouds room-anim"><path d="M0 0 a12 12 0 0 1 22 -6 a15 15 0 0 1 28 4 a10 10 0 0 1 2 17 h-48 a9 9 0 0 1 -4 -15z" fill="#fff" opacity=".85" transform="translate(940 215)"/></g>
        <path d="M900 300 q50 -26 100 -6 q60 -24 100 4 v60 h-200z" fill="#6aa35c" class="hills"/></g>
      <rect x="996" y="152" width="8" height="196" fill="#f7efe4"/><rect x="902" y="246" width="196" height="8" fill="#f7efe4"/>
      <line x1="960" y1="40" x2="960" y2="70" stroke="#8a6a4a" stroke-width="2.5"/><line x1="1040" y1="40" x2="1040" y2="70" stroke="#8a6a4a" stroke-width="2.5"/>
      <rect x="930" y="66" width="140" height="34" rx="10" fill="#6e4a2e"/><text x="1000" y="89" text-anchor="middle" font-size="17" fill="#f6e7cf" font-family="Georgia, serif">📚 Reading nook</text></g>`;
  }

  // Level 5: a glass garden room, the garden outside and butterflies.
  function garden() {
    const flowers = [[1250, 560, "#f28fb0"], [1290, 548, "#ffd36b"], [1350, 566, "#b98ef0"], [1420, 552, "#f28fb0"], [1480, 562, "#fff"],
      [1530, 548, "#ffd36b"], [1570, 560, "#f28fb0"]];
    return `<g class="garden">${pillar(1200)}
      <rect x="1216" y="70" width="384" height="530" fill="#f7efe4"/>
      <g clip-path="url(#glass-clip)"><rect class="sky" x="1226" y="84" width="364" height="508"/>
        <g class="stars room-anim">${[[1260, 140], [1330, 120], [1420, 160], [1500, 110], [1560, 170], [1380, 220], [1290, 250], [1540, 260]].map(([x, y], i) =>
          `<circle cx="${x}" cy="${y}" r="${i % 3 ? 1.6 : 2.4}" fill="#fff" style="animation-delay:-${i * 0.6}s"/>`).join("")}</g>
        <g class="clouds room-anim"><path d="M0 0 a16 16 0 0 1 28 -8 a20 20 0 0 1 36 6 a12 12 0 0 1 4 22 h-62 a12 12 0 0 1 -6 -20z" fill="#fff" opacity=".9" transform="translate(1300 170)"/>
          <path d="M0 0 a12 12 0 0 1 22 -6 a15 15 0 0 1 28 4 a10 10 0 0 1 2 17 h-48 a9 9 0 0 1 -4 -15z" fill="#fff" opacity=".8" transform="translate(1470 230)"/></g>
        <path d="M1226 420 q90 -50 180 -10 q100 -40 184 6 v176 h-364z" fill="#7fb36e" class="hills"/>
        <g class="hills"><rect x="1470" y="300" width="18" height="150" fill="#7a5537"/><circle cx="1479" cy="290" r="62" fill="#5f9e5a"/><circle cx="1440" cy="320" r="40" fill="#6aa35c"/>
          <circle cx="1520" cy="318" r="44" fill="#57944f"/></g>
        <path d="M1226 520 q60 -30 120 -4 q60 -26 120 0 q70 -24 124 4 v76 h-364z" fill="#5a9450" class="hills"/>
        ${flowers.map(([x, y, c]) => `<g class="hills"><line x1="${x}" y1="${y}" x2="${x}" y2="${y + 40}" stroke="#4e8f59" stroke-width="3"/>
          <circle cx="${x}" cy="${y}" r="8" fill="${c}"/><circle cx="${x}" cy="${y}" r="3" fill="#f6c94c"/></g>`).join("")}</g>
      ${[1322, 1418, 1514].map((x) => `<rect x="${x - 4}" y="80" width="8" height="516" fill="#f7efe4"/>`).join("")}
      <rect x="1220" y="326" width="376" height="8" fill="#f7efe4"/><rect x="1216" y="584" width="384" height="16" fill="#efe0cb"/>
      <path d="M1216 70 h384" stroke="#d8c6ab" stroke-width="10"/>
      ${[1250, 1330, 1450, 1560].map((x, i) => `<path d="M${x} 66 q${i % 2 ? 8 : -8} 40 ${i % 2 ? -4 : 6} ${70 + i * 14}" stroke="#5fa36a" stroke-width="4" fill="none"/>
        <circle cx="${x + (i % 2 ? -4 : 6)}" cy="${136 + i * 14}" r="7" fill="#5fa36a"/>`).join("")}
      ${[[1300, 470], [1450, 420], [1540, 500]].map(([x, y], i) => butterfly(x, y, ["#f28fb0", "#8fd3ff", "#ffd36b"][i], i)).join("")}</g>`;
  }
  const butterfly = (x, y, c, i) => `<g class="butterfly room-anim" style="animation-delay:-${i * 3.1}s"><g transform="translate(${x} ${y})">
    <g class="wings"><ellipse cx="-6" cy="-3" rx="7" ry="5" fill="${c}"/><ellipse cx="6" cy="-3" rx="7" ry="5" fill="${c}"/>
    <ellipse cx="-5" cy="4" rx="4.5" ry="3.5" fill="${c}"/><ellipse cx="5" cy="4" rx="4.5" ry="3.5" fill="${c}"/></g>
    <rect x="-1.2" y="-7" width="2.4" height="14" rx="1.2" fill="#3a2a20"/></g></g>`;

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
    feather: {
      draw: () => `<g class="toy-body"><line x1="-40" y1="-4" x2="14" y2="-12" stroke="#8a5a2e" stroke-width="3.5" stroke-linecap="round"/>
        <path d="M14 -12 q10 -22 30 -16 q-6 8 -4 10 q8 2 10 10 q-18 4 -36 -4" fill="#f28fb0"/><path d="M16 -12 q14 -8 30 -10" stroke="#d9668b" stroke-width="1.5" fill="none"/>
        <path d="M22 -16 q2 -12 12 -16" stroke="#8fd3ff" stroke-width="4" fill="none" stroke-linecap="round"/></g>`,
      spots: [{ x: 0, y: 0, kind: "play" }],
    },
    tunnel: {
      draw: () => `<ellipse cx="10" cy="-2" rx="96" ry="10" fill="#00000022"/><rect x="-80" y="-58" width="170" height="56" rx="28" fill="#6f9fd1"/>
        ${[-50, -20, 10, 40, 70].map((x) => `<path d="M${x} -58 q8 28 0 56" stroke="#5b88b8" stroke-width="3" fill="none"/>`).join("")}
        <rect x="-80" y="-58" width="170" height="14" rx="7" fill="#8fb8e2" opacity=".6"/>
        <ellipse cx="-80" cy="-30" rx="20" ry="28" fill="#8fb8e2"/><ellipse cx="-80" cy="-30" rx="14" ry="22" fill="#2c3d5a"/>`,
      spots: [{ x: -112, y: 0, pose: ["loaf", "sit"], kind: "hide" }],
    },
    fishtank: {
      draw: () => `<rect x="-72" y="-70" width="144" height="70" rx="6" fill="#8e6342"/><rect x="-64" y="-62" width="62" height="54" rx="4" fill="#a8774f"/>
        <rect x="2" y="-62" width="62" height="54" rx="4" fill="#a8774f"/><circle cx="-8" cy="-35" r="3" fill="#e6c36a"/><circle cx="8" cy="-35" r="3" fill="#e6c36a"/>
        <rect x="-70" y="-182" width="140" height="112" rx="6" fill="url(#water)" opacity=".92"/>
        <path d="M-70 -86 q20 -10 40 0 q20 10 40 0 q20 -10 40 0 q20 10 30 2 v18 h-150z" fill="#d9c08a"/>
        <path d="M-46 -76 q-6 -40 4 -70 M-40 -76 q8 -30 -2 -56 M44 -76 q6 -34 -4 -60" stroke="#4e8f59" stroke-width="5" fill="none" stroke-linecap="round"/>
        <g class="fish room-anim"><path d="M0 0 q10 -9 20 0 q-10 9 -20 0 l-8 -6 v12z" fill="#ff9a52" transform="translate(-30 -140)"/></g>
        <g class="fish room-anim" style="animation-delay:-4s;animation-duration:11s"><path d="M0 0 q8 -7 16 0 q-8 7 -16 0 l-6 -5 v10z" fill="#ffd36b" transform="translate(10 -112)"/></g>
        <g class="bubbles room-anim">${[[30, -100], [34, -130], [28, -160]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${3 - i * 0.6}" fill="#fff" opacity=".7"/>`).join("")}</g>
        <rect x="-70" y="-182" width="140" height="112" rx="6" fill="none" stroke="#e8f5fb" stroke-width="5"/><rect x="-74" y="-188" width="148" height="10" rx="4" fill="#4a5a6a"/>
        <rect x="-60" y="-176" width="16" height="96" fill="#fff" opacity=".25"/>`,
      spots: [{ x: -104, y: 0, pose: ["sit"], kind: "window" }, { x: 20, y: -188, pose: ["loaf", "sit"], kind: "perch" }],
    },
    fireplace: {
      draw: () => `<rect x="-112" y="-178" width="224" height="178" rx="6" fill="#b8a48c"/>
        ${[0, 1, 2, 3, 4, 5].map((i) => `<line x1="-112" y1="${-28 - i * 26}" x2="112" y2="${-28 - i * 26}" stroke="#a38f76" stroke-width="2"/>`).join("")}
        <rect x="-128" y="-196" width="256" height="22" rx="6" fill="#7a5537"/><path d="M-66 0 v-92 q66 -50 132 0 v92z" fill="#2a1d18"/>
        <rect x="-50" y="-22" width="100" height="12" rx="6" fill="#6e4524"/><rect x="-40" y="-30" width="80" height="12" rx="6" fill="#8a5a2e"/>
        <g class="flame room-anim"><path d="M-30 -26 q-8 -40 12 -62 q-2 30 14 36 q4 -26 18 -40 q10 32 -4 66z" fill="#ff8a3d"/></g>
        <g class="flame room-anim" style="animation-delay:-.6s"><path d="M-16 -26 q-4 -26 10 -40 q2 18 10 22 q4 -14 10 -20 q8 22 -6 38z" fill="#ffd36b"/></g>
        <circle cx="0" cy="-50" r="90" fill="url(#fire-glow)" class="flame-glow room-anim"/>
        <rect x="-94" y="-224" width="20" height="28" rx="4" fill="#d27d55"/><circle cx="80" cy="-212" r="14" fill="#f4d36b"/><rect x="76" y="-216" width="8" height="20" fill="#e6c36a"/>`,
      glow: [0, -70, 230],
      spots: [{ x: 0, y: 30, pose: ["sleep", "loaf"], kind: "sleep" }],
    },
    bookcase: {
      draw: () => `<rect x="-66" y="-210" width="132" height="210" rx="6" fill="#7a5537"/><rect x="-58" y="-202" width="116" height="194" fill="#5e3f28"/>
        ${[-150, -96, -42].map((y) => `<rect x="-58" y="${y}" width="116" height="8" fill="#7a5537"/>`).join("")}
        ${[[-202, -150], [-150, -96], [-96, -42], [-42, -8]].map(([top, bottom], row) => {
          let x = -54, out = "";
          const cols = ["#c4555f", "#5b8fd6", "#e6c36a", "#6aa35c", "#b98ef0", "#ef9fb3", "#4a868a"];
          for (let i = 0; x < 48; i++) { const w = 9 + ((i * 7 + row * 3) % 6), h = (bottom - top) - 6 - ((i * 5 + row) % 3) * 6;
            out += `<rect x="${x}" y="${bottom - h}" width="${w}" height="${h}" rx="1.5" fill="${cols[(i + row * 2) % cols.length]}"/>`; x += w + 2; }
          return out; }).join("")}`,
      spots: [{ x: 0, y: -210, pose: ["loaf", "sit", "sleep"], kind: "perch" }],
    },
    hammock: {
      draw: () => `<ellipse cx="0" cy="-2" rx="84" ry="9" fill="#00000022"/><path d="M-80 0 l18 -110 l18 110 M80 0 l-18 -110 l-18 110" stroke="#a8774f" stroke-width="7" fill="none" stroke-linejoin="round"/>
        <line x1="-62" y1="-108" x2="62" y2="-108" stroke="#8e6342" stroke-width="5"/>
        <g class="swing room-anim"><path d="M-58 -102 q58 70 116 0" fill="#f6bccb" stroke="#ef9fb3" stroke-width="3"/></g>`,
      front: () => `<g class="swing room-anim"><path d="M-58 -102 q58 76 116 0 q-58 46 -116 0z" fill="#ef9fb3"/>
        ${[-30, 0, 30].map((x) => `<path d="M${x} -${x ? 70 : 64} l0 10" stroke="#fff" stroke-width="2" opacity=".6"/>`).join("")}</g>`,
      spots: [{ x: 0, y: -70, pose: ["sleep", "loaf"], kind: "sleep", inside: true }],
    },
    walkway: {
      draw: () => [[-36, 90], [14, 40], [-26, -10], [24, -60]].map(([x, y]) => `<rect x="${x - 30}" y="${y}" width="60" height="12" rx="5" fill="#a8774f"/>
        <rect x="${x - 26}" y="${y - 4}" width="52" height="6" rx="3" fill="#d3b8e6"/><path d="M${x - 20} ${y + 12} l0 10 l8 -10 M${x + 20} ${y + 12} l0 10 l-8 -10" fill="#8e6342"/>`).join(""),
      spots: [{ x: -36, y: 90, pose: ["sit", "loaf"], kind: "perch" }, { x: -26, y: -10, pose: ["loaf", "sit"], kind: "perch" }, { x: 24, y: -60, pose: ["sit", "loaf"], kind: "perch" }],
    },
    fountain: {
      draw: () => `<ellipse cx="0" cy="-2" rx="64" ry="10" fill="#00000022"/><path d="M-58 -40 q4 40 58 40 q54 0 58 -40z" fill="#8fb8e2"/>
        <ellipse cx="0" cy="-40" rx="58" ry="12" fill="#6f9fd1"/><ellipse cx="0" cy="-40" rx="48" ry="8" fill="url(#water)"/>
        <rect x="-6" y="-92" width="12" height="52" rx="5" fill="#8fb8e2"/><ellipse cx="0" cy="-92" rx="16" ry="5" fill="#6f9fd1"/>
        <g class="water room-anim"><path d="M0 -94 q-20 -22 -30 46 M0 -94 q20 -22 30 46" stroke="#cfeefa" stroke-width="3.5" fill="none" stroke-dasharray="7 6" stroke-linecap="round"/></g>`,
      spots: [{ x: 84, y: 0, pose: ["sit"], kind: "window" }],
    },
    flowerbed: {
      draw: () => `<rect x="-80" y="-44" width="160" height="44" rx="6" fill="#8e6342"/><rect x="-80" y="-44" width="160" height="10" rx="5" fill="#a8774f"/>
        ${[-60, -36, -12, 12, 36, 60].map((x, i) => `<line x1="${x}" y1="-44" x2="${x + (i % 2 ? 4 : -4)}" y2="-84" stroke="#4e8f59" stroke-width="4"/>
          <path d="M${x} -60 q-14 -4 -16 -14 q12 0 16 8" fill="#5fa36a"/>
          <circle cx="${x + (i % 2 ? 4 : -4)}" cy="-88" r="11" fill="${["#f28fb0", "#ffd36b", "#b98ef0", "#ff8fa3", "#fff", "#8fd3ff"][i]}"/><circle cx="${x + (i % 2 ? 4 : -4)}" cy="-88" r="4" fill="#f6c94c"/>`).join("")}
        ${butterfly(40, -120, "#8fd3ff", 1)}`,
      spots: [],
    },
    catgrass: {
      draw: () => `<g class="toy-body"><path d="M-18 -22 h36 l-5 22 h-26z" fill="#d27d55"/>
        ${[-14, -9, -4, 0, 4, 9, 14].map((x, i) => `<path d="M${x} -22 q${i % 2 ? 6 : -6} -14 ${i % 2 ? 2 : -2} -${26 + (i % 3) * 6}" stroke="#6aa35c" stroke-width="3" fill="none" stroke-linecap="round"/>`).join("")}</g>`,
      spots: [{ x: 0, y: 0, kind: "play" }],
    },
    castle: {
      draw: () => {
        const tower = (x, top, w) => `<rect x="${x - w / 2}" y="${top}" width="${w}" height="${-top}" fill="#e9dcc8"/>
          ${[0, 1, 2].map((i) => `<rect x="${x - w / 2 + i * (w / 3) + 2}" y="${top - 16}" width="${w / 3 - 8}" height="18" fill="#e9dcc8"/>`).join("")}
          <rect x="${x - w / 2}" y="${top}" width="${w}" height="8" fill="#d8c6ab"/><path d="M${x - 8} ${top + 50} v-12 q8 -10 16 0 v12z" fill="#5a3a5a"/>
          <line x1="${x}" y1="${top - 16}" x2="${x}" y2="${top - 60}" stroke="#7a5537" stroke-width="3"/><path d="M${x} ${top - 60} l30 8 l-30 9z" fill="#ef6f8a" class="flag room-anim"/>`;
        return `<g transform="scale(.8)"><ellipse cx="0" cy="-2" rx="140" ry="14" fill="#00000026"/><rect x="-90" y="-150" width="180" height="150" fill="#f2e7d6"/>
          ${[0, 1, 2, 3, 4].map((i) => `<rect x="${-90 + i * 38 + 3}" y="-168" width="28" height="20" fill="#f2e7d6"/>`).join("")}
          ${tower(-100, -230, 64)}${tower(100, -260, 64)}
          <path d="M-36 0 v-70 q36 -46 72 0 v70z" fill="#3a2a3a"/><path d="M-36 0 v-70 q36 -46 72 0 v70" stroke="#a8774f" stroke-width="6" fill="none"/>
          ${[-24, -8, 8, 24].map((x) => `<line x1="${x}" y1="-80" x2="${x}" y2="-40" stroke="#8a6a4a" stroke-width="3"/>`).join("")}
          <path d="M-54 -112 l8 -18 l8 18z M46 -112 l8 -18 l8 18z" fill="#f4d36b"/></g>`;
      },
      spots: [{ x: -80, y: -197, pose: ["loaf", "sit"], kind: "perch" }, { x: 80, y: -221, pose: ["sit", "loaf", "sleep"], kind: "perch" },
        { x: 0, y: -2, pose: ["loaf"], kind: "hide" }],
    },
  };

  // What a thing looks like in the shop.
  function thumb(id) {
    const a = ITEMS[id];
    if (id === "goldbowl") return `<svg viewBox="-50 -40 100 48" class="thumb">${bowl(true, true)}</svg>`;
    if (!a) {  // wallpapers and floors
      return `<svg viewBox="0 0 100 80" class="thumb"><defs>${DEFS}</defs><rect width="100" height="80" rx="10" fill="${id === "fl_wood" ? "#c99560" : `url(#${id})`}"/></svg>`;
    }
    const views = { box: "-80 -100 160 110", cushion: "-70 -50 140 60", post: "-60 -150 120 160", basket: "-75 -60 150 70", plant: "-70 -160 140 170",
      tree: "-110 -230 210 240", armchair: "-95 -160 190 170", mouse: "-40 -30 70 40", yarn: "-30 -40 70 50", rug: "-200 -65 400 130",
      painting: "-60 -50 120 100", clock: "-50 -55 100 105", shelves: "-90 -90 180 190", perch: "-75 -30 150 40", sillplant: "-30 -80 60 85",
      lamp: "-60 -5 120 160", lights: "-180 0 360 80", feather: "-50 -40 110 50", tunnel: "-140 -70 240 80",
      fishtank: "-120 -200 220 210", fireplace: "-135 -240 270 250", bookcase: "-80 -230 160 240", hammock: "-95 -125 190 135",
      walkway: "-80 -75 160 180", fountain: "-75 -110 170 120", flowerbed: "-95 -135 190 145", catgrass: "-30 -60 60 65",
      castle: "-120 -265 240 272" };
    return `<svg viewBox="${views[id] || "-80 -100 160 110"}" class="thumb"><defs>${CatArtDefs()}</defs>${a.draw()}${a.front ? a.front() : ""}</svg>`;
  }
  const CatArtDefs = () => (typeof CatArt !== "undefined" ? CatArt.DEFS.replace(/^<defs>|<\/defs>$/g, "") : "");

  function giftBox() {
    return `<g class="gift"><ellipse cx="0" cy="0" rx="62" ry="12" fill="#00000026"/>
      <rect x="-52" y="-86" width="104" height="86" rx="6" fill="#e56b7e"/><rect x="-10" y="-86" width="20" height="86" fill="#ffd36b"/>
      <g class="gift-lid"><rect x="-60" y="-104" width="120" height="24" rx="6" fill="#ef8394"/><rect x="-10" y="-104" width="20" height="24" fill="#ffd36b"/>
      <path d="M0 -104 q-30 -34 -40 -10 q-4 12 40 10 q30 -34 40 -10 q4 12 -40 10" fill="#ffd36b" stroke="#e8b84c" stroke-width="2"/></g></g>`;
  }

  function bowl(full, gold) {
    return `<ellipse cx="0" cy="-2" rx="40" ry="8" fill="#00000022"/><path d="M-34 -22 q4 22 34 22 q30 0 34 -22 z" fill="${gold ? "#e8bd4f" : "#5b8fd6"}"/>
      <ellipse cx="0" cy="-22" rx="34" ry="8" fill="${gold ? "#c9992e" : "#4a79bd"}"/>${full ? `<ellipse cx="0" cy="-24" rx="28" ry="6" fill="#b5783f"/>
      ${[[-14, -26], [-4, -28], [8, -26], [16, -24], [0, -24], [-10, -23]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.2" fill="#8a5528"/>`).join("")}` : ""}
      <text x="0" y="-6" text-anchor="middle" font-size="9" font-weight="700" fill="${gold ? "#7a5212" : "#fff"}">${gold ? "★" : "CAT"}</text>`;
  }

  return { DEFS, room, ITEMS, thumb, giftBox, bowl, timeOfDay, SKY };
})();
