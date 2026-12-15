/* Share card: the live frame plus a caption band, so an exported PNG carries its
   own recipe (seed, sliders, stats) instead of being a naked sphere. */

const FONT = '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
const MONO = 'ui-monospace, "SF Mono", "JetBrains Mono", Menlo, Consolas, monospace';

function spaced(ctx, text, x, y, gap, align) {
  const chars = [...text];
  if (!gap) { ctx.fillText(text, x, y); return; }
  let total = 0;
  for (const ch of chars) total += ctx.measureText(ch).width;
  total += gap * (chars.length - 1);
  let cx = align === 'right' ? x - total : x;
  for (const ch of chars) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + gap;
  }
  return total;
}

export function composeCard(img, spec) {
  const W = img.width;
  // A tall frame leaves a lot of empty sky around the world; keep the card close
  // to a poster shape by trimming the frame vertically, centred on the world.
  const maxH = Math.round(W * (spec.maxAspect || 1.15));
  const sh = Math.min(img.height, maxH);
  const sy = Math.round((img.height - sh) * 0.5);
  const H = sh;
  const band = Math.round(W * 0.25);
  const pad = Math.round(W * 0.052);

  const out = document.createElement('canvas');
  out.width = W;
  out.height = H + band;
  const ctx = out.getContext('2d');

  ctx.fillStyle = '#05070d';
  ctx.fillRect(0, 0, W, H + band);
  ctx.drawImage(img, 0, sy, W, sh, 0, 0, W, sh);

  // melt the bottom of the frame into the band so there is no hard seam
  const fade = Math.round(H * 0.12);
  const grad = ctx.createLinearGradient(0, H - fade, 0, H);
  grad.addColorStop(0, 'rgba(5,7,13,0)');
  grad.addColorStop(1, 'rgba(5,7,13,1)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, H - fade, W, fade);

  ctx.textBaseline = 'alphabetic';

  // row 1 — wordmark, world type
  const y1 = H + band * 0.20;
  const dotR = Math.max(2, W * 0.0055);
  ctx.beginPath();
  ctx.arc(pad + dotR, y1 - W * 0.0075, dotR, 0, Math.PI * 2);
  ctx.fillStyle = '#7cc9ff';
  ctx.fill();

  ctx.fillStyle = '#eaf0f8';
  ctx.font = `600 ${Math.round(W * 0.0195)}px ${FONT}`;
  spaced(ctx, 'PLANET FORGE', pad + dotR * 3.6, y1, W * 0.0055, 'left');

  ctx.fillStyle = '#8b9bb4';
  ctx.font = `500 ${Math.round(W * 0.0165)}px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText(spec.type, W - pad, y1);
  ctx.textAlign = 'left';

  // row 2 — the seed, and what the world is made of
  const y2 = H + band * 0.47;
  ctx.fillStyle = '#eaf0f8';
  ctx.font = `600 ${Math.round(W * 0.0345)}px ${MONO}`;
  ctx.fillText(spec.seed, pad, y2);

  ctx.fillStyle = '#9fb0c7';
  ctx.font = `500 ${Math.round(W * 0.0168)}px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText(spec.stats, W - pad, y2);
  ctx.textAlign = 'left';

  // row 3 — the sliders that made it
  const y3 = H + band * 0.70;
  ctx.fillStyle = '#7d8ba3';
  ctx.font = `500 ${Math.round(W * 0.0155)}px ${FONT}`;
  ctx.fillText(spec.params, pad, y3, W - pad * 2);

  // row 4 — where to forge your own
  const y4 = H + band * 0.88;
  ctx.fillStyle = '#5f6d85';
  ctx.font = `500 ${Math.round(W * 0.0136)}px ${MONO}`;
  ctx.fillText(spec.url, pad, y4);

  ctx.textAlign = 'right';
  ctx.fillText(spec.tagline || '', W - pad, y4);
  ctx.textAlign = 'left';

  return out;
}