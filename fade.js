/**
 * fade.js
 * 페이드 탭 — 텍스트 전체 슬라이드 인 + 글자별 페이드 인/아웃
 */

function easeSmoothstep(t) {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

function buildFadeFont(p) {
  return [
    p.italic ? 'italic' : '',
    p.bold ? 'bold' : '',
    `${p.size}px`,
    p.font,
  ].filter(Boolean).join(' ');
}

function getFadeParams() {
  const gv = (id) => {
    const el = document.getElementById(id);
    return el ? el.value : '';
  };
  const gc = (id) => {
    const el = document.getElementById(id);
    return el ? el.checked : false;
  };
  return {
    text:          gv('fd-text'),
    font:          resolveFontFamily('fd-font', 'fd-fontCustom'),
    size:          readPt('fd-size', 24),
    letter:        readPt('fd-letter', 0),
    lineHeight:    parseFloat(gv('fd-line')) || 1.6,
    bold:          gc('fd-bold'),
    italic:        gc('fd-italic'),
    align:         gv('fd-align'),
    valign:        gv('fd-valign'),
    useBg:         gc('fd-usebg'),
    bg:            gv('fd-bg'),
    fill:          gv('fd-fill'),
    strokeColor:   gv('fd-stroke'),
    strokeWidth:   parseInt(gv('fd-swidth'), 10) || 0,
    glowColor:     gv('fd-glow'),
    glowBlur:      (() => {
      const v = parseInt(gv('fd-glowblur'), 10);
      return Number.isFinite(v) ? Math.max(0, v) : 16;
    })(),
    slideInPx:     Math.max(0, parseInt(gv('fd-slide'), 10) || 0),
    slideOutPx:    Math.max(0, parseInt(gv('fd-slideout-dist'), 10) || 0),
    slideInMs:     parseInt(gv('fd-slidein-ms'), 10) || 400,
    slideOutMs:    parseInt(gv('fd-slideout-ms'), 10) || 350,
    inOrder:       gv('fd-inorder') || 'sequential',
    outOrder:      gv('fd-outorder') || 'random',
    fadeInMs:      parseInt(gv('fd-fadein'), 10) || 500,
    staggerInMs:   parseInt(gv('fd-staggerin'), 10) || 80,
    holdMs:        parseInt(gv('fd-hold'), 10) || 1200,
    fadeOutMs:     parseInt(gv('fd-fadeout'), 10) || 350,
    staggerOutMs:  parseInt(gv('fd-staggerout'), 10) || 60,
    loopPauseMs:   parseInt(gv('fd-looppause'), 10) || 400,
    fps:           parseInt(gv('fd-fps'), 10) || 24,
    W:             readCanvasDim('fd-w', 480),
    H:             readCanvasDim('fd-h', 240),
  };
}

function msToFrames(ms, fps) {
  return Math.max(0, Math.round((ms / 1000) * fps));
}

function drawFadeBackground(ctx, W, H, p) {
  if (p.useBg) {
    ctx.fillStyle = p.bg;
    ctx.fillRect(0, 0, W, H);
  }
}

function shuffleArray(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function buildOrderSlots(charCount, mode) {
  const slots = Array.from({ length: charCount }, (_, i) => i);
  return mode === 'random' ? shuffleArray(slots) : slots;
}

function layoutFadeCharacters(ctx, lines, p, W, H) {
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

function globalSlideDx(frameIdx, timing, p) {
  let dx = 0;

  if (timing.slideIn > 0 && p.slideInPx > 0 && frameIdx < timing.slideIn) {
    const t = easeSmoothstep(frameIdx / Math.max(1, timing.slideIn - 1));
    dx -= p.slideInPx * (1 - t);
  }

  if (timing.slideOut > 0 && p.slideOutPx > 0) {
    const start = timing.outPhaseStart;
    const rel = frameIdx - start;
    if (rel >= timing.slideOut) {
      dx -= p.slideOutPx;
    } else if (rel >= 0) {
      const t = easeSmoothstep(rel / Math.max(1, timing.slideOut - 1));
      dx -= p.slideOutPx * t;
    }
  }

  return dx;
}

/** @returns {{ alpha: number }} */
function charStateAtFrame(charIndex, frameIdx, timing) {
  const { staggerIn, fadeIn, staggerOut, fadeOut, inSlot, outSlot, fadeOutPhaseStart } = timing;

  const inStart = inSlot[charIndex] * staggerIn;
  const inEnd = inStart + fadeIn;
  const outStart = fadeOutPhaseStart + outSlot[charIndex] * staggerOut;
  const outEnd = outStart + fadeOut;

  if (frameIdx < inStart) return { alpha: 0 };
  if (frameIdx < inEnd) {
    const t = easeSmoothstep((frameIdx - inStart) / Math.max(1, fadeIn - 1));
    return { alpha: t };
  }
  if (frameIdx < outStart) return { alpha: 1 };
  if (frameIdx < outEnd) {
    const t = easeSmoothstep((frameIdx - outStart) / Math.max(1, fadeOut - 1));
    return { alpha: 1 - t };
  }
  return { alpha: 0 };
}

function drawCharGlow(ctx, ch, x, y, alpha, p) {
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
  }

  if (p.strokeWidth > 0) {
    ctx.strokeStyle = p.strokeColor;
    ctx.lineWidth = p.strokeWidth * 2;
    ctx.lineJoin = 'round';
    ctx.strokeText(ch, x, y);
  }

  ctx.fillStyle = p.fill;
  ctx.fillText(ch, x, y);

  if (hasGlow) {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
  }
  ctx.restore();
}

function drawFadeFrame(p, frameIdx, timing, lines) {
  const { W, H } = p;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  drawFadeBackground(ctx, W, H, p);

  ctx.font = buildFadeFont(p);
  ctx.letterSpacing = '0px';

  const chars = layoutFadeCharacters(ctx, lines, p, W, H);
  const slideDx = globalSlideDx(frameIdx, timing, p);
  chars.forEach((c, i) => {
    const { alpha } = charStateAtFrame(i, frameIdx, timing);
    drawCharGlow(ctx, c.ch, c.x + slideDx, c.y, alpha, p);
  });

  return canvas;
}

function countFadeChars(lines) {
  return lines.reduce((sum, line) => sum + [...line].length, 0);
}

function buildFadeFrames() {
  const p = getFadeParams();
  const delay = Math.round(1000 / p.fps);
  const lines = p.text.split('\n');
  const charCount = countFadeChars(lines);

  if (!charCount) {
    const canvas = document.createElement('canvas');
    canvas.width = p.W;
    canvas.height = p.H;
    drawFadeBackground(canvas.getContext('2d'), p.W, p.H, p);
    return [{ canvas, delay }];
  }
  const inSlot = buildOrderSlots(charCount, p.inOrder);
  const outSlot = buildOrderSlots(charCount, p.outOrder);

  const timing = {
    charCount,
    inSlot,
    outSlot,
    slideIn:    p.slideInPx > 0 ? Math.max(1, msToFrames(p.slideInMs, p.fps)) : 0,
    slideOut:   p.slideOutPx > 0 ? Math.max(1, msToFrames(p.slideOutMs, p.fps)) : 0,
    staggerIn:  msToFrames(p.staggerInMs, p.fps) || 1,
    fadeIn:     Math.max(1, msToFrames(p.fadeInMs, p.fps)),
    hold:       msToFrames(p.holdMs, p.fps),
    staggerOut: msToFrames(p.staggerOutMs, p.fps) || 1,
    fadeOut:    Math.max(1, msToFrames(p.fadeOutMs, p.fps)),
  };

  const maxInSlot = inSlot.reduce((m, s) => Math.max(m, s), 0);
  const maxOutSlot = outSlot.reduce((m, s) => Math.max(m, s), 0);
  const inPhaseEnd = maxInSlot * timing.staggerIn + timing.fadeIn;
  timing.outPhaseStart = inPhaseEnd + timing.hold;
  timing.fadeOutPhaseStart = timing.outPhaseStart;
  const fadeOutDuration = maxOutSlot * timing.staggerOut + timing.fadeOut;
  timing.outPhaseEnd = timing.outPhaseStart + Math.max(timing.slideOut, fadeOutDuration);
  const totalFrames =
    timing.outPhaseEnd +
    msToFrames(p.loopPauseMs, p.fps);

  const frames = [];
  for (let f = 0; f < totalFrames; f++) {
    frames.push({
      canvas: drawFadeFrame(p, f, timing, lines),
      delay,
    });
  }

  return frames;
}
