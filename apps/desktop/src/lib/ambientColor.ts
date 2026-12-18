// Select the strongest hue cluster instead of averaging complementary colors into gray.
export function dominantColor(data: Uint8ClampedArray) {
  const bins = Array.from({ length: 12 }, () => ({ score: 0, r: 0, g: 0, b: 0 }));
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i],
      g = data[i + 1],
      b = data[i + 2];
    const hi = Math.max(r, g, b),
      lo = Math.min(r, g, b),
      chroma = hi - lo;
    if (data[i + 3] < 128 || hi < 32 || chroma < 22) continue;
    const hue =
      hi === r ? (g - b) / chroma : hi === g ? 2 + (b - r) / chroma : 4 + (r - g) / chroma;
    const bin = bins[(Math.round(hue * 2) + 12) % 12];
    const weight = chroma * Math.sqrt(hi);
    bin.score += weight;
    bin.r += r * weight;
    bin.g += g * weight;
    bin.b += b * weight;
  }
  const top = bins.reduce((a, b) => (a.score > b.score ? a : b));
  if (!top.score) return 'var(--color-accent)';
  const scale = 236 / Math.max(top.r, top.g, top.b);
  return `rgb(${Math.round(top.r * scale)} ${Math.round(top.g * scale)} ${Math.round(top.b * scale)})`;
}
