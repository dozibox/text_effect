/**
 * flash.js
 * 플래시 탭 — 글자별 깜빡임 등장 (CSS @keyframes flash 재현)
 *
 * keyframes: 0%/50%/100% opacity=1, 25%/75% opacity=0
 * 글자마다 stagger 지연 후 forwards(최종 1 유지)
 */

function buildFlashFont(p) {
  return [
    p.italic ? 'italic' : '',
    p.bold ? 'bold' : '',
    `${p.size}px`,
    p.font,
  ].filter(Boolean).join(' ');
}

function getFlashParams() {
  const gv = (id) => {
    const el = document.getElementById(id);
    return el ? el.value : '';
  };
  const gc = (id) => {
    const el = document.getElementById(id);
    return el ? el.checked : false;
  };
  return {
    text:        gv('fl-text') || 'WIN',
    font:        resolveFontFamily('fl-font', 'fl-fontCustom'),
    size:        readPt('fl-size', 48),
    letter:      readPt('fl-letter', 0),
    lineHeight:  parseFloat(gv('fl-line')) || 1.6,
    bold:        gc('fl-bold'),
    italic:      gc('fl-italic'),
    align:       gv('fl-align') || 'center',
    valign:      gv('fl-valign') || 'middle',
    useBg:       gc('fl-usebg'),
    bg:          gv('fl-bg') || '#0a0a0a',
    fill:        gv('fl-fill') || '#ffffff',
    glowColor:   gv('fl-glow') || '#ffffff',
    glowBlur:    (() => {
      const v = parseInt(gv('fl-glowblur'), 10);
      return Number.isFinite(v) ? Math.max(0, v) : 16;
    })(),
    flashMs:     Math.max(50, parseInt(gv('fl-flash'), 10) || 1000),
    staggerMs:   Math.max(0, parseInt(gv('fl-stagger'), 10) || 50),
    holdMs:      Math.max(0, parseInt(gv('fl-hold'), 10) || 2500),
    fps:         parseInt(gv('fl-fps'), 10) || 24,
    W:           readCanvasDim('fl-w', 480),
    H:           readCanvasDim('fl-h', 240),
  };
}

function msToFlashFrames(ms, fps) {
  return Math.max(0, Math.round((ms / 1000) * fps));
}

/** CSS flash keyframes 선형 보간 */
function flashOpacityAt(progress) {
  if (progress <= 0) return 0;
  if (progress >= 1) return 1;
  const keys = [
    [0, 1],
    [0.25, 0],
    [0.5, 1],
    [0.75, 0],
    [1, 1],
  ];
  for (let i = 0; i < keys.length - 1; i++) {
    const [t0, a0] = keys[i];
    const [t1, a1] = keys[i + 1];
    if (progress <= t1) {
      const u = (progress - t0) / (t1 - t0);
      return a0 + (a1 - a0) * u;
    }
  }
  return 1;
}

function layoutFlashCharacters(ctx, lines, p, W, H) {
  const lineStep = p.size * p.lineHeight;
  const valignLayout = createValignLayout(ctx, lines, p.size, p.lineHeight);
  const startY = computeValignStartY(p.valign, H, 0, LAYOUT_PAD, valignLayout);

  const chars = [];
  lines.forEach((line, li) => {
    const glyphs = [...line];
    const lineW = measureLineWidth(ctx, line, p.letter);
    let x = computeHalignStartX(p.align, W, lineW);
    const y = startY + li * lineStep;

    glyphs.forEach((ch) => {
      const w = ctx.measureText(ch).width;
      chars.push({ ch, x, y, w });
      x += w + p.letter;
    });
  });
  return chars;
}

function drawFlashBackground(ctx, W, H, p) {
  if (p.useBg) {
    ctx.fillStyle = p.bg;
    ctx.fillRect(0, 0, W, H);
  }
}

function drawFlashChar(ctx, ch, x, y, alpha, p) {
  if (!ch || alpha <= 0.001) return;

  const hasGlow = p.glowBlur > 0;

  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  if (hasGlow) {
    const bloom = 0.45 + 0.55 * alpha;
    const blur = p.glowBlur * bloom;

    ctx.shadowColor = p.glowColor;
    ctx.shadowBlur = blur;
    ctx.fillStyle = p.glowColor;
    ctx.globalAlpha = alpha * 0.55;
    ctx.fillText(ch, x, y);

    ctx.shadowBlur = blur * 0.35;
    ctx.globalAlpha = alpha;
  } else {
    ctx.globalAlpha = alpha;
  }

  ctx.fillStyle = p.fill;
  ctx.fillText(ch, x, y);

  if (hasGlow) {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
  }
  ctx.restore();
}

function drawFlashFrame(p, frameIdx, chars, flashFrames, staggerFrames) {
  const { W, H } = p;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  drawFlashBackground(ctx, W, H, p);
  ctx.font = buildFlashFont(p);
  ctx.letterSpacing = '0px';

  chars.forEach((c, i) => {
    const start = i * staggerFrames;
    let alpha = 0;
    if (frameIdx >= start) {
      if (flashFrames <= 0) {
        alpha = 1;
      } else {
        const local = (frameIdx - start) / flashFrames;
        alpha = flashOpacityAt(local);
      }
    }
    drawFlashChar(ctx, c.ch, c.x, c.y, alpha, p);
  });

  return canvas;
}

function buildFlashFrames() {
  const p = getFlashParams();
  const delay = Math.round(1000 / p.fps);
  const lines = String(p.text).replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');

  const probe = document.createElement('canvas').getContext('2d');
  probe.font = buildFlashFont(p);
  probe.letterSpacing = '0px';
  const chars = layoutFlashCharacters(probe, lines, p, p.W, p.H);

  if (!chars.length) {
    const canvas = document.createElement('canvas');
    canvas.width = p.W;
    canvas.height = p.H;
    drawFlashBackground(canvas.getContext('2d'), p.W, p.H, p);
    return [{ canvas, delay }];
  }

  const flashFrames = Math.max(1, msToFlashFrames(p.flashMs, p.fps));
  const staggerFrames = msToFlashFrames(p.staggerMs, p.fps);
  const holdFrames = msToFlashFrames(p.holdMs, p.fps);
  const lastStart = (chars.length - 1) * staggerFrames;
  const totalFrames = Math.max(1, lastStart + flashFrames + holdFrames);

  const frames = [];
  for (let f = 0; f < totalFrames; f++) {
    frames.push({
      canvas: drawFlashFrame(p, f, chars, flashFrames, staggerFrames),
      delay,
    });
  }
  return frames;
}
