// 画像を1枚作って、共有するか保存する。画像は端末の中で作り、どこにも送らない。
// 公開先。move.js にも同じ値があるが、あちらは読み込むだけで引っ越しの処理が動くので、ここから使わない
export const HOME = "https://kaidoki-keiba.pages.dev";
const FONT = '"Hiragino Sans","Noto Sans JP",sans-serif', BRAND = 92;
export async function sheet(w, h, draw) { // 生成り色の地に、下の帯へアプリの名前とURLを入れた1枚
  await Promise.all([document.fonts.load('600 40px Head', "買いどき競馬"), document.fonts.load("600 40px Num", "0")]).catch(() => {}); const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d");
  g.fillStyle = "#f0eee6"; g.fillRect(0, 0, w, h); g.textBaseline = "alphabetic";
  const text = (s, x, y, { size = 32, color = "#141413", head = false, num = false, weight = 400, align = "left", most } = {}) => { g.fillStyle = color; g.textAlign = align; g.font = head ? `600 ${size}px Head,"Hiragino Mincho ProN",serif` : num ? `600 ${size}px Num,${FONT}` : `${weight} ${size}px ${FONT}`; g.fillText(s, x, y, most); return g.measureText(s).width; };
  await draw(g, text); g.fillStyle = "#e3e0d5"; g.fillRect(0, h - BRAND, w, BRAND); text("買いどき競馬", 56, h - 34, { size: 32, head: true, color: "#a84b2b" }); text(HOME.replace("https://", ""), w - 56, h - 34, { size: 26, color: "#65645d", align: "right" }); return c;
}
// 共有の画面が使える端末では開き、使えなければ画像を保存する。戻り値は、した事の説明
export async function send(canvas, name, text = "", path = "") {
  const blob = await new Promise((ok) => canvas.toBlob(ok, "image/png")), file = new File([blob], `${name}.png`, { type: "image/png" }), body = text.includes(HOME) ? text : `${text}\n${HOME}/${path}`;
  if (matchMedia("(pointer:coarse)").matches && navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], text: body }); return "共有しました。"; } catch (e) { if (e.name === "AbortError") return ""; } }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); return "画像を保存しました。";
}
