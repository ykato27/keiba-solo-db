// ZIPの中の1つのファイルを文字にする。地方競馬の当日オッズ（1日分で数百KB）を読むための、最小限の読み取り。
export async function unzip(bytes, want) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); let end = bytes.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--; if (end < 0) throw new Error("ZIPではない");
  let at = v.getUint32(end + 16, true); const names = new TextDecoder();
  for (let n = v.getUint16(end + 10, true); n--;) { // 目次を順に見る
    if (v.getUint32(at, true) !== 0x02014b50) throw new Error("ZIPの目次が壊れている");
    const how = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), nameLen = v.getUint16(at + 28, true), head = v.getUint32(at + 42, true), name = names.decode(bytes.subarray(at + 46, at + 46 + nameLen));
    if (want(name)) {
      const from = head + 30 + v.getUint16(head + 26, true) + v.getUint16(head + 28, true), body = bytes.subarray(from, from + size);
      if (how === 0) return names.decode(body); if (how !== 8) throw new Error("知らない圧縮の形");
      return new Response(new Blob([body]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
    }
    at += 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  throw new Error("目当てのファイルがない");
}
