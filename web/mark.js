// サーバーにも控える記録の名前と、中身が同じかを見る印。端末（keep.js）とサーバー（server/paper.js）が同じものを使う。収支（wallet）は、本人の決定で入れない
export const KEPT = ["fans", "quiz", "duel", "tune", "ledger", "looks"], MOST = 200000; // MOST は1つの記録の文字数
export const markOf = (text) => { if (!text) return ""; let h = 2166136261; for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619); return `${text.length}-${(h >>> 0).toString(36)}`; };
