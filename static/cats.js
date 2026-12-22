// Cats drawn from their traits, in SVG. Every cat has four poses (sit, loaf, sleep, walk); CSS shows one at a time and
// keeps them alive: breathing, blinking, ear twitches, tail swishes, each at its own pace. The café moves them around.
/* exported CatArt */
const CatArt = (() => {
  const COATS = { black: "#2f2c34", white: "#f6f2ea", grey: "#8e949d", orange: "#e8944a", cream: "#f0d2a2",
    brown: "#7c5437", cinnamon: "#b9744b", lilac: "#bdaab7",
    blue: "#7d8ba3", silver: "#b8bdc6", gold: "#d9a24a", pink: "#ecc3b6", cloud: "#eef3fb", night: "#2d3163" };
  const EYES = { green: "#8cc152", gold: "#e9bb3b", blue: "#6db4ea", copper: "#d47a35" };
  const WHITE = "#f8f4ee";

  function mix(a, b, t) {
    const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const [x, y] = [p(a), p(b)];
    return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("");
  }
  const dark = (h, t = 0.35) => mix(h, "#1c1418", t);
  const light = (h, t = 0.4) => mix(h, "#ffffff", t);

  // The same "random" every time for the same cat: patches and spots stay where they are.
  function seeded(seed) {
    let h = 2166136261;
    for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return () => {
      h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16;
      return (h >>> 0) / 4294967296;
    };
  }

  function palette(t) {
    const base = COATS[t.coat] || COATS.grey;
    const dilute = ["cream", "lilac", "grey"].includes(t.coat);
    const c = { base, fill: base, stripe: t.coat === "black" ? "#19171c" : dark(base, 0.42), points: null, a: null, b: null,
      nose: ["black", "brown"].includes(t.coat) ? "#5a4048" : "#e48d9d", inner: t.coat === "black" ? "#7d5763" : "#f2a8b6",
      line: dark(base, 0.5), whisker: ["black", "brown", "grey", "cinnamon"].includes(t.coat) ? "#ffffffb0" : "#00000050" };
    if (t.pattern === "point") { c.points = dark(base, 0.15); c.fill = t.coat === "lilac" ? "#f1e9e6" : "#f1e4cf"; c.line = dark(c.fill, 0.45); c.whisker = "#00000050"; }
    if (t.pattern === "calico") { c.fill = WHITE; c.a = dilute ? "#efc690" : "#e5883a"; c.b = dilute ? "#959aa5" : "#2f2c34"; c.line = "#9a8f84"; c.whisker = "#00000050"; c.nose = "#e48d9d"; }
    if (t.pattern === "tortie") { c.fill = dilute ? "#8e949d" : "#2f2c34"; c.a = dilute ? "#efd0a0" : "#d9792f"; c.b = dilute ? "#cdb9c5" : "#7a4526"; c.line = "#1c1418"; c.whisker = "#ffffffa0"; c.nose = "#5a4048"; }
    if (t.pattern === "smoke") c.under = light(base, 0.35);
    if (t.pattern === "van") { c.fill = WHITE; c.a = base; c.line = "#9a8f84"; c.whisker = "#00000050"; }
    if (t.pattern === "rosette") { c.stripe = "#4a2c18"; c.ring = "#9a5a26"; }
    if (t.pattern === "bare") { c.line = dark(base, 0.38); c.inner = "#e79aa8"; c.whisker = "#00000030"; c.wrinkle = dark(base, 0.22); }
    if (t.pattern === "stars") { c.line = "#151838"; c.whisker = "#ffffff90"; c.nose = "#8d7bd8"; c.inner = "#6f63b8"; }
    if (t.coat === "silver") c.stripe = "#5d6470";
    if (t.coat === "cloud") { c.line = "#b4c2d8"; c.inner = "#f6c6d2"; }
    c.eyeL = t.eyes === "odd" ? EYES.blue : EYES[t.eyes] || EYES.green;
    c.eyeR = t.eyes === "odd" ? EYES.gold : c.eyeL;
    return c;
  }

  // ---------------------------------------------------------------- shapes
  const el = (tag, a) => `<${tag} ${Object.entries(a).map(([k, v]) => `${k}="${v}"`).join(" ")}/>`;
  const ell = (cx, cy, rx, ry, extra = {}) => el("ellipse", { cx: r2(cx), cy: r2(cy), rx: r2(rx), ry: r2(ry), ...extra });
  const poly = (pts, extra = {}) => el("polygon", { points: pts.map((p) => p.map(r2).join(",")).join(" "), ...extra });
  const path = (d, extra = {}) => el("path", { d, ...extra });
  const r2 = (v) => Math.round(v * 10) / 10;

  // A head at (cx, cy), k times the normal size: its outline pieces, and the parts drawn on top.
  function head(cx, cy, k, t) {
    const ear = (s) => t.ears === "folded"
      ? [[cx + s * 24 * k, cy - 12 * k], [cx + s * 28 * k, cy - 25 * k], [cx + s * 10 * k, cy - 22 * k]]
      : t.ears === "big" ? [[cx + s * 27 * k, cy - 6 * k], [cx + s * 33 * k, cy - 46 * k], [cx + s * 5 * k, cy - 20 * k]]
      : [[cx + s * 25 * k, cy - 9 * k], [cx + s * 27 * k, cy - 37 * k], [cx + s * 6 * k, cy - 21 * k]];
    const inner = (s) => t.ears === "folded"
      ? [[cx + s * 22 * k, cy - 14 * k], [cx + s * 25 * k, cy - 22 * k], [cx + s * 13 * k, cy - 21 * k]]
      : t.ears === "big" ? [[cx + s * 24 * k, cy - 10 * k], [cx + s * 29 * k, cy - 39 * k], [cx + s * 10 * k, cy - 20 * k]]
      : [[cx + s * 22 * k, cy - 13 * k], [cx + s * 23.5 * k, cy - 31 * k], [cx + s * 11 * k, cy - 21 * k]];
    return {
      cx, cy, k, earL: ear(-1), earR: ear(1), innerL: inner(-1), innerR: inner(1),
      shape: ell(cx, cy, 29 * k, 25 * k),
      muzzle: [cx, cy + 9 * k, 12 * k, 7.5 * k], mask: [cx, cy + 5 * k, 21 * k, 16 * k], blaze: [[cx - 4 * k, cy - 22 * k], [cx + 4 * k, cy - 22 * k], [cx + 9 * k, cy + 6 * k], [cx - 9 * k, cy + 6 * k]],
    };
  }
  function face(h, c, closed) {
    const { cx, cy, k } = h;
    let s = "";
    if (closed) {
      s += path(`M${r2(cx - 15 * k)},${r2(cy)} q${r2(4 * k)},${r2(4 * k)} ${r2(8 * k)},0 M${r2(cx + 7 * k)},${r2(cy)} q${r2(4 * k)},${r2(4 * k)} ${r2(8 * k)},0`,
        { fill: "none", stroke: c.line, "stroke-width": r2(1.8 * k), "stroke-linecap": "round" });
    } else {
      s += `<g class="eyes">`;
      for (const [x, col] of [[-11, c.eyeL], [11, c.eyeR]]) {
        s += ell(cx + x * k, cy - 2 * k, 5.6 * k, 6.6 * k, { fill: col, stroke: "#1c1418", "stroke-width": r2(0.8 * k) })
          + ell(cx + x * k, cy - 2 * k, 1.9 * k, 5 * k, { class: "pupil", fill: "#141015" })
          + el("circle", { cx: r2(cx + (x + 2) * k), cy: r2(cy - 4.6 * k), r: r2(1.6 * k), fill: "#fff" });
      }
      s += `</g><g class="happy-eyes">` + path(`M${r2(cx - 16 * k)},${r2(cy - 1 * k)} q${r2(5 * k)},${r2(-6 * k)} ${r2(10 * k)},0 M${r2(cx + 6 * k)},${r2(cy - 1 * k)} q${r2(5 * k)},${r2(-6 * k)} ${r2(10 * k)},0`,
        { fill: "none", stroke: c.line, "stroke-width": r2(2 * k), "stroke-linecap": "round" }) + `</g>`;
    }
    s += ell(cx - 17 * k, cy + 7 * k, 4 * k, 2.4 * k, { fill: "#f08a9c", opacity: 0.3 }) + ell(cx + 17 * k, cy + 7 * k, 4 * k, 2.4 * k, { fill: "#f08a9c", opacity: 0.3 });
    s += poly([[cx - 3.2 * k, cy + 6.5 * k], [cx + 3.2 * k, cy + 6.5 * k], [cx, cy + 10 * k]], { fill: c.nose });
    s += path(`M${r2(cx)},${r2(cy + 10 * k)} q${r2(-2.6 * k)},${r2(3.6 * k)} ${r2(-6 * k)},${r2(1.6 * k)} M${r2(cx)},${r2(cy + 10 * k)} q${r2(2.6 * k)},${r2(3.6 * k)} ${r2(6 * k)},${r2(1.6 * k)}`,
      { class: "mouth", fill: "none", stroke: c.line, "stroke-width": r2(1.2 * k), "stroke-linecap": "round" });
    s += ell(cx, cy + 13 * k, 3.4 * k, 4 * k, { class: "yawn", fill: "#8c3a4c" });
    for (const sgn of [-1, 1]) {
      s += path(`M${r2(cx + sgn * 9 * k)},${r2(cy + 9 * k)} L${r2(cx + sgn * 31 * k)},${r2(cy + 5 * k)} M${r2(cx + sgn * 9 * k)},${r2(cy + 10 * k)} L${r2(cx + sgn * 30 * k)},${r2(cy + 12 * k)}`,
        { stroke: c.whisker, "stroke-width": r2(0.7 * k), fill: "none" });
    }
    return s;
  }

  // Seasonal hats, on a head at (cx, cy), k times the normal size.
  function hat(kind, cx, cy, k, tilt = 0) {
    const P = (x, y) => `${r2(cx + x * k)},${r2(cy + y * k)}`;
    let s = "";
    if (kind === "santa") {
      s = path(`M${P(-21, -19)} Q${P(-8, -62)} ${P(24, -52)} Q${P(14, -40)} ${P(21, -19)} Z`, { fill: "#d8343f", stroke: "#a32630", "stroke-width": r2(k) })
        + el("rect", { x: r2(cx - 24 * k), y: r2(cy - 25 * k), width: r2(48 * k), height: r2(10 * k), rx: r2(5 * k), fill: "#fbf7f2" })
        + el("circle", { cx: r2(cx + 25 * k), cy: r2(cy - 52 * k), r: r2(6 * k), fill: "#fbf7f2" });
    } else if (kind === "witch") {
      s = ell(cx, cy - 20 * k, 32 * k, 6.5 * k, { fill: "#2a2238" })
        + path(`M${P(-15, -21)} L${P(15, -21)} L${P(8, -50)} Q${P(14, -66)} ${P(26, -64)} Q${P(8, -72)} ${P(2, -56)} Z`, { fill: "#2a2238" })
        + el("rect", { x: r2(cx - 14 * k), y: r2(cy - 29 * k), width: r2(28 * k), height: r2(6 * k), fill: "#8e5bd6" })
        + el("rect", { x: r2(cx - 3 * k), y: r2(cy - 30 * k), width: r2(6 * k), height: r2(8 * k), fill: "#f4d36b" });
    } else if (kind === "bow") {
      s = path(`M${P(10, -20)} L${P(0, -34)} L${P(-2, -14)} Z`, { fill: "#ef6f8a", stroke: "#c94c6a", "stroke-width": r2(k) })
        + path(`M${P(10, -20)} L${P(26, -30)} L${P(22, -10)} Z`, { fill: "#ef6f8a", stroke: "#c94c6a", "stroke-width": r2(k) })
        + el("circle", { cx: r2(cx + 10 * k), cy: r2(cy - 20 * k), r: r2(4.5 * k), fill: "#f6a3b8" });
    } else if (kind === "flowers") {
      s = path(`M${P(-24, -12)} Q${P(0, -32)} ${P(24, -12)}`, { fill: "none", stroke: "#5fa36a", "stroke-width": r2(3 * k) });
      [[-22, -14, "#f28fb0"], [-12, -22, "#ffd36b"], [0, -25, "#b98ef0"], [12, -22, "#fff"], [22, -14, "#f28fb0"]].forEach(([x, y, f]) => {
        s += el("circle", { cx: r2(cx + x * k), cy: r2(cy + y * k), r: r2(5.5 * k), fill: f }) + el("circle", { cx: r2(cx + x * k), cy: r2(cy + y * k), r: r2(2 * k), fill: "#f6c94c" });
      });
    } else if (kind === "glasses") {
      const lens = (x) => el("circle", { cx: r2(cx + x * k), cy: r2(cy - 2 * k), r: r2(8 * k), fill: "#ffffff22", stroke: "#3a2a22", "stroke-width": r2(1.8 * k) });
      s = lens(-11) + lens(11) + path(`M${P(-3, -3)} Q${P(0, -6)} ${P(3, -3)} M${P(-19, -4)} L${P(-27, -8)} M${P(19, -4)} L${P(27, -8)}`, { fill: "none", stroke: "#3a2a22", "stroke-width": r2(1.6 * k) });
    } else if (kind === "wizard") {
      s = ell(cx, cy - 20 * k, 30 * k, 6 * k, { fill: "#3b3486" })
        + path(`M${P(-15, -21)} L${P(15, -21)} L${P(4, -66)} Z`, { fill: "#4b43a8", stroke: "#2e2878", "stroke-width": r2(k) })
        + [[-4, -32, 3], [5, -44, 2.4], [0, -55, 2]].map(([x, y, r]) => `<text x="${r2(cx + x * k)}" y="${r2(cy + y * k)}" font-size="${r2(r * 3.4 * k)}" text-anchor="middle" fill="#ffe27a">★</text>`).join("");
    } else if (kind === "halo") {
      s = ell(cx, cy - 34 * k, 18 * k, 5 * k, { fill: "none", stroke: "#ffd75e", "stroke-width": r2(3.4 * k), class: "halo" })
        + ell(cx, cy - 34 * k, 18 * k, 5 * k, { fill: "none", stroke: "#fff6c8", "stroke-width": r2(1.2 * k) });
    } else if (kind === "crown") {
      s = path(`M${P(-17, -18)} L${P(-19, -40)} L${P(-8, -28)} L${P(0, -44)} L${P(8, -28)} L${P(19, -40)} L${P(17, -18)} Z`,
        { fill: "#f4c542", stroke: "#b8862a", "stroke-width": r2(1.4 * k), "stroke-linejoin": "round" })
        + el("circle", { cx: r2(cx), cy: r2(cy - 26 * k), r: r2(3.4 * k), fill: "#e2455a" })
        + el("circle", { cx: r2(cx - 11 * k), cy: r2(cy - 23 * k), r: r2(2.4 * k), fill: "#4aa3df" })
        + el("circle", { cx: r2(cx + 11 * k), cy: r2(cy - 23 * k), r: r2(2.4 * k), fill: "#4aa3df" });
    }
    return s && `<g class="hat"${tilt ? ` transform="rotate(${tilt} ${r2(cx)} ${r2(cy)})"` : ""}>${s}</g>`;
  }

  // Something round the neck, just under the chin.
  function neck(kind, cx, cy, k) {
    const P = (x, y) => `${r2(cx + x * k)},${r2(cy + y * k)}`;
    if (kind === "collar") {
      return `<g class="neckwear">` + path(`M${P(-17, 19)} Q${P(0, 30)} ${P(17, 19)}`, { fill: "none", stroke: "#d8343f", "stroke-width": r2(5 * k), "stroke-linecap": "round" })
        + el("circle", { cx: r2(cx), cy: r2(cy + 29 * k), r: r2(4.5 * k), fill: "#f4c542", stroke: "#b8862a", "stroke-width": r2(k) }) + `</g>`;
    }
    if (kind === "bandana") {
      return `<g class="neckwear">` + path(`M${P(-19, 17)} Q${P(0, 25)} ${P(19, 17)} L${P(0, 40)} Z`, { fill: "#4f86c6", stroke: "#3a6aa3", "stroke-width": r2(k) })
        + [[-8, 24], [6, 23], [0, 32]].map(([x, y]) => el("circle", { cx: r2(cx + x * k), cy: r2(cy + y * k), r: r2(1.6 * k), fill: "#fff" })).join("") + `</g>`;
    }
    if (kind === "pearls") {
      return `<g class="neckwear">` + [-15, -10, -5, 0, 5, 10, 15].map((x) => el("circle", { cx: r2(cx + x * k), cy: r2(cy + (20 + (15 - Math.abs(x)) * 0.42) * k), r: r2(2.9 * k), fill: "#fbf6ee", stroke: "#cfc3b4", "stroke-width": r2(0.6 * k) })).join("") + `</g>`;
    }
    if (kind === "starcollar") {
      return `<g class="neckwear">` + path(`M${P(0, 26)} L${P(-12, 19)} L${P(-12, 33)} Z M${P(0, 26)} L${P(12, 19)} L${P(12, 33)} Z`, { fill: "#2d3163", stroke: "#1b1e44", "stroke-width": r2(k) })
        + el("circle", { cx: r2(cx), cy: r2(cy + 26 * k), r: r2(3.4 * k), fill: "#2d3163" })
        + `<text x="${r2(cx - 7 * k)}" y="${r2(cy + 29 * k)}" font-size="${r2(6 * k)}" fill="#ffe27a" text-anchor="middle">★</text><text x="${r2(cx + 7 * k)}" y="${r2(cy + 29 * k)}" font-size="${r2(6 * k)}" fill="#ffe27a" text-anchor="middle">★</text>` + `</g>`;
    }
    return "";
  }

  // ---------------------------------------------------------------- poses
  // Each pose: the pieces of its outline (filled with the coat; patterns are clipped to them), where its patterns go,
  // the tail, and what is drawn on top. Feet at (0, 0), facing right; y goes up into negative numbers.
  function poses(t) {
    const kit = t.build === "kitten", fat = (t.build === "chubby" ? 1.16 : t.build === "big" ? 1.1 : 1) * (1 + 0.08 * (t.plump || 0));  // well fed: a little rounder
    const hk = kit ? 1.14 : 1;
    const long = t.tail !== "bob";
    const sitH = head(0, kit ? -80 : -82, hk, t), loafH = head(0, -50, hk * 0.97, t), walkH = head(44 + (fat - 1) * 20, -66, hk * 0.84, t);
    const ears = (h) => [poly(h.earL, { class: "ear ear-l" }), poly(h.earR, { class: "ear ear-r" })];
    return {
      sit: {
        h: sitH,
        shapes: [path("M-30,0 C-36,-26 -26,-62 0,-64 C26,-62 36,-26 30,0 Z", { transform: `scale(${fat} 1)` }), ell(-11, -3, 9, 6), ell(11, -3, 9, 6)],
        headShapes: [sitH.shape, ...ears(sitH)],
        box: [-36 * fat, -66, 36 * fat, 0], stripes: "h", chest: [0, -34, 14 * fat, 22], belly: [0, -10, 24 * fat, 9],
        paws: [[-11, -3, 9, 6], [11, -3, 9, 6]], low: -26,
        tail: long ? "M24,-4 C48,-2 58,-24 49,-42" : "M24,-6 C32,-6 35,-12 33,-17", tailOrigin: "0% 100%",
        extra: `<g class="groom-paw">${ell(8, -58, 7, 9, { class: "paw-fill" })}</g>`,
      },
      loaf: {
        h: loafH,
        shapes: [ell(0, -22, 44 * fat, 23), ell(-11, -2, 8, 4), ell(11, -2, 8, 4)], headShapes: [loafH.shape, ...ears(loafH)],
        box: [-46 * fat, -48, 46 * fat, 0], stripes: "v", chest: [0, -15, 15, 9], belly: [0, -5, 30 * fat, 6],
        paws: [[-11, -2, 8, 4], [11, -2, 8, 4]], low: -12,
        tail: long ? "M38,-8 C54,-2 42,6 18,3" : "M40,-12 C46,-10 47,-6 44,-4", tailOrigin: "0% 50%",
      },
      sleep: {
        h: null,
        shapes: [ell(4, -20, 46 * fat, 21), ell(-27, -24, 21, 17, { transform: "rotate(-12 -27 -24)" }),
          poly([[-42, -33], [-48, -50], [-31, -39]], { class: "ear" }), poly([[-23, -38], [-20, -55], [-11, -41]], { class: "ear" })],
        box: [-50, -42, 50 * fat + 4, 0], stripes: "v", chest: null, belly: [6, -6, 34 * fat, 6], paws: [], low: -10,
        sleepHead: { cx: -27, cy: -24 },
        tail: long ? "M44,-14 C50,4 12,8 -14,-3" : "M46,-14 C52,-10 52,-4 48,-2", tailOrigin: "100% 0%",
      },
      walk: {
        h: walkH,
        shapes: [ell(0, -46, 38 * fat, 19 * (fat > 1 ? 1.08 : 1))], headShapes: [walkH.shape, ...ears(walkH)],
        box: [-40 * fat, -66, 40 * fat, -27], stripes: "v", chest: [30 * fat, -40, 11, 13], belly: [0, -31, 27 * fat, 7],
        paws: [], low: -36,
        legs: [[16 * fat, "b", 1], [-30 * fat, "a", 1], [24 * fat, "a", 0], [-22 * fat, "b", 0]],
        tail: long ? "M-36,-52 C-58,-60 -62,-88 -49,-102" : "M-36,-54 C-44,-60 -46,-66 -42,-70", tailOrigin: "100% 100%",
      },
    };
  }

  function overlay(t, p, c, rnd) {
    const [x0, y0, x1, y1] = p.box, w = x1 - x0, hgt = y1 - y0, h = p.h;
    const white = (r, k = 1) => (r ? ell(r[0], r[1], r[2] * k, r[3] * k, { fill: WHITE }) : "");
    let s = "";
    switch (t.pattern) {
      case "tabby":
        if (p.stripes === "h") for (let y = y1 - 12; y > y0 + 8; y -= 11) s += path(`M${r2(x0)},${r2(y)} q${r2(w / 2)},-7 ${r2(w)},0`, { fill: "none", stroke: c.stripe, "stroke-width": 4.5, opacity: 0.75 });
        else for (let x = x0 + 10; x < x1 - 6; x += 12) s += path(`M${r2(x)},${r2(y0)} l3,${r2(hgt)}`, { stroke: c.stripe, "stroke-width": 5, opacity: 0.7 });
        if (h) for (const dx of [-6, 0, 6]) s += path(`M${r2(h.cx + dx * h.k)},${r2(h.cy - 23 * h.k)} l0,${r2(10 * h.k)}`, { stroke: c.stripe, "stroke-width": r2(2.6 * h.k), opacity: 0.8 });
        break;
      case "spotted":
        for (let i = 0; i < 11; i++) s += ell(x0 + 6 + rnd() * (w - 12), y0 + 6 + rnd() * (hgt - 12), 3 + rnd() * 2.5, 2.4 + rnd() * 2, { fill: c.stripe, opacity: 0.75 });
        break;
      case "calico": case "tortie": {
        const n = t.pattern === "calico" ? 5 : 9;
        for (let i = 0; i < n; i++) {
          const big = t.pattern === "calico" ? 1.4 : 1;
          s += ell(x0 + rnd() * w, y0 + rnd() * hgt, (9 + rnd() * 10) * big, (7 + rnd() * 8) * big, { fill: i % 2 ? c.b : c.a, transform: `rotate(${Math.round(rnd() * 60 - 30)} ${r2(x0 + w / 2)} ${r2(y0 + hgt / 2)})` });
        }
        if (h) s += ell(h.cx + (rnd() < 0.5 ? -12 : 12) * h.k, h.cy - 8 * h.k, 14 * h.k, 12 * h.k, { fill: rnd() < 0.5 ? c.a : c.b });
        if (t.pattern === "calico") s += white(p.chest) + (h ? white(h.muzzle) : "");
        break;
      }
      case "tuxedo":
        s += white(p.chest) + white(p.belly) + (h ? white(h.muzzle) : "") + p.paws.map((r) => white(r)).join("");
        break;
      case "bicolour":
        s += el("rect", { x: x0 - 10, y: p.low, width: w + 20, height: 40, fill: WHITE }) + white(p.chest, 1.4) + white(p.belly, 1.2)
          + (h ? white(h.muzzle, 1.15) + poly(h.blaze, { fill: WHITE }) : "") + p.paws.map((r) => white(r)).join("");
        break;
      case "point":
        if (h) s += ell(...h.mask, { fill: c.points, opacity: 0.92 }) + poly(h.earL, { fill: c.points }) + poly(h.earR, { fill: c.points });
        if (p.sleepHead) s += ell(p.sleepHead.cx, p.sleepHead.cy + 3, 15, 12, { fill: c.points, opacity: 0.9 });
        s += p.paws.map((r) => ell(r[0], r[1], r[2] + 1, r[3] + 1, { fill: c.points })).join("");
        break;
      case "van":  // white, with colour on the head and the tail
        if (h) s += ell(h.cx - 13 * h.k, h.cy - 14 * h.k, 13 * h.k, 10 * h.k, { fill: c.a }) + ell(h.cx + 13 * h.k, h.cy - 14 * h.k, 13 * h.k, 10 * h.k, { fill: c.a });
        if (p.sleepHead) s += ell(p.sleepHead.cx, p.sleepHead.cy - 8, 16, 9, { fill: c.a });
        s += ell(x0 + w * (p.stripes === "h" ? 0.75 : 0.15), y0 + hgt * 0.4, 7, 5, { fill: c.a, opacity: 0.9 });
        break;
      case "rosette":  // leopard spots: a dark ring round a warmer middle
        for (let i = 0; i < 10; i++) {
          const x = x0 + 7 + rnd() * (w - 14), y = y0 + 7 + rnd() * (hgt - 14), r = 3.6 + rnd() * 2.4;
          s += ell(x, y, r + 1.6, r * 0.8 + 1.4, { fill: c.stripe, opacity: 0.8 }) + ell(x, y, r * 0.7, r * 0.55, { fill: c.ring });
        }
        if (h) for (const dx of [-7, 7]) s += ell(h.cx + dx * h.k, h.cy - 17 * h.k, 2.4 * h.k, 1.8 * h.k, { fill: c.stripe, opacity: 0.8 });
        break;
      case "bare":  // a Sphynx: no fur, a wrinkly forehead
        if (h) s += path(`M${r2(h.cx - 12 * h.k)},${r2(h.cy - 15 * h.k)} q${r2(12 * h.k)},${r2(-5 * h.k)} ${r2(24 * h.k)},0 M${r2(h.cx - 9 * h.k)},${r2(h.cy - 19.5 * h.k)} q${r2(9 * h.k)},${r2(-4 * h.k)} ${r2(18 * h.k)},0`,
          { fill: "none", stroke: c.wrinkle, "stroke-width": r2(1.8 * h.k), "stroke-linecap": "round" });
        if (p.chest) s += path(`M${r2(p.chest[0] - 9)},${r2(p.chest[1] - 6)} q9,4 18,0`, { fill: "none", stroke: c.wrinkle, "stroke-width": 1.2, opacity: 0.6 });
        break;
      case "stars":  // a cat made of night sky
        for (let i = 0; i < 14; i++) {
          const x = x0 + 4 + rnd() * (w - 8), y = y0 + 4 + rnd() * (hgt - 8);
          s += el("circle", { cx: r2(x), cy: r2(y), r: r2(0.7 + rnd() * 1.3), fill: rnd() < 0.3 ? "#ffe9a3" : "#ffffff", class: "twinkle" });
        }
        if (h) s += el("circle", { cx: r2(h.cx + 8 * h.k), cy: r2(h.cy - 15 * h.k), r: r2(1.4 * h.k), fill: "#ffe9a3" });
        break;
      case "smoke":
        if (p.chest) s += ell(...p.chest, { fill: c.under, opacity: 0.7 });
        if (p.belly) s += ell(...p.belly, { fill: c.under, opacity: 0.5 });
        break;
    }
    // soft light from above
    s += el("rect", { x: r2(x0 - 30), y: r2(y0 - 60), width: r2(w + 60), height: r2(hgt + 70), fill: "url(#cat-shade)" });
    return s;
  }

  function tailColor(t, c) {
    if (t.pattern === "point") return c.points;
    if (t.pattern === "calico") return c.a;
    if (t.pattern === "tortie") return c.a;
    if (t.pattern === "van") return c.a;
    return c.fill;
  }

  function legsSVG(p, t, c) {
    const sock = ["tuxedo", "bicolour"].includes(t.pattern) ? WHITE : t.pattern === "point" ? c.points : null;
    const legCol = t.pattern === "calico" ? WHITE : c.fill;
    return p.legs.map(([x, phase, far]) => {
      const col = far ? dark(legCol, 0.12) : legCol;
      return `<g class="leg ${phase}${far ? " far" : ""}">` + el("rect", { x: r2(x - 4.5), y: -44, width: 9, height: 44, rx: 4.5, fill: col, stroke: c.line, "stroke-width": 1.2 })
        + (sock ? el("rect", { x: r2(x - 4.5), y: -12, width: 9, height: 12, rx: 4.5, fill: far ? dark(sock, 0.1) : sock }) : "") + `</g>`;
    }).join("");
  }

  // The whole cat. uid must be unique on the page (the same cat can be drawn twice).
  function svg(t, uid) {
    const c = palette(t), all = poses(t), long = t.fur === "long";
    const rnd = seeded(t.id || uid);
    const R = seeded((t.id || uid) + "pace");
    const pace = (lo, hi) => (lo + R() * (hi - lo)).toFixed(2) + "s";
    const style = `--breathe:${pace(2.6, 3.8)};--blink:${pace(3.5, 7)};--blink-d:-${pace(0, 5)};--swish:${pace(1.8, 3.2)};--twitch:${pace(5, 11)};--twitch-d:-${pace(0, 8)}`;
    let out = `<g class="cat${long ? " long" : ""}" data-pose="sit" style="${style}">` + ell(0, 0, 36, 6, { class: "shadow", fill: "#00000033" });
    for (const [name, p] of Object.entries(all)) {
      const cid = `cc-${uid}-${name}`;
      const tailW = long ? 15 : 9;
      const tail = `<g class="tail" style="transform-origin:${p.tailOrigin}">` + path(p.tail, { fill: "none", stroke: c.line, "stroke-width": tailW + 2.4, "stroke-linecap": "round" })
        + path(p.tail, { fill: "none", stroke: tailColor(t, c), "stroke-width": tailW, "stroke-linecap": "round" })
        + (t.pattern === "tabby" ? path(p.tail, { fill: "none", stroke: c.stripe, "stroke-width": tailW, "stroke-dasharray": "5 7", opacity: 0.75 }) : "") + `</g>`;
      out += `<g class="pose p-${name}"><g class="body">`;
      if (name === "walk") out += `<g class="legs-far">${legsSVG({ legs: p.legs.filter((l) => l[2]) }, t, c)}</g>`;
      out += tail;
      // The coat: outline, fur and pattern. The head is drawn the same way inside its own group, so when it moves
      // (eating, grooming) the face moves with it.
      const coat = overlay(t, p, c, rnd);
      const fur = (shapes, id) => `<clipPath id="${id}">${shapes.join("")}</clipPath>`
        + (long ? `<g fill="${c.fill}" stroke="${c.fill}" stroke-width="10" stroke-linejoin="round" stroke-dasharray="0.1 5.5" stroke-linecap="round">${shapes.join("")}</g>` : "")
        + `<g fill="${c.fill}" stroke="${c.line}" stroke-width="${long ? 5 : 1.6}" stroke-linejoin="round"${long ? ` stroke-opacity="0.25"` : ""}>${shapes.join("")}</g>`
        + `<g clip-path="url(#${id})">${coat}</g>`;
      out += fur(p.shapes, cid);
      if (name === "walk") out += `<g class="legs-near">${legsSVG({ legs: p.legs.filter((l) => !l[2]) }, t, c)}</g>`;
      const onHead = (t.wear && t.wear.head) || t.hat, onNeck = t.wear && t.wear.neck;
      const tufts = (h) => t.ears !== "tufts" ? "" : [h.earL, h.earR].map((e, i) => `<g class="tuft">`
        + path(`M${r2(e[1][0])},${r2(e[1][1] + 2)} l${r2((i ? 3 : -3) * h.k)},${r2(-11 * h.k)}`, { stroke: dark(c.fill, 0.55), "stroke-width": r2(3.4 * h.k), "stroke-linecap": "round" }) + `</g>`).join("");
      if (p.h) out += `<g class="head">` + fur(p.headShapes, cid + "-h") + tufts(p.h) + poly(p.h.innerL, { class: "ear ear-l", fill: c.inner }) + poly(p.h.innerR, { class: "ear ear-r", fill: c.inner }) + face(p.h, c, false)
        + (onNeck ? neck(onNeck, p.h.cx, p.h.cy, p.h.k) : "") + (onHead ? hat(onHead, p.h.cx, p.h.cy, p.h.k) : "") + `</g>`;
      if (p.sleepHead) out += face({ cx: p.sleepHead.cx, cy: p.sleepHead.cy, k: 0.8 }, c, true) + (onHead ? hat(onHead, p.sleepHead.cx, p.sleepHead.cy, 0.8, -14) : "")
        + `<g class="zzz"><text x="-30" y="-52">z</text><text x="-22" y="-64">z</text><text x="-12" y="-78">Z</text></g>`;
      if (p.extra) out += p.extra.replace('class="paw-fill"', `fill="${t.pattern === "tuxedo" || t.pattern === "bicolour" ? WHITE : t.pattern === "point" ? c.points : c.fill}" stroke="${c.line}" stroke-width="1.2"`);
      out += `</g></g>`;
    }
    return out + `<g class="fx"></g></g>`;
  }

  // A cat on its own, for cards and dialogs.
  let n = 0;
  function standalone(t, pose = "sit", size = 120) {
    const uid = `s${++n}`;
    const s = t.build === "kitten" ? 0.8 : t.build === "big" ? 1.08 : 1;
    return `<svg class="cat-solo" viewBox="-70 -135 140 145" width="${size}" height="${Math.round(size * 145 / 140)}">${DEFS}`
      + `<g transform="scale(${s})">${svg(t, uid).replace('data-pose="sit"', `data-pose="${pose}"`)}</g></svg>`;
  }
  const DEFS = `<defs><linearGradient id="cat-shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".16"/>`
    + `<stop offset=".55" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".14"/></linearGradient></defs>`;

  return { svg, standalone, DEFS, COATS };
})();
