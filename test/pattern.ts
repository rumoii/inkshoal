export function pattern(cols = 12, rows = 8) {
  const w = cols * 2;
  const h = rows * 2;
  const lum = new Uint8Array(w * h), mask = new Uint8Array(w * h);
  const hl = new Uint8Array(w * h);
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      if (Math.floor(x / 2) === Math.floor(y / 2)) {
        lum[y * w + x] = 40 + y * 10;
        mask[y * w + x] = 255;
        hl[y * w + x] = x > w / 3 ? 255 : 0;
      }
    }
  }
  return {
    inkshoal: 1,
    seed: 7,
    grid: { cols, rows },
    field: { w, h, lum: Buffer.from(lum).toString('base64'), mask: Buffer.from(mask).toString('base64'),
      hl: Buffer.from(hl).toString('base64') },
    skin: { kind: 'dots', thr: 0.015, dotScale: 1, alphaCurve: 0.7 },
    palette: {
      dark: { bg: '#17151c', ink: '#ece6f5', hl: '#b49cff' },
      paper: { bg: '#ece8df', ink: '#1d1a24', hl: '#6b45d6' },
    },
    theme: 'dark',
  };
}
