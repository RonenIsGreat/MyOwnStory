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
  <clipPath id="loft-sky"><rect x="330" y="40" width="140" height="130"/></clipPath>
  <clipPath id="spa-sky"><circle cx="470" cy="270" r="88"/></clipPath>
  <clipPath id="attic-sky"><circle cx="400" cy="300" r="118"/></clipPath>
  <pattern id="fl_loft" width="10" height="10" patternUnits="userSpaceOnUse"><rect width="10" height="10" fill="#b98a5c"/></pattern>
  <clipPath id="glass-clip"><rect x="1226" y="84" width="364" height="508"/></clipPath>
  <linearGradient id="water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9fd8f0"/><stop offset="1" stop-color="#4f9ccc"/></linearGradient>
  <pattern id="wp_loft" width="70" height="600" patternUnits="userSpaceOnUse"><rect width="70" height="600" fill="#c9a07a"/><rect width="3" height="600" fill="#b08660"/>
    <circle cx="20" cy="120" r="2" fill="#a77c57"/><circle cx="48" cy="420" r="2" fill="#a77c57"/></pattern>
  <pattern id="wp_spa" width="50" height="50" patternUnits="userSpaceOnUse"><rect width="50" height="50" fill="#d7efee"/><rect x="1" y="1" width="48" height="48" rx="4" fill="#e6f6f5"/></pattern>
  <pattern id="fl_spa" width="60" height="60" patternUnits="userSpaceOnUse"><rect width="60" height="60" fill="#bfe0e6"/><rect x="2" y="2" width="56" height="56" rx="3" fill="#d4ecef"/></pattern>
  <pattern id="fl_terrace" width="70" height="40" patternUnits="userSpaceOnUse"><rect width="70" height="40" fill="#c46f4b"/><rect x="2" y="2" width="66" height="36" rx="2" fill="#d27d55"/></pattern>
  <pattern id="wp_brick" width="60" height="30" patternUnits="userSpaceOnUse"><rect width="60" height="30" fill="#b8604a"/><rect x="1" y="1" width="58" height="13" fill="#c96f55"/>
    <rect x="-29" y="16" width="58" height="13" fill="#c96f55"/><rect x="31" y="16" width="58" height="13" fill="#c96f55"/></pattern>
  <pattern id="wp_dome" width="120" height="120" patternUnits="userSpaceOnUse"><rect width="120" height="120" fill="#1f2a55"/>
    <circle cx="20" cy="30" r="1.6" fill="#fff"/><circle cx="80" cy="18" r="1.2" fill="#fff"/><circle cx="100" cy="80" r="2" fill="#f4d36b"/><circle cx="44" cy="96" r="1.2" fill="#fff"/></pattern>
  <radialGradient id="steam"><stop offset="0" stop-color="#fff" stop-opacity=".7"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
  <radialGradient id="moon-glow"><stop offset="0" stop-color="#fff6c8" stop-opacity=".6"/><stop offset="1" stop-color="#fff6c8" stop-opacity="0"/></radialGradient>
  <pattern id="th_logs" width="220" height="40" patternUnits="userSpaceOnUse"><rect width="220" height="40" fill="#7a5233"/><rect y="2" width="220" height="36" rx="18" fill="#b5835a"/>
    <rect y="9" width="220" height="6" rx="3" fill="#c99a6e" opacity=".7"/><circle cx="70" cy="24" r="3" fill="#8e6342" opacity=".6"/><circle cx="170" cy="18" r="2" fill="#8e6342" opacity=".5"/></pattern>
  <pattern id="th_darkwood" width="180" height="36" patternUnits="userSpaceOnUse"><rect width="180" height="36" fill="#5e3e26"/><rect width="178" height="34" fill="#7a5233"/><rect x="60" y="0" width="2" height="36" fill="#5e3e26"/></pattern>
  <pattern id="th_sea" width="120" height="600" patternUnits="userSpaceOnUse"><rect width="120" height="600" fill="#e6f4fa"/>
    ${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => `<rect y="${i * 40 + 38}" width="120" height="2" fill="#c3dfec"/>`).join("")}
    ${[[452, 0, "#a5dbe6"], [492, 30, "#5cb6d3"], [534, 0, "#2f8ab8"]].map(([y, dx, c]) => `<path d="M${-dx} ${y} q30 -30 60 0 t60 0 t60 0 V600 H${-dx}z" fill="${c}"/>
      <path d="M${-dx} ${y} q30 -30 60 0 t60 0 t60 0" stroke="#fff" stroke-width="5" fill="none" opacity=".9"/>`).join("")}</pattern>
  <pattern id="th_sand" width="160" height="120" patternUnits="userSpaceOnUse"><rect width="160" height="120" fill="#f0d8a6"/>
    <path d="M10 30 q20 -8 40 0 t40 0 M80 88 q20 -8 40 0 t30 0" stroke="#e0c288" stroke-width="3" fill="none" stroke-linecap="round"/>
    ${[[24, 62], [62, 12], [70, 70], [118, 26], [142, 58], [36, 104], [104, 112], [150, 100]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${1.4 + (i % 3) * 0.5}" fill="${i % 2 ? "#d3b070" : "#fff3d6"}"/>`).join("")}</pattern>
  <pattern id="th_blossom" width="80" height="80" patternUnits="userSpaceOnUse"><rect width="80" height="80" fill="#fbe7ee"/>
    ${[[20, 22], [60, 62]].map(([x, y]) => [0, 72, 144, 216, 288].map((a) => `<circle cx="${(x + 6 * Math.cos(a * Math.PI / 180)).toFixed(1)}" cy="${(y + 6 * Math.sin(a * Math.PI / 180)).toFixed(1)}" r="4" fill="#f6bccb"/>`).join("") + `<circle cx="${x}" cy="${y}" r="2.5" fill="#f2d27a"/>`).join("")}</pattern>
  <pattern id="th_pale" width="180" height="34" patternUnits="userSpaceOnUse"><rect width="180" height="34" fill="#d9bd98"/><rect width="178" height="32" fill="#ead3b5"/><rect x="90" width="2" height="34" fill="#d9bd98"/></pattern>
  <pattern id="th_plum" width="70" height="600" patternUnits="userSpaceOnUse"><rect width="70" height="600" fill="#6e3f63"/><rect width="3" height="600" fill="#5a3450"/>
    <circle cx="24" cy="140" r="2" fill="#5a3450"/><circle cx="50" cy="430" r="2" fill="#5a3450"/></pattern>
  <pattern id="th_lawn" width="40" height="30" patternUnits="userSpaceOnUse"><rect width="40" height="30" fill="#7fb36e"/><path d="M6 24 l3 -9 M18 28 l-2 -10 M30 22 l3 -8" stroke="#6aa35c" stroke-width="2"/></pattern>
  <pattern id="th_rosetile" width="50" height="50" patternUnits="userSpaceOnUse"><rect width="50" height="50" fill="#f3c9d5"/><rect x="1" y="1" width="48" height="48" rx="4" fill="#fbe6eb"/></pattern>
  <pattern id="th_rosefloor" width="60" height="60" patternUnits="userSpaceOnUse"><rect width="60" height="60" fill="#e3a8b9"/><rect x="2" y="2" width="56" height="56" rx="3" fill="#f0c3cf"/></pattern>
  <pattern id="th_aurora" width="400" height="600" patternUnits="userSpaceOnUse"><rect width="400" height="600" fill="#0f2238"/>
    ${Array.from({ length: 26 }, (_, i) => `<circle cx="${(i * 151) % 400}" cy="${(i * 67) % 440}" r="${1 + (i % 3) * 0.6}" fill="${i % 5 ? "#fff" : "#c8f7e0"}"/>`).join("")}
    <path d="M0 520 L60 440 L110 490 L190 400 L260 486 L320 432 L400 520 V600 H0z" fill="#34557c"/><path d="M190 400 L160 434 l14 -3 l12 13 l14 -14 l18 8z M60 440 L38 469 l14 -3 l10 9 l16 -16z M320 432 l-20 18 l14 1 l10 9 l14 -9z" fill="#e6f4ff"/>
    ${[14, 44, 78, 120, 150, 186, 222, 262, 300, 336, 372].map((x, i) => `<path d="M${x - 14} 600 L${x} ${520 + (i % 3) * 14} L${x + 14} 600z" fill="#16324a"/>`).join("")}</pattern>
  <pattern id="th_ice" width="560" height="400" patternUnits="userSpaceOnUse"><rect width="560" height="400" fill="#a3cde2"/><ellipse cx="150" cy="110" rx="130" ry="40" fill="#b4d9ea"/><ellipse cx="430" cy="290" rx="120" ry="44" fill="#b4d9ea"/><ellipse cx="400" cy="70" rx="80" ry="22" fill="#97c3da"/>
    <path d="M40 150 l70 -26 l46 18 l80 -34 M110 124 l-14 -38 M156 142 l22 40 l52 12 M330 300 l58 24 l40 -30 l74 16 M388 324 l-10 40 M428 294 l14 -46 l44 -20" stroke="#e2f5fc" stroke-width="2.5" fill="none" opacity=".85" stroke-linejoin="round"/>
    <path d="M300 80 h60 M322 92 h24 M60 280 h70 M88 293 h30 M470 150 h46 M210 350 h40" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".5"/></pattern>
  <pattern id="th_moss" width="120" height="90" patternUnits="userSpaceOnUse"><rect width="120" height="90" fill="#5d8a62"/><ellipse cx="30" cy="24" rx="26" ry="12" fill="#6a9a6c"/><ellipse cx="90" cy="64" rx="28" ry="13" fill="#527d59"/>
    ${[[18, 60, "#f9c9d8"], [58, 40, "#fff"], [98, 18, "#f2d27a"], [72, 80, "#cdb8f0"]].map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="3.4" fill="${c}"/>`).join("")}</pattern>
  <radialGradient id="ice-glow"><stop offset="0" stop-color="#a8f0ff" stop-opacity=".6"/><stop offset="1" stop-color="#a8f0ff" stop-opacity="0"/></radialGradient>
  <linearGradient id="aurora-green" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7ef0b8" stop-opacity="0"/><stop offset=".8" stop-color="#7ef0b8" stop-opacity=".75"/><stop offset="1" stop-color="#5cd0e0" stop-opacity=".1"/></linearGradient>
  <linearGradient id="aurora-violet" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b48cf0" stop-opacity="0"/><stop offset=".75" stop-color="#b48cf0" stop-opacity=".7"/><stop offset="1" stop-color="#f08cc8" stop-opacity=".1"/></linearGradient>
  <linearGradient id="mirror-shine" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></linearGradient>
  <radialGradient id="fire-glow"><stop offset="0" stop-color="#ffb347" stop-opacity=".6"/><stop offset="1" stop-color="#ff7a2f" stop-opacity="0"/></radialGradient>`;

  function floorLines(style, W = 800, x0 = 0) {
    if (style !== "fl_wood") return "";
    let s = "";
    for (let i = 1; i < 12; i++) {
      const y = 600 + 400 * Math.pow(i / 12, 1.25);
      s += `<line x1="${x0}" y1="${r(y)}" x2="${x0 + W}" y2="${r(y)}" stroke="#a7743f" stroke-width="2" opacity=".55"/>`;
      const prev = 600 + 400 * Math.pow((i - 1) / 12, 1.25);
      for (let x = x0 + (i % 2) * 90 + 40; x < x0 + W; x += 180) s += `<line x1="${x}" y1="${r(prev)}" x2="${x}" y2="${r(y)}" stroke="#a7743f" stroke-width="2" opacity=".4"/>`;
    }
    return s;
  }

  // The café: 800 wide, and the wings she has built (g: {x0, x1, wings}): the reading nook and the garden room to the
  // right, the cake counter to the left (from x -400).
  // th: a look she chose for the room (its own walls, floor and decorations), over the wallpaper and floor from the shop.
  function room(st, g, th) {
    const { x0, x1, wings } = g, W = x1 - x0, has = (w) => wings.includes(w);
    const floor = th?.floor || st.floor, floorFill = floor === "fl_wood" ? "#c99560" : `url(#${floor})`;
    const gold = st.level >= 6;
    return `
    <rect x="${x0}" width="${W}" height="600" fill="url(#${th?.wall || st.wallpaper})"/>${has("nook") ? nookWall() : ""}<rect x="${x0}" width="${W}" height="600" fill="url(#wall-shade)"/>
    <rect x="${x0}" y="600" width="${W}" height="400" fill="${floorFill}"/>${floorLines(floor, W, x0)}<rect x="${x0}" y="600" width="${W}" height="400" fill="url(#floor-shade)"/>
    <rect x="${x0}" y="590" width="${W}" height="14" fill="${th?.skirting || "#efe3d0"}"/><rect x="${x0}" y="602" width="${W}" height="3" fill="#00000022"/>
    ${door()}${windowArt()}${has("nook") ? nook() : ""}${has("garden") ? garden() : ""}${has("counter") ? WING_ART.counter() : ""}${th && DECO[th.id] ? DECO[th.id](g) : ""}
    <g class="sign${gold ? " gold" : ""}"><line x1="340" y1="40" x2="340" y2="84" stroke="#8a6a4a" stroke-width="3"/><line x1="460" y1="40" x2="460" y2="84" stroke="#8a6a4a" stroke-width="3"/>
      <rect x="250" y="80" width="300" height="52" rx="14" fill="${gold ? "#b8862a" : "#7a5537"}"/><rect x="256" y="86" width="288" height="40" rx="10" fill="${gold ? "#e8bd4f" : "#93694a"}"/>
      ${gold ? `<path d="M232 106 l10 -6 l-2 12 z M568 106 l-10 -6 l2 12 z" fill="#e8bd4f"/><text x="400" y="74" text-anchor="middle" font-size="22">⭐ ⭐ ⭐</text>` : ""}
      <text class="sign-text" x="400" y="113" text-anchor="middle"${gold ? ' fill="#5a3a12"' : ""}></text></g>`;
  }

  // From level 7: a room of its own for each level. 800 wide, a door on the left back to the rest of the café, and the
  // wings she has built for it (g: {x0, x1, wings}), 400 wide to the left or right.
  function areaRoom(area, name, g = { x0: 0, x1: 800, wings: [] }, th = null) {
    const look = { ...AREAS[area], ...(th ? { wall: th.wall || AREAS[area].wall, floor: th.floor || AREAS[area].floor, skirting: th.skirting || AREAS[area].skirting } : {}) };
    const { x0, x1, wings } = g, W = x1 - x0;
    return `<rect x="${x0}" width="${W}" height="600" fill="url(#${look.wall})"/>${look.back ? look.back() : ""}<rect x="${x0}" width="${W}" height="600" fill="url(#wall-shade)"/>
      <rect x="${x0}" y="600" width="${W}" height="400" fill="url(#${look.floor})"/>${look.floor === "fl_loft" ? floorLines("fl_wood", W, x0) : ""}<rect x="${x0}" y="600" width="${W}" height="400" fill="url(#floor-shade)"/>
      <rect x="${x0}" y="590" width="${W}" height="14" fill="${look.skirting}"/><rect x="${x0}" y="602" width="${W}" height="3" fill="#00000022"/>
      ${wings.map((w) => (WING_ART[w] ? WING_ART[w]() : "")).join("")}${look.door()}${look.front ? look.front() : ""}${th && DECO[th.id] ? DECO[th.id](g) : ""}
      <g class="sign" transform="translate(${look.signX || 0} 0)"><line x1="440" y1="${look.signY - 40}" x2="440" y2="${look.signY}" stroke="#8a6a4a" stroke-width="3"/><line x1="600" y1="${look.signY - 40}" x2="600" y2="${look.signY}" stroke="#8a6a4a" stroke-width="3"/>
        <rect x="410" y="${look.signY - 4}" width="220" height="40" rx="12" fill="#7a5537"/><text x="520" y="${look.signY + 23}" text-anchor="middle" font-size="19" fill="#fff4dc" font-family="Georgia, serif">${name}</text></g>`;
  }
  const sky = (x, y, w, h) => `<rect class="sky" x="${x}" y="${y}" width="${w}" height="${h}"/>
    <g class="stars room-anim">${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<circle cx="${x + ((i * 97) % w)}" cy="${y + ((i * 53) % h)}" r="${i % 3 ? 1.5 : 2.3}" fill="#fff" style="animation-delay:-${i * 0.7}s"/>`).join("")}</g>
    <g class="clouds room-anim"><path d="M0 0 a16 16 0 0 1 28 -8 a20 20 0 0 1 36 6 a12 12 0 0 1 4 22 h-62 a12 12 0 0 1 -6 -20z" fill="#fff" opacity=".9" transform="translate(${x + w * 0.2} ${y + h * 0.35})"/></g>`;
  const plainDoor = (fill, panel) => `<g class="door"><rect x="38" y="322" width="128" height="280" rx="10" fill="${fill}"/><rect x="48" y="332" width="108" height="270" rx="6" fill="${panel}"/>
    <circle cx="144" cy="470" r="6" fill="#e6c36a"/><ellipse cx="104" cy="612" rx="70" ry="10" fill="#c4555f"/><ellipse cx="104" cy="611" rx="60" ry="7" fill="#d97079"/></g>`;
  const AREAS = {
    loft: {
      wall: "wp_loft", floor: "fl_loft", skirting: "#b08660", signY: 300,
      back: () => `<path d="M0 0 L0 220 L330 0z M800 0 L800 220 L470 0z" fill="#6e4a2e"/><path d="M0 220 L330 0 M800 220 L470 0" stroke="#4e3220" stroke-width="16"/>
        <rect x="320" y="30" width="160" height="150" rx="6" fill="#4e3220"/>
        <g clip-path="url(#loft-sky)">${sky(330, 40, 140, 130)}</g><rect x="396" y="40" width="8" height="130" fill="#4e3220"/><rect x="330" y="101" width="140" height="8" fill="#4e3220"/>
        <rect y="236" width="800" height="18" fill="#7a5537"/><rect y="250" width="800" height="6" fill="#00000022"/>`,
      door: () => `<g class="door"><path d="M30 602 V330 h140 V602" fill="#5a3a24"/>${[0, 1, 2, 3, 4, 5, 6].map((i) => `<rect x="${44 + i * 4}" y="${560 - i * 36}" width="${112 - i * 8}" height="14" rx="3" fill="#a8774f"/>`).join("")}
        <line x1="40" y1="330" x2="160" y2="590" stroke="#c9a07a" stroke-width="6"/><text x="100" y="320" text-anchor="middle" font-size="15" fill="#5a3a24">⬇ café</text></g>`,
    },
    terrace: {
      wall: "wp_brick", floor: "fl_terrace", skirting: "#a85a40", signY: 120,
      back: () => `<g>${sky(0, 0, 800, 470)}<path d="M0 470 V400 h60 v-30 h40 v30 h80 v-50 h30 v50 h120 v-20 h90 v20 h140 v-40 h30 v40 h210 v70z" fill="#8a7a9a" class="hills"/>
        <circle class="sun" r="26" fill="#ffd25e" cx="250" cy="120"/>
        <g class="bird room-anim"><path d="M0 0 q6 -6 12 0 q6 -6 12 0" fill="none" stroke="#3a3f4a" stroke-width="2.2" stroke-linecap="round"/></g></g>
        <rect y="470" width="800" height="130" fill="url(#wp_brick)"/><rect y="462" width="800" height="14" rx="4" fill="#9a4c38"/>
        <rect x="600" y="110" width="190" height="490" fill="url(#wp_brick)"/><rect x="590" y="96" width="210" height="20" rx="4" fill="#8a4430"/>
        <rect x="625" y="60" width="44" height="40" fill="#c46f4b"/><rect x="720" y="66" width="44" height="34" fill="#c46f4b"/>`,
      door: () => `<g class="door"><rect x="22" y="300" width="160" height="302" fill="#e9dcc8"/><path d="M14 306 l88 -50 l88 50z" fill="#7a5537"/>
        <rect x="46" y="330" width="112" height="272" rx="6" fill="#5e8fa8"/><circle cx="144" cy="470" r="6" fill="#e6c36a"/>
        <ellipse cx="104" cy="612" rx="70" ry="10" fill="#6aa35c"/></g>`,
    },
    spa: {
      wall: "wp_spa", floor: "fl_spa", skirting: "#a9d2d6", signY: 70,
      back: () => `<circle cx="470" cy="270" r="100" fill="#f7efe4"/><circle cx="470" cy="270" r="88" fill="#a9d2d6"/>
        <g clip-path="url(#spa-sky)">${sky(382, 182, 176, 176)}</g><circle cx="470" cy="270" r="88" fill="none" stroke="#e8f6f6" stroke-width="6"/>
        <g class="steam room-anim">${[[300, 540], [520, 520], [700, 560]].map(([x, y], i) => `<ellipse cx="${x}" cy="${y}" rx="60" ry="40" fill="url(#steam)" style="animation-delay:-${i * 2}s"/>`).join("")}</g>
        <rect y="420" width="800" height="10" fill="#a9d2d6"/>`,
      door: () => `<g class="door"><rect x="38" y="322" width="128" height="280" rx="10" fill="#8fb8c4"/><rect x="50" y="334" width="104" height="250" rx="8" fill="#e6f6f5" opacity=".85"/>
        <text x="102" y="420" text-anchor="middle" font-size="30">🛁</text><circle cx="144" cy="470" r="6" fill="#e6c36a"/><ellipse cx="104" cy="612" rx="70" ry="10" fill="#f6bccb"/></g>`,
    },
    attic: {
      wall: "wp_dome", floor: "fl_loft", skirting: "#4e3220", signY: 60, signX: 110,
      back: () => `<g class="twinkle-dome">${[[120, 80], [300, 40], [600, 90], [700, 200], [250, 300], [560, 380], [380, 120]].map(([x, y], i) =>
          `<circle class="twinkle room-anim" cx="${x}" cy="${y}" r="${i % 2 ? 2 : 3}" fill="#fff6c8" style="animation-delay:-${i * 0.5}s"/>`).join("")}</g>
        ${[200, 400, 600].map((x) => `<path d="M${x} 600 Q${x} 0 400 -100" stroke="#2c3a6e" stroke-width="6" fill="none"/>`).join("")}
        <circle cx="400" cy="300" r="130" fill="#d8c6ab"/><circle cx="400" cy="300" r="118" fill="#1f2a55"/>
        <g clip-path="url(#attic-sky)">${sky(282, 182, 236, 236)}</g>
        <path d="M282 300 h236 M400 182 v236" stroke="#d8c6ab" stroke-width="8"/>`,
      door: () => plainDoor("#2c3a6e", "#3e4f8a"),
    },
  };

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

  // ---------------------------------------------------------------- wings she builds in the shop, 400 wide
  // A left wing runs from x -400 to 0, a right one from 800 to 1200 (the café's own right wings are the nook and garden).
  const post = (x, fill, trim) => `<rect x="${x - 16}" y="0" width="32" height="604" fill="${fill}"/><rect x="${x - 16}" y="0" width="6" height="604" fill="#00000014"/>
    <rect x="${x - 22}" y="578" width="44" height="26" rx="4" fill="${trim}"/>`;
  const plaque = (cx, y, text, bg = "#6e4a2e", fg = "#f6e7cf") => `<line x1="${cx - 44}" y1="${y - 28}" x2="${cx - 44}" y2="${y}" stroke="#8a6a4a" stroke-width="2.5"/>
    <line x1="${cx + 44}" y1="${y - 28}" x2="${cx + 44}" y2="${y}" stroke="#8a6a4a" stroke-width="2.5"/>
    <rect x="${cx - 82}" y="${y - 4}" width="164" height="34" rx="10" fill="${bg}"/><text x="${cx}" y="${y + 19}" text-anchor="middle" font-size="16" fill="${fg}" font-family="Georgia, serif">${text}</text>`;
  const box = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="#c9965a"/><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="none" stroke="#a8773f" stroke-width="2"/>
    <rect x="${x + w / 2 - 7}" y="${y}" width="14" height="${h}" fill="#e2bd80" opacity=".8"/><path d="M${x + 8} ${y + h - 14} h${w * 0.3}" stroke="#8e6342" stroke-width="2"/>`;
  const pot = (x, y, k = 1, leaf = "#5f9e5a") => `<g transform="translate(${x} ${y}) scale(${k})"><path d="M-16 0 h32 l-5 30 h-22z" fill="#c46f4b"/><rect x="-18" y="-4" width="36" height="8" rx="3" fill="#a85a40"/>
    <ellipse cx="-10" cy="-18" rx="7" ry="16" fill="${leaf}" transform="rotate(-25 -10 -18)"/><ellipse cx="10" cy="-18" rx="7" ry="16" fill="${leaf}" transform="rotate(25 10 -18)"/><ellipse cx="0" cy="-24" rx="7" ry="18" fill="${leaf}"/></g>`;
  const book = (x, y, i) => `<rect x="${x}" y="${y - (44 + (i * 7) % 18)}" width="${12 + (i * 5) % 7}" height="${44 + (i * 7) % 18}" rx="2" fill="${["#b8604a", "#4f7cae", "#d8b45a", "#6aa35c", "#8a5fa8", "#e9dcc8"][i % 6]}"/>`;
  const WING_ART = {
    // The café, left: a counter of cakes under a chalkboard menu, and two pendant lamps.
    counter: () => `<g class="wing-counter">${pillar(0)}
      <rect x="-360" y="130" width="200" height="150" rx="8" fill="#7a5537"/><rect x="-350" y="140" width="180" height="130" rx="5" fill="#33383a"/>
      <text x="-260" y="180" text-anchor="middle" font-size="22" fill="#f6efe4" font-family="Georgia, serif">Cake counter</text>
      <text x="-260" y="222" text-anchor="middle" font-size="24">🍰 🧁 🍪</text><text x="-260" y="254" text-anchor="middle" font-size="15" fill="#f6efe4" font-family="Georgia, serif">milk for cats ♡</text>
      ${[-320, -200].map((x) => `<line x1="${x}" y1="0" x2="${x}" y2="330" stroke="#4e3a2a" stroke-width="2"/><path d="M${x - 26} 356 q26 -36 52 0z" fill="#d8b45a"/>
        <ellipse cx="${x}" cy="358" rx="12" ry="5" fill="#fff4c8" class="lamp-glow"/>`).join("")}
      <rect x="-380" y="378" width="224" height="62" rx="6" fill="#dff1f5" opacity=".75"/><rect x="-380" y="378" width="224" height="62" rx="6" fill="none" stroke="#c9a07a" stroke-width="3"/>
      <text x="-268" y="424" text-anchor="middle" font-size="30">🍰 🧁 🍩</text>
      <rect x="-392" y="440" width="248" height="16" rx="4" fill="#c9a07a"/><rect x="-386" y="456" width="236" height="140" fill="#8e6342"/>
      ${[-350, -268, -186].map((x) => `<rect x="${x - 32}" y="472" width="64" height="108" rx="5" fill="#9f6f49"/>`).join("")}</g>`,
    // The loft, left: under the slope of the roof, stacks of boxes and a round window.
    boxes: () => `<g class="wing-boxes"><path d="M-400 0 H0 V220 L-400 300z" fill="#6e4a2e"/><path d="M0 220 L-400 300" stroke="#4e3220" stroke-width="16"/>
      ${post(0, "#7a5537", "#5a3a24")}
      <circle cx="-210" cy="390" r="46" fill="#4e3220"/><clipPath id="boxes-win"><circle cx="-210" cy="390" r="38"/></clipPath>
      <g clip-path="url(#boxes-win)">${sky(-250, 350, 80, 80)}</g><path d="M-210 352 v76 M-248 390 h76" stroke="#4e3220" stroke-width="6"/>
      ${box(-392, 500, 120, 100)}${box(-268, 528, 96, 72)}${box(-376, 410, 92, 90)}${box(-262, 470, 72, 58)}${box(-356, 350, 60, 60)}
      ${plaque(-110, 330, "📦 Box corner", "#5a3a24")}</g>`,
    // The loft, right: glass doors onto a little balcony over the rooftops.
    balcony: () => `<g class="wing-balcony"><path d="M800 0 H1200 V300 L800 220z" fill="#6e4a2e"/><path d="M800 220 L1200 300" stroke="#4e3220" stroke-width="16"/>
      ${post(800, "#7a5537", "#5a3a24")}
      <rect x="950" y="318" width="210" height="284" rx="6" fill="#4e3220"/>
      ${sky(962, 330, 186, 140)}<path d="M962 470 v-24 h30 v-30 h26 v30 h40 v-46 h22 v46 h68 v24z" fill="#7a6a8a" class="hills"/>
      <rect x="962" y="470" width="186" height="126" fill="#9fc6dd" opacity=".55"/>
      <rect x="962" y="488" width="186" height="6" fill="#2e2a2a"/>${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => `<rect x="${968 + i * 17}" y="494" width="4" height="100" fill="#2e2a2a"/>`).join("")}
      <rect x="1051" y="324" width="8" height="276" fill="#4e3220"/><circle cx="1040" cy="470" r="5" fill="#e6c36a"/><circle cx="1070" cy="470" r="5" fill="#e6c36a"/>
      ${pot(1180, 570, 0.8)}</g>`,
    // The terrace, left: a glass house full of pots and leaves.
    greenhouse: () => `<g class="wing-greenhouse">${sky(-400, 0, 400, 470)}<path d="M-400 470 V420 h70 v-26 h50 v26 h110 v-40 h40 v40 h130 v50z" fill="#8a7a9a" class="hills"/>
      <rect x="-400" y="470" width="400" height="130" fill="url(#wp_brick)"/><rect x="-400" y="462" width="400" height="14" rx="4" fill="#9a4c38"/>
      <path d="M-392 600 V300 L-270 210 L-148 300 V600z" fill="#e6f6ee" opacity=".55"/><path d="M-392 600 V300 L-270 210 L-148 300 V600" fill="none" stroke="#f7efe4" stroke-width="6"/>
      ${[-351, -310, -229, -189].map((x) => `<line x1="${x}" y1="${300 - (x < -270 ? (x + 392) : (-148 - x)) * 0.74}" x2="${x}" y2="600" stroke="#f7efe4" stroke-width="3"/>`).join("")}
      <line x1="-270" y1="210" x2="-270" y2="600" stroke="#f7efe4" stroke-width="4"/><line x1="-392" y1="420" x2="-148" y2="420" stroke="#f7efe4" stroke-width="3"/>
      <rect x="-386" y="508" width="232" height="10" fill="#a8774f"/>${pot(-350, 478)}${pot(-300, 478, 0.8, "#4e8f59")}${pot(-240, 478, 1.1)}${pot(-186, 478, 0.8, "#7fb36e")}
      ${pot(-330, 570, 1.2, "#4e8f59")}${pot(-210, 570, 1.3)}
      ${plaque(-80, 340, "🪴 Greenhouse", "#9a4c38")}</g>`,
    // The terrace, right: a wooden pigeon loft on the wall, with pigeons on the roof.
    pigeons: () => `<g class="wing-pigeons">${sky(800, 0, 400, 470)}<path d="M800 470 V410 h90 v-34 h30 v34 h120 v-22 h60 v22 h100 v60z" fill="#8a7a9a" class="hills"/>
      <g class="bird room-anim" style="animation-delay:-4s"><path d="M0 0 q6 -6 12 0 q6 -6 12 0" fill="none" stroke="#3a3f4a" stroke-width="2.2" stroke-linecap="round"/></g>
      <rect x="800" y="470" width="400" height="130" fill="url(#wp_brick)"/><rect x="800" y="462" width="400" height="14" rx="4" fill="#9a4c38"/>
      <rect x="1000" y="318" width="22" height="146" fill="#7a5537"/>
      <path d="M940 250 L1070 180 L1200 250z" fill="#7a5537"/><rect x="954" y="248" width="232" height="96" fill="#c9a07a"/>
      ${[1000, 1070, 1140].map((x) => `<path d="M${x - 18} 312 v-22 a18 18 0 0 1 36 0 v22z" fill="#4e3220"/>`).join("")}
      <rect x="946" y="340" width="248" height="10" rx="3" fill="#8e6342"/>
      ${[[990, 176], [1110, 196], [1150, 334], [1040, 334]].map(([x, y]) => `<g transform="translate(${x} ${y})"><ellipse cx="0" cy="0" rx="16" ry="11" fill="#9aa3b0"/>
        <circle cx="13" cy="-9" r="7" fill="#8b94a3"/><circle cx="15" cy="-10" r="1.6" fill="#222"/><path d="M19 -9 l5 2 l-5 1z" fill="#e0a85a"/><path d="M-14 0 l-8 -4 l2 8z" fill="#7d8695"/></g>`).join("")}</g>`,
    // The spa, left: a little wooden sauna with hot stones and steam.
    sauna: () => `<g class="wing-sauna">${post(0, "#a9d2d6", "#8fc0c6")}
      <rect x="-390" y="250" width="270" height="352" fill="#c8935e"/>${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map((i) => `<line x1="-390" y1="${272 + i * 22}" x2="-120" y2="${272 + i * 22}" stroke="#a8773f" stroke-width="2"/>`).join("")}
      <path d="M-400 254 L-255 200 L-110 254z" fill="#8e6342"/>
      <rect x="-330" y="380" width="100" height="222" rx="6" fill="#a8773f"/><rect x="-314" y="398" width="68" height="60" rx="5" fill="#e6c29a" opacity=".8"/><circle cx="-244" cy="500" r="5" fill="#e6c36a"/>
      <rect x="-210" y="540" width="70" height="60" rx="6" fill="#6e4a2e"/>${[[-195, 538], [-175, 532], [-157, 540]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="12" ry="9" fill="#8f8a86"/>`).join("")}
      <g class="steam room-anim">${[[-180, 470], [-300, 330]].map(([x, y], i) => `<ellipse cx="${x}" cy="${y}" rx="50" ry="34" fill="url(#steam)" style="animation-delay:-${i * 2.5}s"/>`).join("")}</g>
      <rect x="-326" y="270" width="140" height="30" rx="8" fill="#6e4a2e"/><text x="-256" y="291" text-anchor="middle" font-size="16" fill="#f6e7cf" font-family="Georgia, serif">🧖 Sauna</text></g>`,
    // The spa, right: a stone pond with koi, lily pads and a bamboo spout.
    koi: () => `<g class="wing-koi">${post(800, "#a9d2d6", "#8fc0c6")}
      ${[1150, 1172, 1190].map((x, i) => `<rect x="${x - 7}" y="${250 + i * 30}" width="14" height="${350 - i * 30}" rx="5" fill="#7fb36e"/>${[0, 1, 2, 3].map((j) => `<rect x="${x - 8}" y="${300 + i * 30 + j * 70}" width="16" height="4" fill="#5f9e5a"/>`).join("")}`).join("")}
      <path d="M1140 452 L1088 474" stroke="#7fb36e" stroke-width="10" stroke-linecap="round"/><path d="M1086 476 q-8 40 -6 128" stroke="#bfe6f2" stroke-width="5" fill="none" opacity=".8"/>
      <ellipse cx="1060" cy="616" rx="120" ry="30" fill="#9fb3b8"/><ellipse cx="1060" cy="614" rx="104" ry="21" fill="#4f9fc0"/><ellipse cx="1060" cy="610" rx="94" ry="14" fill="#6fb8d6" opacity=".6"/>
      ${[[1010, 612, "#f08a3c"], [1060, 619, "#fff4e8"], [1110, 608, "#f08a3c"]].map(([x, y, c], i) => `<g transform="translate(${x} ${y}) rotate(${i % 2 ? 160 : 10})"><ellipse rx="13" ry="5" fill="${c}"/><path d="M-12 0 l-8 -5 v10z" fill="${c}"/>
        ${c === "#fff4e8" ? `<circle cx="3" cy="-1" r="3" fill="#f08a3c"/>` : ""}</g>`).join("")}
      ${[[985, 602], [1130, 620]].map(([x, y]) => `<path d="M${x} ${y} a12 6 0 1 0 2 -6 l-2 6z" fill="#5f9e5a"/>`).join("")}<circle cx="1131" cy="616" r="4" fill="#f6bccb"/>
      ${plaque(960, 300, "🐟 Koi pond", "#5e8fa8", "#f2fbfb")}</g>`,
    // The attic, left: tall shelves of books and star maps, and a ladder.
    library: () => `<g class="wing-library">${post(0, "#2c3a6e", "#1f2a55")}
      ${[-390, -270].map((x, k) => `<rect x="${x}" y="140" width="112" height="462" rx="4" fill="#4e3220"/>${[0, 1, 2, 3, 4].map((j) => `<rect x="${x + 6}" y="${230 + j * 88}" width="100" height="8" fill="#6e4a2e"/>
        ${[0, 1, 2, 3, 4, 5].map((i) => book(x + 10 + i * 15, 230 + j * 88, i + j + k * 3)).join("")}`).join("")}`).join("")}
      <path d="M-160 600 L-118 150 M-128 600 L-86 150" stroke="#a8774f" stroke-width="6"/>${[0, 1, 2, 3, 4, 5, 6].map((i) => `<line x1="${-155 + i * 6}" y1="${560 - i * 62}" x2="${-123 + i * 6}" y2="${560 - i * 62}" stroke="#a8774f" stroke-width="5"/>`).join("")}
      <rect x="-380" y="60" width="220" height="64" rx="6" fill="#e9dcc8"/><path d="M-372 70 l40 30 l36 -14 l44 26 l40 -20 l34 12" stroke="#2c3a6e" stroke-width="2" fill="none"/>
      ${[[-372, 70], [-332, 100], [-296, 86], [-252, 112], [-212, 92], [-178, 104]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.5" fill="#d8a42a"/>`).join("")}</g>`,
    // The attic, right: a tall arched window with the moon close up.
    moon: () => `<g class="wing-moon">${post(800, "#2c3a6e", "#1f2a55")}
      <path d="M950 590 V300 A110 110 0 0 1 1170 300 V590z" fill="#d8c6ab"/>
      <clipPath id="moon-arch"><path d="M964 580 V300 A96 96 0 0 1 1156 300 V580z"/></clipPath>
      <g clip-path="url(#moon-arch)">${sky(964, 194, 192, 386)}<circle cx="1070" cy="330" r="58" fill="#f6f0d8"/>
        ${[[1045, 310, 10], [1092, 350, 7], [1060, 362, 5]].map(([x, y, rr]) => `<circle cx="${x}" cy="${y}" r="${rr}" fill="#e6dcc0"/>`).join("")}</g>
      <path d="M1060 194 V580 M964 420 H1156" stroke="#d8c6ab" stroke-width="7"/>
      <rect x="940" y="580" width="240" height="20" rx="5" fill="#b9a585"/>
      ${plaque(1070, 100, "🌙 Moon balcony", "#d8c6ab", "#1f2a55")}</g>`,
  };

  // ---------------------------------------------------------------- room looks bought with 🌟: decorations over the room
  // A string sagging between posts every 200 across the room, with something hung along it.
  const sag = (x0, x1, y, dip, hang, every = 50, wire = "#4e3a2a") => {
    let d = `M${x0} ${y}`, out = "";
    for (let x = x0; x < x1; x += 200) d += ` Q${x + 100} ${y + dip} ${Math.min(x + 200, x1)} ${y}`;
    for (let x = x0 + every / 2, i = 0; x < x1; x += every, i++) {
      const t = ((x - x0) % 200) / 200, yy = y + 4 * dip * t * (1 - t) * 0.5;
      out += hang(x, yy, i);
    }
    return `<path d="${d}" stroke="${wire}" stroke-width="2.5" fill="none"/>${out}`;
  };
  const petals = (x0, x1, c, n = 26) => Array.from({ length: n }, (_, i) => {
    const x = x0 + ((i * 137) % (x1 - x0)), y = 640 + ((i * 89) % 340);
    return `<ellipse cx="${x}" cy="${y}" rx="6" ry="3.5" fill="${c}" opacity=".85" transform="rotate(${(i * 47) % 180} ${x} ${y})"/>`;
  }).join("");
  // Small things for the makeovers: the panes of the big window again (over a new view), things falling or floating
  // (cls: the way they move) at places spread over a box, a rose and a cherry blossom.
  const panes = `<rect x="396" y="150" width="8" height="268" fill="#f7efe4"/><rect x="270" y="282" width="260" height="8" fill="#f7efe4"/>`;
  const roundPanes = `<rect x="996" y="152" width="8" height="196" fill="#f7efe4"/><rect x="902" y="246" width="196" height="8" fill="#f7efe4"/>`;
  const drift = (cls, x, y, w, h, n, secs, draw) => Array.from({ length: n }, (_, i) =>
    `<g transform="translate(${r(x + ((i * 0.618) % 1) * w)} ${r(y + ((i * 0.755) % 1) * h)})"><g class="${cls} room-anim" style="animation-delay:-${r((i * secs * 0.283) % secs)}s">${draw(i)}</g></g>`).join("");
  const rose = (x, y, s, c) => `<g transform="translate(${r(x)} ${r(y)}) scale(${s})"><circle r="11" fill="${c}"/><path d="M-6 -2 q6 -9 12 0 q-2 8 -8 6 q-5 -2 -1 -6" stroke="#00000038" stroke-width="2" fill="none"/></g>`;
  const bloom = (x, y, s) => `<g transform="translate(${r(x)} ${r(y)}) scale(${s})">${[0, 72, 144, 216, 288].map((a) => `<circle cy="-7" r="6" fill="#f9c9d8" transform="rotate(${a})"/>`).join("")}<circle r="3.5" fill="#f2c94c"/></g>`;
  const DECO = {
    // Snow falling on pines outside, a lit garland, a wreath and boots at the door, firewood and a lantern.
    winter: ({ x0, x1, wings }) => {
      const pine = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><rect x="-4" y="-10" width="8" height="12" fill="#6e4a2e"/>${[[0, 30], [-22, 25], [-42, 18]].map(([dy, w]) => `<path d="M${-w} ${dy - 8} L0 ${dy - 46} L${w} ${dy - 8}z" fill="#3f7a5a"/><path d="M${-w * 0.45} ${dy - 29} L0 ${dy - 46} L${w * 0.45} ${dy - 29} q${-w * 0.2} 8 ${-w * 0.45} 1 q${-w * 0.2} 8 ${-w * 0.45} -1z" fill="#fff"/>`).join("")}</g>`;
      const flakes = (x, y, w, n) => drift("snow", x, y, w, 30, n, 8, (i) => `<circle r="${2 + (i % 3)}" fill="#fff"/>`);
      return `<g class="deco"><g clip-path="url(#window-clip)"><g class="hills"><path d="M272 322 q70 -30 140 0 q60 -26 116 0 v110 h-256z" fill="#cfe0ef"/>${pine(300, 372, 0.95)}${pine(345, 362, 0.7)}${pine(500, 374, 1.05)}
          <path d="M272 384 q90 -34 150 -6 q60 -16 106 2 v40 h-256z" fill="#fff"/><circle cx="440" cy="384" r="17" fill="#fff" stroke="#c4d6e6" stroke-width="2"/><circle cx="440" cy="360" r="11" fill="#fff" stroke="#c4d6e6" stroke-width="2"/>
          <path d="M441 361 l12 3 l-12 2z" fill="#f08a3c"/><circle cx="437" cy="357" r="1.6" fill="#333"/><circle cx="444" cy="357" r="1.6" fill="#333"/><path d="M430 369 h20 v5 h-20z" fill="#d0393f"/><rect x="431" y="343" width="18" height="8" fill="#333"/></g>
          ${flakes(262, 125, 250, 20)}<path d="M272 152 h60 q-46 8 -60 58z M528 152 h-60 q46 8 60 58z M272 418 v-46 q12 38 52 46z M528 418 v-46 q-12 38 -52 46z" fill="#fff" opacity=".75"/></g>${panes}
        <path d="M250 420 q14 -14 34 -8 q30 -10 60 0 q30 -8 60 0 q34 -10 60 0 q30 -8 52 -1 q22 -5 34 9z" fill="#fff"/>
        ${wings.includes("nook") ? `<g clip-path="url(#round-clip)"><g class="hills"><path d="M900 300 q50 -30 100 -6 q60 -28 100 4 v60 h-200z" fill="#fff"/>${pine(955, 318, 0.75)}${pine(1050, 322, 0.9)}</g>${flakes(905, 120, 180, 12)}</g>${roundPanes}` : ""}
        ${sag(x0, x1, 24, 36, (x, y, i) => `<circle cx="${x}" cy="${y + 4}" r="12" fill="#3f7a4a"/><circle cx="${x + 9}" cy="${y + 2}" r="10" fill="#4e8f59"/>`
          + (i % 2 ? `<circle cx="${x + 3}" cy="${y + 10}" r="4.5" fill="#d0393f"/><circle cx="${x - 4}" cy="${y + 12}" r="4" fill="#d0393f"/>`
            : `<circle cx="${x + 4}" cy="${y + 16}" r="16" fill="url(#lamp-glow)"/><circle class="twinkle room-anim" cx="${x + 4}" cy="${y + 16}" r="5" fill="${["#ffe08a", "#ff9a8a", "#9fe0ff"][(i / 2) % 3]}" style="animation-delay:-${r(i * 0.4)}s"/>`), 26, "#3f7a4a")}
        <g transform="translate(102 396)">${Array.from({ length: 14 }, (_, i) => { const a = i * Math.PI / 7; return `<circle cx="${r(30 * Math.cos(a))}" cy="${r(30 * Math.sin(a))}" r="11" fill="${i % 2 ? "#4e8f59" : "#3f7a4a"}"/>${i % 3 ? "" : `<circle cx="${r(30 * Math.cos(a))}" cy="${r(30 * Math.sin(a))}" r="4" fill="#d0393f"/>`}`; }).join("")}
          <path d="M0 28 l-20 -11 v22z M0 28 l20 -11 v22z M-3 30 l-9 24 h8 l5 -20z M3 30 l9 24 h-8 l-5 -20z" fill="#d0393f"/><circle cy="28" r="6" fill="#a82a30"/></g>
        ${[[338, 590], [366, 590], [394, 590], [422, 590], [352, 566], [380, 566], [408, 566], [366, 542], [394, 542]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="14" fill="#6e4a2e"/><circle cx="${x}" cy="${y}" r="10.5" fill="#d9ae7c"/><circle cx="${x}" cy="${y}" r="5" fill="none" stroke="#b5835a" stroke-width="1.5"/>`).join("")}
        <g transform="translate(462 604)"><circle cy="-28" r="62" fill="url(#lamp-glow)"/><path d="M-10 -52 q10 -18 20 0" stroke="#3a2a20" stroke-width="3" fill="none"/><path d="M-15 -44 l5 -9 h20 l5 9z M-16 -4 h32 v4 h-32z" fill="#3a2a20"/><rect x="-13" y="-44" width="26" height="40" fill="#ffe6a8" stroke="#3a2a20" stroke-width="3"/><path class="twinkle room-anim" d="M0 -30 q9 12 0 20 q-9 -8 0 -20z" fill="#f29a3a"/></g>
        ${[188, 208].map((x) => `<path d="M${x - 7} 574 h13 v22 h9 q5 8 1 12 h-23z" fill="#c4454f"/><rect x="${x - 9}" y="569" width="17" height="8" rx="4" fill="#fff"/>`).join("")}</g>`;
    },
    // The sea outside the windows, shutters, a net with floats, a lifebuoy and a gull at the door, shells in the sand.
    seaside: ({ x0, x1, wings }) => {
      const star = (x, y, s, c) => `<path d="M0 -16 l5 10 l11 1 l-8 8 l3 11 l-11 -6 l-11 6 l3 -11 l-8 -8 l11 -1z" fill="${c}" stroke="${c}" stroke-width="4" stroke-linejoin="round" transform="translate(${x} ${y}) scale(${s}) rotate(${(x * 7) % 40})"/>`;
      const shell = (x, y, s, c) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-5 4 L-17 -8 Q-15 -23 0 -24 Q15 -23 17 -8 L5 4z" fill="${c}"/><path d="M0 2 V-22 M-3 2 L-10 -18 M3 2 L10 -18" stroke="#00000028" stroke-width="2"/></g>`;
      const sea = (x, y, w, h) => `<g class="hills"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#3f9cc4"/><rect x="${x}" y="${y}" width="${w}" height="${h * 0.3}" fill="#6bbbd8"/>
        ${[0.3, 0.55, 0.8].map((k, i) => `<path d="M${x - i * 12} ${y + h * k} q12 -7 24 0${" t24 0".repeat(Math.ceil(w / 24) + 1)}" stroke="#e9f8fc" stroke-width="2.5" fill="none" opacity=".75"/>`).join("")}</g>`;
      const shutter = (x) => `<rect x="${x}" y="146" width="40" height="270" rx="5" fill="#2f7fae"/>${Array.from({ length: 15 }, (_, i) => `<rect x="${x + 7}" y="${157 + i * 17}" width="26" height="9" rx="2" fill="#5ba6cc"/>`).join("")}`;
      return `<g class="deco"><g clip-path="url(#window-clip)">${sea(272, 316, 256, 104)}
          <g class="hills"><path d="M470 332 q34 -26 70 -10 v14 h-70z" fill="#7a8a6a"/><path d="M494 318 l4 -62 h16 l4 62z" fill="#fff"/><path d="M496 300 l1 -16 h18 l1 16z M498 272 l1 -14 h14 l1 14z" fill="#d9483f"/><rect x="497" y="242" width="18" height="14" fill="#ffe08a"/><path d="M494 243 l12 -13 l12 13z" fill="#d9483f"/>
          <path d="M318 352 h54 l-10 14 h-34z" fill="#b8573f"/><path d="M344 348 v-58 l-24 52z" fill="#fff"/><path d="M349 348 v-50 l20 46z" fill="#f2c94c"/></g></g>
        <rect x="396" y="150" width="8" height="268" fill="#f7efe4"/><rect x="270" y="282" width="260" height="8" fill="#f7efe4"/>${shutter(220)}${shutter(540)}
        ${wings.includes("nook") ? `<g clip-path="url(#round-clip)">${sea(900, 278, 200, 70)}</g><rect x="996" y="152" width="8" height="196" fill="#f7efe4"/>` : ""}
        ${sag(x0, x1, 14, 70, (x, y, i) => (i % 4 === 0 ? star(x, y + 14, 0.9, "#f28a5c") : i % 4 === 2 ? shell(x, y + 24, 0.9, "#f9c6b8")
          : `<circle cx="${x}" cy="${y + 15}" r="13" fill="${i % 4 === 1 ? "#4fb3a5" : "#4f9fd0"}"/><circle cx="${x - 4}" cy="${y + 10}" r="4" fill="#fff" opacity=".7"/><path d="M${x - 13} ${y + 15} h26 M${x} ${y + 2} v26" stroke="#c9a873" stroke-width="2"/>`), 50, "#c9a873")}
        <g transform="translate(102 396)"><circle r="30" fill="none" stroke="#fff" stroke-width="17"/><circle r="30" fill="none" stroke="#d9483f" stroke-width="17" stroke-dasharray="23.56 23.56" stroke-dashoffset="11.8"/><circle r="39" fill="none" stroke="#c9a873" stroke-width="2"/></g>
        <g transform="translate(118 322)"><path d="M-6 0 v-10 M4 0 v-10" stroke="#e8963a" stroke-width="3"/><path d="M-34 -20 Q-14 -40 8 -30 Q20 -16 2 -8 Q-16 -6 -34 -20z" fill="#fff"/><path d="M-38 -21 Q-18 -34 0 -24 Q-14 -11 -38 -21z" fill="#9fb0bd"/><circle cx="10" cy="-36" r="10" fill="#fff"/><circle cx="13" cy="-38" r="1.8" fill="#222"/><path d="M19 -38 l13 4 l-13 3z" fill="#f2a63a"/></g>
        ${Array.from({ length: Math.round((x1 - x0) / 95) }, (_, i) => { const x = x0 + 40 + i * 95, y = 640 + ((i * 131) % 330), c = ["#f9c6b8", "#fff4ea", "#e9b7d0"][i % 3];
          return i % 3 === 1 ? star(x, y, 0.85, "#f28a5c") : shell(x, y, 0.8, c); }).join("")}</g>`;
    },
    // A mountain and cherry trees outside, branches and paper lanterns, a curtain at the door, a bonsai, petals falling.
    blossom: ({ x0, x1, wings }) => {
      const cherry = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 0 q-4 -24 2 -46 M0 -22 l-18 -20 M1 -28 l20 -18" stroke="#6e4a2e" stroke-width="7" fill="none" stroke-linecap="round"/>${[[-26, -52, 20], [0, -66, 26], [26, -54, 21], [-10, -44, 17], [14, -42, 16]].map(([dx, dy, q], i) => `<circle cx="${dx}" cy="${dy}" r="${q}" fill="${i % 2 ? "#f3a9c0" : "#f9c9d8"}"/>`).join("")}</g>`;
      return `<g class="deco"><g clip-path="url(#window-clip)"><g class="hills"><path d="M290 372 L388 214 q12 -8 24 0 L516 372z" fill="#8f9ecb"/><path d="M362 256 L388 214 q12 -8 24 0 L439 256 l-14 -7 l-12 11 l-13 -11 l-12 11 l-12 -10z" fill="#fff"/>
          <path d="M272 362 q80 -28 140 -6 q70 -18 116 4 v60 h-256z" fill="#a8cf96"/><ellipse cx="408" cy="396" rx="54" ry="11" fill="#9fd8ea"/>${cherry(310, 400, 0.95)}${cherry(496, 404, 1.1)}</g></g>${panes}
        ${wings.includes("nook") ? `<g clip-path="url(#round-clip)"><g class="hills"><path d="M900 306 q50 -20 100 -4 q60 -16 100 4 v50 h-200z" fill="#a8cf96"/>${cherry(960, 326, 1)}${cherry(1050, 334, 1.2)}</g></g>${roundPanes}` : ""}
        ${[[x0, 1], ...(x0 < 0 ? [[0, 1]] : []), ...(x1 > 800 ? [[800, -1]] : []), ...(x1 === 1200 ? [] : [[x1, -1]])].map(([x, s]) =>  // not over the nook's sign
          `<path d="M${x} 20 q${s * 90} 20 ${s * 170} 90 M${x + s * 70} 38 q${s * 20} 40 ${s * 60} 70" stroke="#6e4a2e" stroke-width="8" fill="none" stroke-linecap="round"/>`
          + [[30, 34, 1.4], [60, 30, 1.7], [110, 60, 1.6], [168, 108, 1.7], [130, 112, 1.5], [90, 58, 1.8], [150, 76, 1.5], [40, 52, 1.5], [125, 40, 1.4], [98, 88, 1.3], [186, 122, 1.1]].map(([dx, dy, q]) => bloom(x + s * dx, dy + 8, q)).join("")).join("")}
        ${sag(x0, x1, 6, 40, (x, y, i) => `<line x1="${x}" y1="${y}" x2="${x}" y2="${y + 10}" stroke="#8a5a6a" stroke-width="2"/><circle cx="${x}" cy="${y + 30}" r="36" fill="url(#lamp-glow)"/><ellipse cx="${x}" cy="${y + 29}" rx="21" ry="19" fill="${i % 2 ? "#fff6ee" : "#f6a5bd"}"/>
          <path d="M${x - 19} ${y + 22} h38 M${x - 21} ${y + 30} h42 M${x - 18} ${y + 38} h36" stroke="#00000018" stroke-width="2"/><path d="M${x - 8} ${y + 9} h16 v4 h-16z M${x - 8} ${y + 46} h16 v4 h-16z" fill="#8a3f55"/>`, 100, "#8a5a6a")}
        <rect x="30" y="330" width="144" height="7" rx="3" fill="#6e4a2e"/>${[36, 82, 128].map((x) => `<path d="M${x} 336 h42 v72 q-21 7 -42 0z" fill="#d9698a"/>${bloom(x + 21, 372, 1.2)}`).join("")}
        <g transform="translate(400 604)"><path d="M-62 -34 h124 v9 h-124z M-52 -25 h9 v25 h-9z M43 -25 h9 v25 h-9z" fill="#7a4a34"/><path d="M-28 -52 h56 l-7 18 h-42z" fill="#5e8fa8"/><path d="M0 -52 q-14 -20 4 -34 q12 -12 -6 -26 M4 -84 l24 -10" stroke="#6e4a2e" stroke-width="7" fill="none" stroke-linecap="round"/>
          ${[[-18, -116, 1.7], [2, -124, 1.8], [18, -110, 1.6], [-4, -104, 1.6], [34, -98, 1.6], [46, -90, 1.2]].map(([x, y, q]) => bloom(x, y, q)).join("")}</g>
        ${petals(x0, x1, "#f3a9c0", Math.round((x1 - x0) / 26))}${drift("fall", x0, 20, x1 - x0, 60, Math.round((x1 - x0) / 65), 11, (i) => `<ellipse rx="7" ry="4" fill="${i % 2 ? "#f3a9c0" : "#fbd9e4"}"/>`)}</g>`;
    },
    // A fairy wood: vines and lights along the beam, a big moon in the skylight, glowing mushrooms, a tiny door, fireflies.
    fairy: ({ x0, x1 }) => {
      const cap = (x, s, c, glow) => `<g transform="translate(${x} 606) scale(${s})">${glow ? `<circle cy="-44" r="58" fill="url(#lamp-glow)"/>` : ""}<path d="M-9 0 q4 -22 -3 -40 h24 q-7 18 -3 40z" fill="#fbeedd"/><path d="M-36 -36 q2 -36 36 -38 q34 2 36 38 q-36 10 -72 0z" fill="${c}"/>${[[-18, -48, 5], [2, -60, 6], [19, -46, 5], [0, -41, 3.5]].map(([a, b, q]) => `<circle cx="${a}" cy="${b}" r="${q}" fill="#fff" opacity=".9"/>`).join("")}</g>`;
      return `<g class="deco"><g clip-path="url(#loft-sky)"><circle cx="436" cy="82" r="56" fill="url(#moon-glow)"/><circle cx="436" cy="82" r="27" fill="#fbf3d0"/><circle cx="428" cy="76" r="5" fill="#eadfb0"/><circle cx="444" cy="90" r="4" fill="#eadfb0"/></g><rect x="396" y="40" width="8" height="130" fill="#4e3220"/><rect x="330" y="101" width="140" height="8" fill="#4e3220"/>
        ${Array.from({ length: Math.round((x1 - x0) / 46) }, (_, i) => { const x = x0 + 20 + i * 46, n = 2 + ((i * 7) % 5); return `<path d="M${x} 250 q8 ${n * 9} 0 ${n * 18}" stroke="#4e8f59" stroke-width="3" fill="none"/>${Array.from({ length: n }, (_, j) => `<ellipse cx="${x + (j % 2 ? 9 : -5)}" cy="${262 + j * 18}" rx="8" ry="4.5" fill="${(i + j) % 2 ? "#6fb36e" : "#4e8f59"}" transform="rotate(${j % 2 ? 30 : -30} ${x + (j % 2 ? 9 : -5)} ${262 + j * 18})"/>`).join("")}${i % 3 ? "" : bloom(x, 256 + n * 18, 1)}`; }).join("")}
        ${sag(x0, x1, 238, 60, (x, y, i) => `<circle cx="${x}" cy="${y + 7}" r="18" fill="url(#lamp-glow)"/><circle cx="${x}" cy="${y + 7}" r="6" fill="${["#ffe08a", "#ffb3c6", "#b8e4ff"][i % 3]}" class="twinkle room-anim" style="animation-delay:-${r((i * 0.37) % 2)}s"/>`, 34, "#3a2430")}
        <g transform="translate(400 604)"><circle cy="-40" r="80" fill="url(#lamp-glow)"/><path d="M-34 0 v-48 a34 34 0 0 1 68 0 v48z" fill="#8e6342"/><path d="M-26 0 v-46 a26 26 0 0 1 52 0 v46z" fill="#3f8a7a"/><circle cy="-48" r="11" fill="#ffe6a8"/><path d="M0 -59 v22 M-11 -48 h22" stroke="#8e6342" stroke-width="2.5"/><circle cx="15" cy="-24" r="3" fill="#f2c94c"/><path d="M-30 4 h60 l6 8 h-72z" fill="#b9a58a"/></g>
        ${cap(262, 1.15, "#d9483f", 1)}${cap(304, 0.7, "#e58ab0", 0)}${cap(500, 0.75, "#8f7ae0", 0)}${cap(544, 1.25, "#5cb6d3", 1)}${cap(586, 0.65, "#d9483f", 0)}${x0 < 0 ? cap(-60, 0.9, "#8f7ae0", 1) : ""}${x1 > 800 ? cap(860, 0.9, "#e58ab0", 1) : ""}
        ${drift("firefly", x0 + 40, 330, x1 - x0 - 80, 420, Math.round((x1 - x0) / 60), 9, () => `<circle r="13" fill="url(#lamp-glow)"/><circle r="3.5" fill="#fff3a8"/>`)}</g>`;
    },
    // Sky lanterns rising over the town, a bamboo fence, a stone lantern, stepping stones and flowers in the grass.
    lanterns: ({ x0, x1 }) => {
      const cane = (x, y, h, c) => `<rect x="${x - 6}" y="${y}" width="12" height="${h}" rx="4" fill="${c}"/>${Array.from({ length: Math.floor(h / 52) }, (_, j) => `<rect x="${x - 7}" y="${y + 34 + j * 52}" width="14" height="4" rx="2" fill="#00000030"/>`).join("")}`;
      return `<g class="deco">${drift("rise", 200, 400, 370, 50, 9, 16, (i) => `<g transform="scale(${0.6 + (i % 3) * 0.2})"><circle r="44" fill="url(#lamp-glow)"/><path d="M-15 -20 q15 -9 30 0 l-4 38 h-22z" fill="#f6b04a"/><path d="M-9 8 h18 l-1 10 h-16z" fill="#fff0b0"/></g>`)}
        ${Array.from({ length: 22 }, (_, i) => cane(197 + i * 18, 470 - (i % 3) * 7, 130 + (i % 3) * 7, i % 2 ? "#a9b562" : "#bfc97a")).join("")}<rect x="190" y="500" width="402" height="8" rx="4" fill="#7a5a34"/><rect x="190" y="566" width="402" height="8" rx="4" fill="#7a5a34"/>
        ${[[566, 210, 390], [584, 270, 330]].map(([x, y, h]) => cane(x, y, h, "#6fa35a") + [40, 100, 170].map((d, j) => `<path d="M${x} ${y + d} q${j % 2 ? 30 : -30} -16 ${j % 2 ? 48 : -48} 6 q${j % 2 ? -26 : 26} 6 ${j % 2 ? -48 : 48} -6z" fill="#5f9e5a"/>`).join("")).join("")}
        ${sag(x0, x1, 150, 70, (x, y, i) => `<line x1="${x}" y1="${y}" x2="${x}" y2="${y + 14}" stroke="#4e3a2a" stroke-width="2"/>
          <circle cx="${x}" cy="${y + 36}" r="48" fill="url(#lamp-glow)"/><ellipse cx="${x}" cy="${y + 34}" rx="22" ry="22" fill="${["#e2553f", "#f29a3a", "#f2c94c"][i % 3]}"/>
          <path d="M${x - 11} ${y + 15} q-6 19 0 38 M${x + 11} ${y + 15} q6 19 0 38 M${x} ${y + 13} v42" stroke="#00000028" stroke-width="2" fill="none"/>
          <rect x="${x - 9}" y="${y + 11}" width="18" height="5" rx="2" fill="#3a2a20"/><rect x="${x - 9}" y="${y + 53}" width="18" height="5" rx="2" fill="#3a2a20"/><path d="M${x} ${y + 58} v14 M${x - 3} ${y + 64} v10 M${x + 3} ${y + 64} v10" stroke="#c4454f" stroke-width="2"/>`, 100)}
        <g transform="translate(400 612)"><circle cy="-72" r="86" fill="url(#lamp-glow)"/><path d="M-32 0 h64 l-8 -14 h-48z M-9 -14 h18 v-30 h-18z M-26 -44 h52 v-9 h-52z M-44 -90 q26 -8 44 -30 q18 22 44 30z" fill="#9aa0a6"/><rect x="-20" y="-90" width="40" height="38" fill="#868c93"/><rect class="twinkle room-anim" x="-11" y="-84" width="22" height="26" rx="3" fill="#ffe08a"/><circle cy="-122" r="6" fill="#9aa0a6"/></g>
        ${[[330, 680], [400, 742], [340, 812], [420, 884], [350, 956]].map(([x, y], i) => `<ellipse cx="${x}" cy="${y + 4}" rx="${44 + i * 4}" ry="${15 + i}" fill="#5a8a4c"/><ellipse cx="${x}" cy="${y}" rx="${44 + i * 4}" ry="${15 + i}" fill="#b9bcb4"/>`).join("")}
        ${Array.from({ length: Math.round((x1 - x0) / 45) }, (_, i) => { const x = x0 + 24 + i * 45, y = 640 + ((i * 97) % 340); return `<path d="M${x} ${y} v13" stroke="#4e8f59" stroke-width="3"/><circle cx="${x}" cy="${y}" r="6" fill="${["#fff", "#f6a5bd", "#ffd36b"][i % 3]}"/><circle cx="${x}" cy="${y}" r="2.4" fill="#e8963a"/>`; }).join("")}</g>`;
    },
    // Roses around the window and the door, candles, soap bubbles rising and petals falling.
    rose: ({ x0, x1 }) => {
      const C = ["#d94f6e", "#f28fb0", "#fbd3de", "#b8324f"];
      const leaf = (x, y, a) => `<ellipse cx="${r(x)}" cy="${r(y)}" rx="13" ry="6" fill="#5f9e5a" transform="rotate(${r(a)} ${r(x)} ${r(y)})"/>`;
      const ring = Array.from({ length: 24 }, (_, i) => { const a = i * Math.PI / 12; return [470 + 104 * Math.cos(a), 270 + 104 * Math.sin(a), i * 15]; });
      const arch = [...[590, 556, 522, 488, 454, 420, 386, 352].map((y) => [30, y, 60]), [38, 322, 0], [62, 304, 0], [90, 296, 0], [118, 296, 0], [146, 304, 0], [168, 322, 0], ...[352, 386, 420, 454, 488, 522, 556, 590].map((y) => [176, y, 120])];
      const candle = (x, h, i) => `<circle cx="${x}" cy="${594 - h}" r="42" fill="url(#lamp-glow)"/><rect x="${x - 9}" y="${606 - h}" width="18" height="${h}" rx="3" fill="${i % 2 ? "#fff4ea" : "#f9d3de"}"/><path class="twinkle room-anim" d="M${x} ${586 - h} q8 11 0 18 q-8 -7 0 -18z" fill="#f6a93a" style="animation-delay:-${i * 0.6}s"/>`;
      return `<g class="deco">${ring.map(([x, y, a]) => leaf(x, y, a + 60)).join("")}${ring.map(([x, y], i) => rose(x, y, i % 3 ? 1 : 1.35, C[i % 4])).join("")}
        ${arch.map(([x, y, a], i) => leaf(x + (i % 2 ? 8 : -8), y, a) + rose(x, y, i % 3 ? 0.9 : 1.25, C[(i * 3) % 4])).join("")}
        ${sag(x0, x1, 14, 44, (x, y, i) => leaf(x - 11, y + 8, -30) + leaf(x + 11, y + 8, 30) + rose(x, y + 5, i % 2 ? 1 : 1.25, C[i % 4]), 32, "#5f9e5a")}
        ${[[236, 46], [258, 28], [280, 60], [570, 34], [592, 56], [614, 26]].map(([x, h], i) => candle(x, h, i)).join("")}
        ${petals(x0, x1, "#d94f6e", Math.round((x1 - x0) / 24))}
        ${drift("rise", 220, 560, 380, 40, 12, 16, (i) => `<circle r="${8 + (i % 4) * 4}" fill="#ffffff40" stroke="#fff" stroke-width="2"/><circle cx="-3" cy="-4" r="${2 + (i % 3)}" fill="#fff" opacity=".9"/>`)}
        ${drift("fall", x0, 20, x1 - x0, 60, Math.round((x1 - x0) / 90), 11, (i) => `<ellipse rx="7" ry="4.5" fill="${C[i % 3]}"/>`)}</g>`;
    },
    // Curtains of light, a shooting star, a cat drawn in stars, and crystals glowing on the ice.
    aurora: ({ x0, x1 }) => {
      const crystal = (x, s, c, d) => `<g transform="translate(${x} 610) scale(${s})"><ellipse cy="-26" rx="62" ry="50" fill="url(#ice-glow)"/>${[[-20, 44, -14], [20, 50, 13], [0, 78, 0]].map(([dx, h, a]) => `<g transform="translate(${dx} 0) rotate(${a})"><path d="M-12 0 V${-h + 14} L0 ${-h} L12 ${-h + 14} V0z" fill="${c}"/><path d="M-12 0 V${-h + 14} L0 ${-h} V0z" fill="${d}"/></g>`).join("")}</g>`;
      const cat = [[0, 0], [8, -44], [32, -20], [58, -20], [82, -44], [90, 0], [74, 34], [45, 46], [16, 34]];
      const curtain = (fill, y, h, amp, len, o) => {  // a ribbon waving across the dome, with rays of light standing in it
        const wave = (x) => y + amp * Math.sin((x - x0) / len) + amp * 0.4 * Math.sin((x - x0) / (len * 0.37));
        const xs = Array.from({ length: Math.ceil((x1 - x0 + 120) / 20) + 1 }, (_, i) => x0 - 60 + i * 20);
        return `<g opacity="${o}">${xs.slice(1).map((x, i) => { const tall = h * (0.75 + 0.25 * Math.sin(i * 1.7) * Math.cos(i * 0.6));
          return `<path d="M${x - 20.5} ${r(wave(x - 20) - tall)} L${x + 0.5} ${r(wave(x) - tall)} V${r(wave(x))} L${x - 20.5} ${r(wave(x - 20))}z" fill="url(#${fill})"/>`; }).join("")}</g>`;
      };
      return `<g class="deco"><g class="aurora room-anim">${curtain("aurora-violet", 165, 190, 34, 130, 0.9)}${curtain("aurora-green", 262, 230, 46, 170, 1)}</g>
        <g transform="translate(760 40)"><g class="shooting room-anim"><path d="M0 0 l70 -35" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".7"/><circle r="5" fill="#fff"/></g></g>
        <g transform="translate(566 178)"><path d="M${cat.map((p) => p.join(" ")).join(" L")}z" stroke="#c8f7e0" stroke-width="1.5" fill="none" opacity=".7"/>${[...cat, [30, 6], [60, 6]].map(([x, y], i) => `<circle class="twinkle room-anim" cx="${x}" cy="${y}" r="${i > 8 ? 4.5 : 3.5}" fill="${i > 8 ? "#7ef0b8" : "#fff"}" style="animation-delay:-${r(i * 0.4)}s"/>`).join("")}</g>
        ${crystal(236, 0.9, "#8fd8f0", "#c8f2ff")}${crystal(560, 1.1, "#b48cf0", "#dcc8ff")}${crystal(330, 0.55, "#7ef0b8", "#cffbe4")}${x0 < 0 ? crystal(-60, 0.8, "#8fd8f0", "#c8f2ff") : ""}${x1 > 800 ? crystal(880, 0.8, "#7ef0b8", "#cffbe4") : ""}
        ${drift("firefly", x0 + 40, 420, x1 - x0 - 80, 300, Math.round((x1 - x0) / 80), 9, (i) => `<circle r="3" fill="${i % 2 ? "#c8f7e0" : "#e4d6ff"}"/>`)}</g>`;
    },
  };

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
    box: {  // wear 0–3: it gets more battered before it's shredded
      draw: (wear = 0) => `${wear < 2 ? `<path d="M-52 -58 l-10 -26 l46 8 z" fill="#c9965a"/>` : `<path d="M-52 -58 l-16 -8 l22 4 z" fill="#c9965a"/>`}
        ${wear < 3 ? `<path d="M52 -58 l12 -24 l-44 6 z" fill="#c9965a"/>` : ""}<rect x="-52" y="-62" width="104" height="10" fill="#7a5530"/>`,
      front: (wear = 0) => `<path d="M-54 -58 h108 v58 h-108z${wear >= 2 ? " M-54 -58 l10 0 l-4 16 l8 0 l-4 14 l-10 0z" : ""}" fill="#d8aa6c" fill-rule="evenodd"/><rect x="-54" y="-58" width="108" height="58" rx="3" fill="url(#cat-shade)"/>
        <rect x="-8" y="-58" width="16" height="58" fill="#e8c89a" opacity=".7"/><path d="M-30 -30 l8 6 l8 -6" stroke="#a87a47" stroke-width="2" fill="none"/>
        ${wear >= 1 ? scratches(26, -26, 0.8) : ""}${wear >= 2 ? scratches(-26, -20, 0.7) + `<path d="M-40 -2 l6 -6 l4 6 M30 -1 l5 -5 l3 5" stroke="#c9965a" stroke-width="3" fill="none"/>` : ""}
        ${wear >= 3 ? `<path d="M10 -58 l6 14 l-10 8 l8 10" stroke="#a87a47" stroke-width="2" fill="none"/>${shreds(70, 0, 0.5)}` : ""}`,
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
    wheel: {  // the exercise wheel: the spokes turn while a cat runs (class "spinning" on the thing)
      draw: () => `<path d="M-50 0 L-12 -72 M50 0 L12 -72" stroke="#8a6a4a" stroke-width="9" stroke-linecap="round"/>
        <rect x="-62" y="-8" width="124" height="10" rx="5" fill="#8a6a4a"/>
        <g class="wheel-spin room-anim"><circle cx="0" cy="-72" r="66" fill="none" stroke="#e8a5b8" stroke-width="12"/>
        <circle cx="0" cy="-72" r="66" fill="none" stroke="#fff4f7" stroke-width="3" stroke-dasharray="6 14"/>
        ${[0, 45, 90, 135].map((d) => `<line x1="0" y1="-138" x2="0" y2="-6" stroke="#d98aa0" stroke-width="4" transform="rotate(${d} 0 -72)"/>`).join("")}</g>
        <circle cx="0" cy="-72" r="9" fill="#b85f7a"/>`,
      spots: [{ x: 0, y: -10, pose: ["walk"], kind: "wheel" }],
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
    mirror: {  // a round mirror in a scalloped frame, with a shine
      draw: () => `${Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return `<circle cx="${(Math.cos(a) * 44).toFixed(1)}" cy="${(Math.sin(a) * 44).toFixed(1)}" r="10" fill="#e8b4c4"/>`; }).join("")}
        <circle r="44" fill="#e8b4c4"/><circle r="36" fill="#cfe6f0"/><circle r="36" fill="url(#mirror-shine)"/>
        <path d="M-20 -18 L-6 -30 M-24 -6 L-2 -26" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".75"/>`,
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
      draw: () => [[-40, 100, 56], [22, 48, 56], [-30, -4, 56]].map(([x, y, w]) => shelf(x, y, w)).join("") + shelf(12, -64, 124, "#f4c6d2"),
      climb: true,
      spots: [{ x: -40, y: 100, pose: ["sit", "loaf"], kind: "perch" }, { x: 22, y: 48, pose: ["sit", "loaf"], kind: "perch" },
        { x: -30, y: -4, pose: ["loaf", "sit"], kind: "perch" }, { x: -16, y: -64, pose: ["sleep", "loaf"], kind: "sleep" },
        { x: 44, y: -64, pose: ["sit", "loaf"], kind: "perch" }],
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
      draw: () => [[-40, 110], [20, 62], [-34, 14], [20, -34]].map(([x, y]) => shelf(x, y, 52, "#d3b8e6")).join("")
        + `<rect x="-62" y="-96" width="124" height="14" rx="6" fill="#a8774f"/><ellipse cx="-14" cy="-98" rx="40" ry="8" fill="#d3b8e6"/>
        <path d="M-50 -82 l0 14 l12 -14 M50 -82 l0 14 l-12 -14" fill="#8e6342"/>`,
      climb: true,
      spots: [{ x: -40, y: 110, pose: ["sit", "loaf"], kind: "perch" }, { x: 20, y: 62, pose: ["sit", "loaf"], kind: "perch" },
        { x: -34, y: 14, pose: ["loaf", "sit"], kind: "perch" }, { x: 20, y: -34, pose: ["sit", "loaf"], kind: "perch" },
        { x: -14, y: -98, pose: ["sleep", "loaf"], kind: "sleep" }, { x: 38, y: -96, pose: ["sit", "loaf"], kind: "perch" }],
    },
    wallhammock: {
      draw: () => shelf(-40, 100, 56) + shelf(20, 44, 56) + `<path d="M-60 -60 l0 20 M60 -60 l0 20" stroke="#8e6342" stroke-width="6"/>
        <rect x="-70" y="-66" width="20" height="10" rx="3" fill="#a8774f"/><rect x="50" y="-66" width="20" height="10" rx="3" fill="#a8774f"/>`,
      front: () => `<g class="swing2 room-anim"><path d="M-58 -42 q58 46 116 0 q-58 26 -116 0z" fill="#9fc6e8" stroke="#6f9fd1" stroke-width="2"/></g>`,
      climb: true,
      spots: [{ x: -40, y: 100, pose: ["sit", "loaf"], kind: "perch" }, { x: 20, y: 44, pose: ["sit", "loaf"], kind: "perch" },
        { x: 0, y: -26, pose: ["sleep", "loaf"], kind: "sleep" }],
    },
    ropebridge: {
      draw: () => `<g transform="translate(-36 0)">` + shelf(-64, 100, 60) + shelf(-64, 30, 60) + `<path d="M-64 30 Q4 74 66 -40" stroke="#8a6a4a" stroke-width="3" fill="none"/>
        ${[0, 1, 2, 3, 4, 5, 6].map((i) => { const t = (i + 0.5) / 7, x = -64 + 130 * t, y = (1 - t) * (1 - t) * 30 + 2 * (1 - t) * t * 74 + t * t * -40;
          return `<rect x="${r(x - 7)}" y="${r(y - 3)}" width="14" height="7" rx="2" fill="#c9a07a" transform="rotate(${r(-40 * t + 20)} ${r(x)} ${r(y)})"/>`; }).join("")}
        <path d="M-64 14 Q4 58 66 -56" stroke="#8a6a4a" stroke-width="2" fill="none" stroke-dasharray="3 4"/>` + shelf(66, -40, 70) + `</g>`,
      climb: true,
      spots: [{ x: -100, y: 100, pose: ["sit", "loaf"], kind: "perch" }, { x: -100, y: 30, pose: ["sit", "loaf"], kind: "perch" },
        { x: -32, y: 36, pose: ["sit"], kind: "perch" }, { x: 30, y: -40, pose: ["loaf", "sit", "sleep"], kind: "sleep" }],
    },
    beanbag: {
      draw: () => `<ellipse cx="0" cy="-4" rx="78" ry="12" fill="#00000022"/><path d="M-74 -4 q-10 -60 30 -76 q44 -14 80 10 q42 30 38 66 z" fill="#f2a65a"/>
        <path d="M-50 -40 q40 -26 90 -6" stroke="#e08c3c" stroke-width="5" fill="none" opacity=".6"/><ellipse cx="-4" cy="-56" rx="40" ry="14" fill="#f6b978"/>`,
      spots: [{ x: -4, y: -56, pose: ["sleep", "loaf"], kind: "sleep" }],
    },
    toychest: {
      draw: () => `<rect x="-80" y="-96" width="160" height="96" rx="8" fill="#c4555f"/><rect x="-80" y="-96" width="160" height="16" rx="6" fill="#a8424c"/>
        <path d="M-80 -96 l10 -40 h140 l10 40z" fill="#d97079"/><rect x="-10" y="-70" width="20" height="20" rx="4" fill="#e6c36a"/>
        <circle cx="-50" cy="-110" r="12" fill="#8fd3ff"/><circle cx="40" cy="-104" r="9" fill="#ffd36b"/><path d="M-20 -110 l14 -20 l10 18z" fill="#6aa35c"/>`,
      spots: [{ x: 0, y: -136, pose: ["loaf", "sit"], kind: "perch" }, { x: -110, y: 0, pose: ["sit"], kind: "play" }],
    },
    ballpit: {
      draw: () => `<ellipse cx="0" cy="-4" rx="96" ry="14" fill="#00000026"/><ellipse cx="0" cy="-50" rx="90" ry="20" fill="#5b8fd6"/>
        ${[...Array(18)].map((_, i) => `<circle cx="${-70 + (i * 37) % 140}" cy="${-54 + (i * 13) % 12}" r="9" fill="${["#ef6f8a", "#ffd36b", "#8fd3ff", "#6aa35c", "#b98ef0"][i % 5]}"/>`).join("")}`,
      front: () => `<path d="M-90 -50 q0 50 90 50 q90 0 90 -50 q-90 26 -180 0z" fill="#4a79bd"/>
        ${[-60, -30, 0, 30, 60].map((x, i) => `<circle cx="${x}" cy="${-46 + (i % 2) * 4}" r="9" fill="${["#ef6f8a", "#ffd36b", "#8fd3ff", "#6aa35c", "#b98ef0"][(i + 2) % 5]}"/>`).join("")}`,
      spots: [{ x: 0, y: -44, pose: ["loaf"], kind: "hide", inside: true }],
    },
    skyhammock: {
      draw: () => `<line x1="-60" y1="0" x2="-50" y2="150" stroke="#8a6a4a" stroke-width="2.5"/><line x1="60" y1="0" x2="50" y2="150" stroke="#8a6a4a" stroke-width="2.5"/>
        <g class="swing2 room-anim"><path d="M-54 148 q54 50 108 0 q-54 24 -108 0z" fill="#f6bccb" stroke="#ef9fb3" stroke-width="2"/></g>`,
      spots: [{ x: 0, y: 166, pose: ["sleep", "loaf"], kind: "sleep" }],
    },
    lounger: {
      draw: () => `<ellipse cx="0" cy="-2" rx="96" ry="10" fill="#00000022"/><path d="M-90 -40 h120 l50 -60" stroke="#e9dcc8" stroke-width="10" fill="none" stroke-linecap="round"/>
        <path d="M-84 -48 h110 l46 -54" stroke="#5ea2a6" stroke-width="14" fill="none" stroke-linecap="round"/>
        ${[-70, -20, 30].map((x) => `<line x1="${x}" y1="-40" x2="${x - 8}" y2="0" stroke="#e9dcc8" stroke-width="6"/>`).join("")}`,
      spots: [{ x: -30, y: -52, pose: ["sleep", "loaf"], kind: "sleep" }],
    },
    catmint: {
      draw: () => `<path d="M-24 -40 h48 l-6 40 h-36z" fill="#d27d55"/>${[-16, -8, 0, 8, 16].map((x, i) =>
        `<path d="M${x} -40 q${i % 2 ? 10 : -10} -30 ${i % 2 ? 4 : -4} -${50 + (i % 3) * 10}" stroke="#6aa35c" stroke-width="5" fill="none" stroke-linecap="round"/>
        <circle cx="${x + (i % 2 ? 4 : -4)}" cy="${-90 - (i % 3) * 10}" r="5" fill="#b98ef0"/>`).join("")}`,
      spots: [{ x: 50, y: 0, pose: ["loaf", "sit"], kind: "play" }],
    },
    birdbath: {
      draw: () => `<ellipse cx="0" cy="-2" rx="50" ry="8" fill="#00000022"/><path d="M-20 0 l8 -90 h24 l8 90z" fill="#d8d0c4"/>
        <path d="M-60 -96 q60 30 120 0 z" fill="#c9c0b2"/><ellipse cx="0" cy="-96" rx="60" ry="12" fill="#b8ae9e"/><ellipse cx="0" cy="-97" rx="50" ry="8" fill="url(#water)"/>
        <g class="bathbird room-anim"><path d="M30 -112 q10 -12 20 -2 l8 -2 l-6 6 q-4 10 -20 6z" fill="#7a8fb0"/><circle cx="46" cy="-112" r="1.5" fill="#222"/></g>`,
      spots: [{ x: -90, y: 0, pose: ["sit"], kind: "window" }],
    },
    parasol: {
      draw: () => `<ellipse cx="0" cy="-2" rx="100" ry="14" fill="#00000022"/><line x1="0" y1="0" x2="0" y2="-210" stroke="#e9dcc8" stroke-width="6"/>
        <path d="M-130 -170 q130 -90 260 0z" fill="#ef6f8a"/>${[-86, -40, 0, 40, 86].map((x, i) => `<path d="M0 -236 L${x * 1.5} -170" stroke="${i % 2 ? "#fff" : "#f6bccb"}" stroke-width="4"/>`).join("")}
        <path d="M-130 -170 q20 14 40 0 q20 14 44 0 q22 14 46 0 q22 14 44 0 q20 14 42 0" fill="#ef6f8a"/><ellipse cx="0" cy="-18" rx="70" ry="14" fill="#f6e7cf"/>`,
      spots: [{ x: 0, y: -22, pose: ["sleep", "loaf"], kind: "sleep" }],
    },
    stringlights: {
      draw: () => {
        let s = `<path d="M-400 60 q200 70 400 0 q200 70 400 0" fill="none" stroke="#3a2a20" stroke-width="2"/>`;
        for (let i = 0; i <= 16; i++) {
          const t = i / 16, x = -400 + 800 * t, local = (t * 2) % 1, y = 60 + 70 * local * (1 - local) * 2;
          s += `<line x1="${r(x)}" y1="${r(y)}" x2="${r(x)}" y2="${r(y + 8)}" stroke="#3a2a20" stroke-width="2"/><circle class="twinkle room-anim bulb" cx="${r(x)}" cy="${r(y + 14)}" r="6" fill="#ffe8a0" style="animation-delay:-${(i * 0.3).toFixed(1)}s"/>`;
        }
        return s;
      },
      glow: [0, 110, 330],
      spots: [],
    },
    heatedbed: {
      draw: () => `<ellipse cx="0" cy="-4" rx="80" ry="12" fill="#00000022"/><ellipse cx="0" cy="-30" rx="74" ry="26" fill="#c4555f"/>
        <ellipse cx="0" cy="-36" rx="56" ry="16" fill="#f6bccb"/><path d="M-20 -60 q6 -14 0 -26 M0 -62 q6 -14 0 -26 M20 -60 q6 -14 0 -26" stroke="#ef8a6a" stroke-width="3" fill="none" class="heat room-anim"/>`,
      front: () => `<path d="M-74 -30 q0 30 74 30 q74 0 74 -30 q-74 18 -148 0z" fill="#a8424c"/>`,
      spots: [{ x: 0, y: -34, pose: ["sleep", "loaf"], kind: "sleep", inside: true }],
    },
    groomstation: {
      draw: () => `<rect x="-90" y="-120" width="180" height="120" rx="8" fill="#e9dcc8"/><rect x="-90" y="-128" width="180" height="16" rx="6" fill="#a9d2d6"/>
        <rect x="-60" y="-210" width="120" height="80" rx="40" fill="#d7efee" stroke="#a9d2d6" stroke-width="6"/>
        <rect x="-70" y="-100" width="40" height="70" rx="5" fill="#d4ecef"/><rect x="30" y="-100" width="40" height="70" rx="5" fill="#d4ecef"/>
        <rect x="-74" y="-148" width="30" height="8" rx="3" fill="#c4555f"/><rect x="-74" y="-156" width="4" height="10" fill="#7a5537"/>
        <path d="M40 -150 l8 -10 l4 4 l-8 10z" fill="#8a8a9a"/>`,
      spots: [{ x: 0, y: -128, pose: ["sit", "loaf"], kind: "perch" }],
    },
    towelrack: {
      draw: () => `<rect x="-50" y="-150" width="8" height="150" fill="#c0c8cc"/><rect x="42" y="-150" width="8" height="150" fill="#c0c8cc"/>
        ${[-120, -80, -40].map((y, i) => `<rect x="-46" y="${y}" width="92" height="6" rx="3" fill="#d8e0e4"/><path d="M-36 ${y + 2} h72 v${30 - i * 4} h-72z" fill="${["#f6bccb", "#bfe0d0", "#9fc6e8"][i]}"/>`).join("")}
        <rect x="-56" y="-156" width="112" height="12" rx="5" fill="#a8774f"/>`,
      spots: [{ x: 0, y: -156, pose: ["loaf", "sit"], kind: "perch" }],
    },
    aquarium: {
      draw: () => `<rect x="-140" y="-240" width="280" height="240" rx="8" fill="#4a5a6a"/><rect x="-130" y="-230" width="260" height="190" rx="4" fill="url(#water)"/>
        <path d="M-130 -60 q40 -14 80 0 q40 14 80 0 q40 -14 100 0 v20 h-260z" fill="#d9c08a"/>
        ${[-100, -60, 80, 110].map((x, i) => `<path d="M${x} -50 q${i % 2 ? 8 : -8} -40 ${i % 2 ? -4 : 4} -${80 + i * 10}" stroke="#4e8f59" stroke-width="6" fill="none" stroke-linecap="round"/>`).join("")}
        ${[[-60, -170, "#ff9a52", 0], [20, -130, "#ffd36b", 3], [60, -190, "#8fd3ff", 6], [-20, -100, "#ef6f8a", 9]].map(([x, y, c, d]) =>
          `<g class="fish room-anim" style="animation-delay:-${d}s"><path d="M0 0 q10 -9 20 0 q-10 9 -20 0 l-8 -6 v12z" fill="${c}" transform="translate(${x} ${y})"/></g>`).join("")}
        <g class="bubbles room-anim">${[[100, -120], [104, -160], [98, -200]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${4 - i}" fill="#fff" opacity=".7"/>`).join("")}</g>
        <rect x="-136" y="-40" width="272" height="40" rx="4" fill="#5e3f28"/>`,
      spots: [{ x: -170, y: 0, pose: ["sit"], kind: "window" }, { x: 60, y: -40, pose: ["loaf", "sit"], kind: "window" }],
    },
    telescope: {
      draw: () => `<ellipse cx="0" cy="-2" rx="60" ry="9" fill="#00000022"/><path d="M0 -70 l-40 70 M0 -70 l40 70 M0 -70 l0 70" stroke="#7a5537" stroke-width="6"/>
        <g transform="rotate(-30 0 -80)"><rect x="-70" y="-96" width="130" height="32" rx="10" fill="#b8862a"/><rect x="50" y="-100" width="30" height="40" rx="6" fill="#e8bd4f"/>
        <rect x="-86" y="-90" width="20" height="20" rx="4" fill="#8a6a4a"/></g>`,
      spots: [{ x: -80, y: 0, pose: ["sit"], kind: "window" }],
    },
    cloudbed: {
      draw: () => `<ellipse cx="0" cy="-4" rx="90" ry="12" fill="#00000022"/><path d="M-90 -30 a30 30 0 0 1 30 -40 a40 40 0 0 1 70 -10 a34 34 0 0 1 60 20 a26 26 0 0 1 20 40 z" fill="#f4f6ff"/>
        <ellipse cx="0" cy="-36" rx="56" ry="14" fill="#dfe6fb"/>`,
      front: () => `<path d="M-90 -30 q90 46 180 0 v10 q-90 40 -180 0z" fill="#e6ebfd"/>`,
      spots: [{ x: 0, y: -40, pose: ["sleep", "loaf"], kind: "sleep", inside: true }],
    },
    moonlamp: {
      draw: () => `<line x1="0" y1="0" x2="0" y2="110" stroke="#5a4a3a" stroke-width="2"/><circle cx="0" cy="150" r="40" fill="#fff6c8"/>
        <circle cx="-12" cy="140" r="7" fill="#efe2a8"/><circle cx="14" cy="162" r="5" fill="#efe2a8"/><circle cx="10" cy="134" r="3" fill="#efe2a8"/><circle cx="0" cy="150" r="70" fill="url(#moon-glow)"/>`,
      glow: [0, 150, 230],
      spots: [],
    },
    mobile: {
      draw: () => `<line x1="0" y1="0" x2="0" y2="80" stroke="#5a4a3a" stroke-width="2"/><g class="spin room-anim"><line x1="-90" y1="80" x2="90" y2="80" stroke="#5a4a3a" stroke-width="2"/>
        ${[[-90, 30, 16, "#ef8a6a"], [-30, 60, 10, "#8fd3ff"], [40, 40, 20, "#e8bd4f"], [90, 70, 12, "#b98ef0"]].map(([x, l, rr, c]) =>
          `<line x1="${x}" y1="80" x2="${x}" y2="${80 + l}" stroke="#5a4a3a" stroke-width="1.5"/><circle cx="${x}" cy="${80 + l + rr}" r="${rr}" fill="${c}"/>`).join("")}
        <ellipse cx="40" cy="140" rx="30" ry="6" fill="none" stroke="#c9992e" stroke-width="3"/></g>`,
      spots: [],
    },
    trophy: {
      draw: () => `<rect x="-70" y="-90" width="140" height="90" rx="6" fill="#7a5537"/><rect x="-60" y="-80" width="120" height="70" rx="4" fill="#5e3f28"/>
        <path d="M-40 -180 h80 q0 60 -40 70 q-40 -10 -40 -70z" fill="#e8bd4f"/><path d="M-40 -170 q-30 0 -24 24 q6 16 26 12 M40 -170 q30 0 24 24 q-6 16 -26 12" stroke="#c9992e" stroke-width="6" fill="none"/>
        <rect x="-8" y="-112" width="16" height="16" fill="#c9992e"/><rect x="-30" y="-98" width="60" height="10" rx="3" fill="#c9992e"/>
        <text x="0" y="-140" text-anchor="middle" font-size="26">🐾</text><text x="0" y="-36" text-anchor="middle" font-size="14" fill="#e8bd4f" font-family="Georgia, serif">No. 1</text>`,
      spots: [{ x: 0, y: -90, pose: ["sit", "loaf"], kind: "perch" }],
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

  // A shelf on the climbing wall, centred on x with its top at y.
  function shelf(x, y, w, top = "") {
    return `<rect x="${x - w / 2}" y="${y}" width="${w}" height="11" rx="4" fill="#a8774f"/>${top ? `<rect x="${x - w / 2 + 4}" y="${y - 4}" width="${w - 8}" height="6" rx="3" fill="${top}"/>` : ""}
      <path d="M${x - w / 2 + 10} ${y + 11} l0 12 l10 -12 M${x + w / 2 - 10} ${y + 11} l0 12 l-10 -12" fill="#8e6342"/>`;
  }
  // Mischief: claw marks, the shreds of a box, a hairball.
  function scratches(x, y, k = 1) {
    return `<g transform="translate(${x} ${y}) scale(${k})" class="claw-marks">${[-10, 0, 10].map((dx) => `<path d="M${dx - 6} -16 l12 30" stroke="#5a3a2a" stroke-width="3" stroke-linecap="round" opacity=".55"/>`).join("")}
      <path d="M-18 14 q-6 -2 -8 4 M16 16 q6 -4 9 2" stroke="#fff" stroke-width="3" fill="none" opacity=".8"/></g>`;
  }
  function shreds(x = 0, y = 0, k = 1) {
    return `<g transform="translate(${x} ${y}) scale(${k})"><ellipse cx="0" cy="-2" rx="80" ry="10" fill="#00000022"/>
      ${[[-50, -10, 20], [-20, -18, -30], [10, -8, 50], [36, -16, -10], [60, -6, 30], [-64, -4, -60], [-4, -30, 10], [24, -34, 70]].map(([dx, dy, a], i) =>
        `<path d="M${dx} ${dy} l${16 + (i % 3) * 6} 4 l-4 ${8 + (i % 2) * 4} l-${14 + (i % 3) * 5} -3z" fill="${i % 2 ? "#d8aa6c" : "#c9965a"}" transform="rotate(${a} ${dx} ${dy})"/>`).join("")}</g>`;
  }
  // A fluffy tangle of the cat's own fur, loose hairs sticking out all round, in a little puddle of drool.
  function hairball(coat = "grey") {
    const fur = { black: "#6b6675", white: "#e9e4dc", grey: "#aab0ba", orange: "#f0b47c", cream: "#f3dfb8", brown: "#b39a86", cinnamon: "#dcae8e", lilac: "#d3c5ce",
      blue: "#a5b1c6", silver: "#ccd1d9", gold: "#e8c481", pink: "#f0d3c9", cloud: "#eef3fb", night: "#7a80b5" }[coat] || "#aab0ba";
    const hair = (n, r0, r1, col, w) => Array.from({ length: n }, (_, i) => {  // tufts: short curved hairs pointing outwards
      const t = (i / n) * Math.PI * 2, u = t + 0.35, r = r1 + ((i * 7) % 5) * 0.9;
      return `<path d="M${(Math.cos(t) * r0).toFixed(1)} ${(Math.sin(t) * r0 * 0.8).toFixed(1)} Q${(Math.cos(t) * r).toFixed(1)} ${(Math.sin(t) * r * 0.8).toFixed(1)} ${(Math.cos(u) * r).toFixed(1)} ${(Math.sin(u) * r * 0.8).toFixed(1)}" stroke="${col}" stroke-width="${w}" fill="none" stroke-linecap="round"/>`;
    }).join("");
    return `<ellipse cx="1" cy="0" rx="25" ry="7" fill="#d6ecd2" stroke="#a9cfae" stroke-width="1" opacity=".85"/><ellipse cx="-13" cy="-1" rx="5" ry="1.6" fill="#fff" opacity=".8"/>
      <g transform="translate(1 -11)">${hair(22, 8, 13, "#5a5260", 2.2)}${hair(22, 8, 13, fur, 1.4)}<ellipse rx="11.5" ry="9.5" fill="${fur}"/>
      <g fill="none" stroke-linecap="round" stroke-width="1.2"><path d="M-9 1 q4 -9 12 -6 q7 4 1 8 q-6 3 -8 -2 M-3 7 q9 2 12 -6 M-8 -4 q6 -5 13 -2" stroke="#5a5260" opacity=".55"/>
      <path d="M-7 4 q5 4 11 1 M-5 -6 q6 -3 10 1 M0 0 q4 -2 5 2" stroke="#fff" opacity=".7"/></g></g>`;
  }

  // What a thing looks like in the shop.
  function thumb(id) {
    const a = ITEMS[id];
    if (id === "goldbowl") return `<svg viewBox="-50 -40 100 48" class="thumb">${bowl(true, true)}</svg>`;
    if (!a) {  // wallpapers and floors
      return `<svg viewBox="0 0 100 80" class="thumb"><defs>${DEFS}</defs><rect width="100" height="80" rx="10" fill="${id === "fl_wood" ? "#c99560" : `url(#${id})`}"/></svg>`;
    }
    const views = { mirror: "-60 -60 120 120", wheel: "-80 -150 160 160", box: "-80 -100 160 110", cushion: "-70 -50 140 60", post: "-60 -150 120 160", basket: "-75 -60 150 70", plant: "-70 -160 140 170",
      tree: "-110 -230 210 240", armchair: "-95 -160 190 170", mouse: "-40 -30 70 40", yarn: "-30 -40 70 50", rug: "-200 -65 400 130",
      painting: "-60 -50 120 100", clock: "-50 -55 100 105", shelves: "-90 -90 180 190", perch: "-75 -30 150 40", sillplant: "-30 -80 60 85",
      lamp: "-60 -5 120 160", lights: "-180 0 360 80", feather: "-50 -40 110 50", tunnel: "-140 -70 240 80",
      fishtank: "-120 -200 220 210", fireplace: "-135 -240 270 250", bookcase: "-80 -230 160 240", hammock: "-95 -125 190 135",
      walkway: "-80 -75 160 180", fountain: "-75 -110 170 120", flowerbed: "-95 -135 190 145", catgrass: "-30 -60 60 65",
      castle: "-120 -265 240 272", wallhammock: "-90 -80 180 200", ropebridge: "-110 -70 220 190", beanbag: "-95 -95 190 105",
      toychest: "-130 -150 250 160", ballpit: "-105 -80 210 90", skyhammock: "-80 0 160 220", lounger: "-110 -115 220 125",
      catmint: "-70 -120 140 130", birdbath: "-110 -130 200 140", parasol: "-140 -250 280 260", stringlights: "-400 40 800 140",
      heatedbed: "-90 -100 180 110", groomstation: "-100 -220 200 230", towelrack: "-70 -165 140 175", aquarium: "-190 -250 340 260",
      telescope: "-100 -160 200 170", cloudbed: "-100 -95 200 105", moonlamp: "-80 0 160 230", mobile: "-120 0 240 190", trophy: "-80 -195 160 205" };
    return `<svg viewBox="${views[id] || "-80 -100 160 110"}" class="thumb"><defs>${CatArtDefs()}</defs>${a.draw()}${a.front ? a.front() : ""}</svg>`;
  }
  const CatArtDefs = () => (typeof CatArt !== "undefined" ? CatArt.DEFS.replace(/^<defs>|<\/defs>$/g, "") : "");

  function giftBox() {
    return `<g class="gift"><ellipse cx="0" cy="0" rx="62" ry="12" fill="#00000026"/>
      <rect x="-52" y="-86" width="104" height="86" rx="6" fill="#e56b7e"/><rect x="-10" y="-86" width="20" height="86" fill="#ffd36b"/>
      <g class="gift-lid"><rect x="-60" y="-104" width="120" height="24" rx="6" fill="#ef8394"/><rect x="-10" y="-104" width="20" height="24" fill="#ffd36b"/>
      <path d="M0 -104 q-30 -34 -40 -10 q-4 12 40 10 q30 -34 40 -10 q4 12 -40 10" fill="#ffd36b" stroke="#e8b84c" stroke-width="2"/></g></g>`;
  }

  // What's in the bowl, drawn on its rim: a heap that goes down as the cats eat (level 1 full, 0 empty).
  const FOOD = {
    kibble: { base: "#b5783f", bits: (h) => [[-14, -2], [-4, -4], [8, -2], [16, 0], [0, 0], [-10, 1], [4, -5]].slice(0, 2 + Math.round(h * 5))
      .map(([x, y]) => `<circle cx="${x}" cy="${y * h}" r="3.2" fill="#8a5528"/>`).join("") },
    chicken: { base: "#d9a67a", bits: () => `<path d="M-12 -2 q12 -6 24 0" stroke="#c48a5c" stroke-width="2" fill="none"/>` },
    cream: { base: "#fbf6ea", flat: true, bits: () => `<ellipse cx="-8" cy="-1" rx="6" ry="1.6" fill="#fff"/>` },
    tuna: { base: "#e7a0a0", bits: (h) => [[-10, -2], [2, -4], [12, -1]].slice(0, 1 + Math.round(h * 2))
      .map(([x, y]) => `<path d="M${x - 5} ${y * h} q5 -4 10 0" stroke="#c97878" stroke-width="2" fill="none"/>`).join("") },
    shrimp: { base: "#f3c0a0", bits: (h) => [[-10, -2], [8, -3], [0, 0]].slice(0, 1 + Math.round(h * 2))
      .map(([x, y]) => `<path d="M${x - 5} ${y * h} a5 5 0 1 1 8 4" stroke="#f08a5d" stroke-width="3" fill="none" stroke-linecap="round"/>`).join("") },
    salmon: { base: "#f5a37a", bits: () => [-8, 0, 8].map((x) => `<path d="M${x - 3} -5 l6 6" stroke="#fde3d3" stroke-width="1.6"/>`).join("") },
  };
  function bowl(level, gold, food, crumbs) {
    const f = FOOD[food] || FOOD.kibble, h = Math.max(0, Math.min(1, level));
    const heap = h > 0 ? `<g transform="translate(0 ${-22 - h * (f.flat ? 1 : 4)})"><ellipse cx="0" cy="0" rx="${16 + h * 12}" ry="${3 + h * 3}" fill="${f.base}"/>${f.bits(h)}</g>`
      : crumbs ? [[-10, -23], [6, -22], [14, -24]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.6" fill="${f.base}"/>`).join("") : "";
    return `<ellipse cx="0" cy="-2" rx="40" ry="8" fill="#00000022"/><path d="M-34 -22 q4 22 34 22 q30 0 34 -22 z" fill="${gold ? "#e8bd4f" : "#5b8fd6"}"/>
      <ellipse cx="0" cy="-22" rx="34" ry="8" fill="${gold ? "#c9992e" : "#4a79bd"}"/>${heap}
      <text x="0" y="-6" text-anchor="middle" font-size="9" font-weight="700" fill="${gold ? "#7a5212" : "#fff"}">${gold ? "★" : "CAT"}</text>`;
  }

  return { DEFS, room, areaRoom, ITEMS, thumb, WING_ART, giftBox, bowl, timeOfDay, SKY, scratches, shreds, hairball };
})();
