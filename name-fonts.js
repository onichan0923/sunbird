// Original name-style TTFs from the Android 356200 base APK, before Discord
// moved them to on-demand Play delivery. Offsets address the deflated bytes.
const start = 4057762, end = 7752154;
const digest = "5a92fdee5d9760be492eae0d78d60535665d5e762c916492b6ea2e531e3c6354";
const fonts = [
  ["8Bit-Normal", 0, 12203],
  ["Headbang-Normal", 353867, 62732],
  ["Jellybean-Normal", 416662, 18282],
  ["Journal-Bold", 435003, 190874],
  ["Mainframe-Bold", 625938, 10072],
  ["Medieval-Normal", 636072, 7478],
  ["Modern-Medium", 643610, 28028],
  ["MonkeyBars-Bold", 671700, 376777],
  ["Pricedown-Bold", 3433132, 35469],
  ["Sakura-Normal", 3468661, 31528],
  ["Tempo-SemiBold", 3627845, 40923],
  ["Vampyre-Normal", 3668829, 25563],
];

async function readRange(response) {
  if (!response.ok || !response.body) throw new Error("HTTP " + response.status);
  // The APK proxy may return 200 even when a byte range was requested.
  const bytes = new Uint8Array(end - start);
  const reader = response.body.getReader();
  let position = response.status === 206 ? start : 0;
  try {
    while (position < end) {
      const { value, done } = await reader.read();
      if (done) throw new Error("字體來源不完整。");
      const from = Math.max(position, start), to = Math.min(position + value.length, end);
      if (to > from) bytes.set(value.subarray(from - position, to - position), from - start);
      position += value.length;
    }
  } finally {
    await reader.cancel();
  }
  return bytes;
}

async function verified(bytes) {
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    value => value.toString(16).padStart(2, "0")).join("");
  if (hash !== digest) throw new Error("字體來源與 Discord 356200 原版 APK 不符。");
  return bytes;
}

export async function addNameFonts(build, sources, local) {
  let bytes;
  if (local) {
    bytes = await verified(new Uint8Array(await local.slice(start, end).arrayBuffer()));
  } else {
    for (const url of sources) {
      try {
        const response = await fetch(url, { headers: { Range: `bytes=${start}-${end - 1}` }, credentials: "omit" });
        bytes = await verified(await readRange(response));
        break;
      } catch { /* Try the next public APK source. */ }
    }
    if (!bytes) throw new Error("無法下載原版名稱字體。請在本機 APK 模式選取 356200 字體來源檔。");
  }
  for (const [name, offset, length] of fonts) {
    const compressed = new Blob([bytes.subarray(offset, offset + length)]);
    const stream = compressed.stream().pipeThrough(new DecompressionStream("deflate-raw"));
    build.addNameFont(name, new Uint8Array(await new Response(stream).arrayBuffer()));
  }
}
