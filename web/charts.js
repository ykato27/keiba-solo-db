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
  node.addEventListener("pointermove", ({ clientX: x, clientY: y }) => {
    tip ??= document.body.appendChild(Object.assign(document.createElement("div"), { className: "tip" }));
    tip.textContent = text;
    tip.hidden = false;
    tip.style.left = `${Math.min(x + 12, innerWidth - 230)}px`;
    tip.style.top = `${Math.max(8, y - 44)}px`;
  });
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
