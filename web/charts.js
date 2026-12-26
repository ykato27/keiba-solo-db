// 依存なしの小さなグラフ。値は必ず表か直接の数字でも読めるようにする。
const NS = "http://www.w3.org/2000/svg";
const el = (name, attrs = {}, text) => {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (text != null) n.textContent = text;
  return n;
};
const pct = (v, d = 0) => `${(v * 100).toFixed(d)}%`;
let tip;
function hover(node, text) {
  const show = (x, y) => {
    tip ??= document.body.appendChild(Object.assign(document.createElement("div"), { className: "tip" }));
    tip.textContent = typeof text === "function" ? text(x) : text;
    tip.hidden = false;
    tip.style.left = `${Math.min(x + 12, innerWidth - 230)}px`;
    tip.style.top = `${Math.max(8, y - 44)}px`;
  };
  node.addEventListener("pointermove", (e) => show(e.clientX, e.clientY));
  node.addEventListener("pointerleave", () => { if (tip) tip.hidden = true; });
}
const canvas = (box, h, label) => {
  const w = Math.max(300, box.clientWidth);
  const svg = el("svg", { class: "chart", viewBox: `0 0 ${w} ${h}`, role: "img", "aria-label": label });
  box.replaceChildren(svg);
  return [svg, w];
};

// rows は { head } の見出し行か、{ name, roi, ci, own } の値の行
export function forest(box, rows) {
  const wide = box.clientWidth >= 520, rowH = wide ? 32 : 46, headH = 40, left = wide ? 216 : 0, H = rows.reduce((h, r) => h + (r.head ? headH : rowH), 0), [svg, w] = canvas(box, H + 26, "買い方ごとの回収率と95%の範囲");
  const vals = rows.filter((r) => !r.head), lo = Math.min(0.6, ...vals.map((r) => r.ci[0])), hi = Math.max(1.1, ...vals.map((r) => r.ci[1]));
  const x = (v) => left + 6 + ((v - lo) / (hi - lo)) * (w - left - 72);
  svg.append(el("line", { x1: x(1), x2: x(1), y1: rows[0].head ? headH : 0, y2: H, stroke: "var(--ink)", "stroke-width": 1 }),
    el("text", { x: x(1), y: H + 18, "text-anchor": "middle" }, "100%（損得なし）"));
  let top = 0;
  for (const r of rows) {
    if (r.head) { const t = el("text", { x: 0, y: top + 26 }, r.head); t.setAttribute("class", "h"); svg.append(t); top += headH; continue; }
    const y = top + (wide ? rowH / 2 : 32), color = r.own ? "var(--accent)" : "var(--mark)", name = el("text", { x: 0, y: wide ? y + 5 : y - 14 }, r.name), value = el("text", { x: w, y: y + 6, "text-anchor": "end" }, pct(r.roi, 1)), hit = el("rect", { x: 0, y: top, width: w, height: rowH, fill: "transparent" });
    name.setAttribute("class", "k"); value.setAttribute("class", "v");
    svg.append(name, el("line", { x1: x(r.ci[0]), x2: x(r.ci[1]), y1: y, y2: y, stroke: color, "stroke-width": 2 }), el("circle", { cx: x(r.roi), cy: y, r: 5, fill: color }), value, hit);
    hover(hit, `${r.name}: ${pct(r.roi, 1)}（${pct(r.ci[0], 0)}〜${pct(r.ci[1], 0)}）`);
    top += rowH;
  }
}

export function line(box, data, format) {
  const h = 240, [svg, w] = canvas(box, h, "累計の収支"), left = 8, right = w - 8;
  const ys = data.map((d) => d[1]), lo = Math.min(0, ...ys), hi = Math.max(0, ...ys), span = hi - lo || 1;
  const x = (i) => left + (i / Math.max(1, data.length - 1)) * (right - left), y = (v) => 22 + ((hi - v) / span) * (h - 56);
  svg.append(el("line", { x1: left, x2: right, y1: y(0), y2: y(0), stroke: "var(--ink)", "stroke-width": 1 }), el("text", { x: left, y: y(0) - 5 }, "±0円"),
    el("path", { d: data.map((d, i) => `${i ? "L" : "M"}${x(i)} ${y(d[1])}`).join(""), fill: "none", stroke: "var(--accent)", "stroke-width": 2, "stroke-linejoin": "round" }),
    el("text", { x: left, y: h - 8 }, data[0][0]), el("text", { x: right, y: h - 8, "text-anchor": "end" }, data.at(-1)[0]));
  const last = el("text", { x: right, y: Math.max(14, y(ys.at(-1)) - 10), "text-anchor": "end" }, format(ys.at(-1)));
  last.setAttribute("class", "v");
  const cross = el("line", { y1: 14, y2: h - 26, stroke: "var(--sub)", "stroke-width": 1, visibility: "hidden" });
  const hit = el("rect", { x: 0, y: 0, width: w, height: h, fill: "transparent" });
  svg.append(last, cross, hit);
  hover(hit, (px) => {
    const b = svg.getBoundingClientRect(), i = Math.max(0, Math.min(data.length - 1, Math.round((((px - b.left) / b.width) * w - left) / (right - left) * (data.length - 1))));
    cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("visibility", "visible");
    return `${data[i][0]}: ${format(data[i][1])}`;
  });
  hit.addEventListener("pointerleave", () => cross.setAttribute("visibility", "hidden"));
}

export function scatter(box, rows) {
  const size = Math.min(420, Math.max(300, box.clientWidth)), [svg] = canvas(box, size, "予測した勝率と実際の勝率");
  svg.setAttribute("viewBox", `0 0 ${size} ${size}`); svg.style.maxWidth = `${size}px`;
  const top = Math.max(...rows.map((r) => Math.max(r.pred, r.real))) * 1.08, s = (v) => (v / top) * (size - 60), X = (v) => 46 + s(v), Y = (v) => size - 36 - s(v);
  for (let v = 0; v <= top; v += 0.2) svg.append(el("line", { x1: X(0), x2: X(top), y1: Y(v), y2: Y(v), stroke: "var(--grid)" }), el("text", { x: 40, y: Y(v) + 4, "text-anchor": "end" }, pct(v)), el("text", { x: X(v), y: size - 18, "text-anchor": "middle" }, pct(v)));
  svg.append(el("line", { x1: X(0), y1: Y(0), x2: X(top), y2: Y(top), stroke: "var(--sub)", "stroke-dasharray": "4 3" }), el("text", { x: X(top), y: size - 3, "text-anchor": "end" }, "予測した勝率"), el("text", { x: 4, y: 12 }, "実際の勝率"));
  for (const r of rows) {
    const c = el("circle", { cx: X(r.pred), cy: Y(r.real), r: 5.5, fill: "var(--accent)", stroke: "var(--ground)", "stroke-width": 2 }), hit = el("circle", { cx: X(r.pred), cy: Y(r.real), r: 14, fill: "transparent" });
    svg.append(c, hit); hover(hit, `予測${pct(r.pred, 1)} → 実際${pct(r.real, 1)}（${r.n.toLocaleString()}頭）`);
  }
}

export function columns(box, rows) {
  const rowH = 28, [svg, w] = canvas(box, rows.length * rowH + 26, "オッズ帯ごとの回収率"), left = 92, max = Math.max(1.05, ...rows.map((r) => r.roi));
  const x = (v) => left + (v / max) * (w - left - 56);
  rows.forEach((r, i) => {
    const y = i * rowH + 4, name = r.to >= 1000 ? `${r.from}倍以上` : `${r.from}〜${r.to}倍`;
    const width = Math.max(1, x(r.roi) - left), hit = el("rect", { x: 0, y, width: w, height: rowH, fill: "transparent" });
    const value = el("text", { x: x(r.roi) + 6, y: y + 15 }, pct(r.roi)); value.setAttribute("class", "v");
    svg.append(el("text", { x: left - 8, y: y + 15, "text-anchor": "end" }, name),
      el("path", { d: `M${left} ${y + 2}h${Math.max(0, width - 4)}q4 0 4 4v10q0 4 -4 4h-${Math.max(0, width - 4)}z`, fill: "var(--accent)" }), value, hit);
    hover(hit, `${name}: 回収率${pct(r.roi, 1)}（${r.n.toLocaleString()}頭）`);
  });
  const end = rows.length * rowH + 2;
  svg.append(el("line", { x1: x(1), x2: x(1), y1: 0, y2: end, stroke: "var(--ink)", "stroke-dasharray": "4 3" }), el("text", { x: x(1), y: end + 16, "text-anchor": "middle" }, "100%"));
}
