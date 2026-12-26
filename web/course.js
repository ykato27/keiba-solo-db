// 競馬場の形。1周と直線の長さ・回りは、JRAが公表しているAコースの値（m）。坂とコーナーの細かい形は省いている。
const PLACE = {
  東京: { left: true, 芝: [2083, 525.9], ダート: [1899, 501.6] }, 中山: { 芝: [1667, 310], 外: [1840, 310, [1200, 1600, 2200]], ダート: [1493, 308] },
  京都: { 芝: [1783, 328.4], 外: [1894, 403.7, [1800, 2200, 2400, 3000, 3200]], ダート: [1608, 329.1] }, 阪神: { 芝: [1689, 356.5], 外: [2089, 473.6, [1600, 1800, 2400, 2600]], ダート: [1518, 352.7] },
  中京: { left: true, 芝: [1706, 412.5], ダート: [1530, 410.7] }, 新潟: { left: true, 芝: [1623, 358.7], 外: [2223, 658.7, [1600, 1800, 2000]], ダート: [1472.5, 353.9] },
  福島: { 芝: [1600, 292], ダート: [1445, 295.7] }, 小倉: { 芝: [1615, 293], ダート: [1445, 291.3] }, 札幌: { 芝: [1641, 266.1], ダート: [1487, 264.3] }, 函館: { 芝: [1627, 262.1], ダート: [1476, 260.3] },
};
export function path({ course, surface, distance }) {
  const c = PLACE[course] || PLACE.中山, dash = course === "新潟" && surface === "芝" && distance === 1000, [lap, straight] = dash ? [3300, 1080] : surface === "芝" && c.外?.[2].includes(distance) ? c.外 : c[surface];
  const after = 78, S = straight + after, R = (lap - 2 * S) / (2 * Math.PI), A = Math.PI * R, side = c.left ? 1 : -1;
  // q はゴールからの道のり（手前が負）、y は内ラチからの幅。x・z と進む向きを返す
  const at = (q, y = 0) => {
    let u = (((q + straight) % lap) + lap) % lap, x, z, a, bend = 0;
    if (u < S) { x = u - straight; z = 0; a = 0; } else if (u < S + A) { a = (u - S) / R; x = after + R * Math.sin(a); z = -R + R * Math.cos(a); bend = 1; } else if (u < 2 * S + A) { x = after - (u - S - A); z = -2 * R; a = Math.PI; } else { a = Math.PI + (u - 2 * S - A) / R; x = -straight + R * Math.sin(a); z = -R + R * Math.cos(a); bend = 1; }
    x += y * Math.sin(a); z += y * Math.cos(a); return { x: side * x, z, yaw: side > 0 ? a : Math.PI - a, bend };
  };
  return { lap, straight, after, R, side, left: side > 0, dash, at, width: surface === "芝" ? 24 : 20 };
}
