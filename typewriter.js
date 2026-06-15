/**
 * typewriter.js
 * 타자 효과 프레임 배열 생성
 * 반환: Array<{ canvas: HTMLCanvasElement, delay: number(ms) }>
 */

function getTypewriterParams() {
  const g = (id) => document.getElementById(id);
  const gv = (id) => g(id).value;
  const gc = (id) => g(id).checked;
  return {
    text:          gv('tw-text'),
    font:          resolveFontFamily('tw-font', 'tw-fontCustom'),
    size:          readPt('tw-size', 24),
    letterSpacing: readPt('tw-letter', 0),
    lineHeight:    parseFloat(gv('tw-line')) || 1.6,
    scaleX:        (parseInt(gv('tw-scale')) || 100) / 100,
    bold:          gc('tw-bold'),
    italic:        gc('tw-italic'),
    underline:     gc('tw-underline'),
    strikethrough: gc('tw-strikethrough'),
    writeDir:      gv('tw-writedir'),
    align:         gv('tw-align'),
    valign:        gv('tw-valign'),
    dir:           gv('tw-dir'),
    useBg:         gc('tw-usebg'),
    bg:            gv('tw-bg'),
    fill:          gv('tw-fill'),
    strokeColor:   gv('tw-stroke'),
    strokeWidth:   parseInt(gv('tw-swidth')) || 0,
    shadowColor:   gv('tw-shadow'),
    shadowBlur:    parseInt(gv('tw-sblur')) || 0,
    shadowX:       parseInt(gv('tw-sx'))    || 0,
    shadowY:       parseInt(gv('tw-sy'))    || 0,
    fps:           parseInt(gv('tw-fps'))   || 12,
    wait:          parseInt(gv('tw-wait'))  || 1000,
    fade:          gv('tw-fade'),
    fadeTime:      parseInt(gv('tw-fadetime')) || 500,
    W:             parseInt(gv('tw-w'))     || 480,
    H:             parseInt(gv('tw-h'))     || 240,
    trim:          gc('tw-trim'),
  };
}

function buildTypewriterFont(p) {
  return [
    p.italic ? 'italic' : '',
    p.bold   ? 'bold'   : '',
    `${p.size}px`,
    p.font,
  ].filter(Boolean).join(' ');
}

function measureTextWidth(ctx, text, scaleX) {
  return ctx.measureText(text).width * scaleX;
}

/** RGBA 알파 채널 기준 바운딩 박스 (padding px) */
function findAlphaBounds(canvas, padding = 4) {
  const { width: W, height: H } = canvas;
  const data = canvas.getContext('2d').getImageData(0, 0, W, H).data;
  let minX = W, minY = H, maxX = 0, maxY = 0;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (data[(y * W + x) * 4 + 3] > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX) return { x: 0, y: 0, w: W, h: H };

  minX = Math.max(0, minX - padding);
  minY = Math.max(0, minY - padding);
  maxX = Math.min(W - 1, maxX + padding);
  maxY = Math.min(H - 1, maxY + padding);

  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

function cropCanvas(src, bounds) {
  const dst = document.createElement('canvas');
  dst.width  = bounds.w;
  dst.height = bounds.h;
  dst.getContext('2d').drawImage(
    src, bounds.x, bounds.y, bounds.w, bounds.h,
    0, 0, bounds.w, bounds.h
  );
  return dst;
}

function buildTypewriterFrames() {
  const p = getTypewriterParams();
  const { W, H, fps } = p;
  const delay      = Math.round(1000 / fps);
  const waitFrames = Math.round(p.wait / 1000 * fps);
  const fadeFrames = Math.max(1, Math.round(p.fadeTime / 1000 * fps));

  const lines      = p.text.split('\n');
  const totalChars = lines.reduce((s, l) => s + [...l].length, 0);
  const isVertical = p.writeDir === 'ttb';
  const lineStep   = p.size * p.lineHeight;
  const colStep    = p.size * (1 + p.letterSpacing / Math.max(1, p.size));

  /** 글자별 alpha (1=보임, 0=숨김). seq 페이드용 */
  function charAlphas(visibleCount, fadeStartIdx = -1, fadeProgress = 1) {
    const alphas = [];
    let idx = 0;
    lines.forEach(line => {
      [...line].forEach(() => {
        let alpha = idx < visibleCount ? 1 : 0;
        if (fadeStartIdx >= 0 && idx >= fadeStartIdx) {
          alpha *= fadeProgress;
        }
        alphas.push(alpha);
        idx++;
      });
    });
    return alphas;
  }

  function getVisibleSlice(line, lineStartIdx, visibleCount) {
    const chars = [...line];
    const remaining = visibleCount - lineStartIdx;
    if (remaining <= 0) return '';
    if (p.dir === 'reverse') {
      return chars.slice(Math.max(0, chars.length - remaining)).join('');
    }
    return chars.slice(0, Math.min(chars.length, remaining)).join('');
  }

  function drawSingleChar(ctx, ch, x, y, alpha, p) {
    if (!ch || alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (p.scaleX !== 1) {
      ctx.translate(x, y);
      ctx.scale(p.scaleX, 1);
      x = 0;
      y = 0;
    }
    if (p.strokeWidth > 0) {
      ctx.strokeStyle = p.strokeColor;
      ctx.lineWidth   = p.strokeWidth * 2;
      ctx.lineJoin    = 'round';
      ctx.strokeText(ch, x, y);
    }
    ctx.fillStyle = p.fill;
    ctx.fillText(ch, x, y);
    ctx.restore();
  }

  function drawHorizontalDecor(ctx, text, x, y, p) {
    const tw = measureTextWidth(ctx, text, p.scaleX);
    let lx = x;
    if (p.align === 'center') lx = x - tw / 2;
    else if (p.align === 'right') lx = x - tw;

    if (p.underline) {
      ctx.fillRect(lx, y + p.size + 2, tw, Math.max(1, p.size * 0.06));
    }
    if (p.strikethrough) {
      ctx.fillRect(lx, y + p.size * 0.55, tw, Math.max(1, p.size * 0.06));
    }
  }

  function drawHorizontalLine(ctx, line, x, y, visibleCount, lineStartIdx, alphas, alphaStartIdx, p) {
    const visLine = getVisibleSlice(line, lineStartIdx, visibleCount);
    if (!visLine) return line.length;

    if (p.fade === 'seq' && alphas) {
      let ai = alphaStartIdx;
      let cx = x;
      if (p.align === 'center') {
        const fullW = measureTextWidth(ctx, [...line].join(''), p.scaleX);
        cx = x - fullW / 2;
      } else if (p.align === 'right') {
        const fullW = measureTextWidth(ctx, [...line].join(''), p.scaleX);
        cx = x - fullW;
      }
      ctx.textAlign = 'left';
      [...line].forEach((ch, i) => {
        const show = p.dir === 'reverse'
          ? i >= line.length - (visibleCount - lineStartIdx)
          : i < visibleCount - lineStartIdx;
        if (show) {
          const cw = measureTextWidth(ctx, ch, p.scaleX);
          drawSingleChar(ctx, ch, cx, y, alphas[ai], p);
          cx += cw + (p.letterSpacing || 0);
        }
        ai++;
      });
      ctx.textAlign = p.align === 'center' ? 'center' : p.align === 'right' ? 'right' : 'left';
      return line.length;
    }

    ctx.textAlign = p.align === 'center' ? 'center' : p.align === 'right' ? 'right' : 'left';
    if (p.scaleX !== 1) {
      ctx.save();
      ctx.translate(x, y);
      if (p.align === 'center') ctx.translate(-measureTextWidth(ctx, visLine, p.scaleX) / 2, 0);
      else if (p.align === 'right') ctx.translate(-measureTextWidth(ctx, visLine, p.scaleX), 0);
      ctx.scale(p.scaleX, 1);
      ctx.textAlign = 'left';
      if (p.strokeWidth > 0) {
        ctx.strokeStyle = p.strokeColor;
        ctx.lineWidth   = p.strokeWidth * 2;
        ctx.lineJoin    = 'round';
        ctx.strokeText(visLine, 0, 0);
      }
      ctx.fillStyle = p.fill;
      ctx.fillText(visLine, 0, 0);
      ctx.restore();
    } else {
      if (p.strokeWidth > 0) {
        ctx.strokeStyle = p.strokeColor;
        ctx.lineWidth   = p.strokeWidth * 2;
        ctx.lineJoin    = 'round';
        ctx.strokeText(visLine, x, y);
      }
      ctx.fillStyle = p.fill;
      ctx.fillText(visLine, x, y);
    }
    drawHorizontalDecor(ctx, visLine, x, y, p);
    return line.length;
  }

  function drawVerticalContent(ctx, visibleCount, alphas, p) {
    const colWidths = lines.map(line => {
      ctx.font = buildTypewriterFont(p);
      return Math.max(p.size, measureTextWidth(ctx, [...line].join(''), p.scaleX));
    });
    const totalW = colWidths.reduce((s, w) => s + w + colStep, -colStep);
    const maxLineLen = Math.max(1, ...lines.map(l => [...l].length));

    let startX = computeHalignStartX(p.align, W, totalW);

    const totalH = measureTextBlockHeight(ctx, maxLineLen, p.size, p.lineHeight);
    let startY = computeValignStartY(p.valign, H, totalH);

    let charIdx = 0;
    let colX = startX;
    lines.forEach((line, li) => {
      const chars = [...line];
      chars.forEach((ch, ci) => {
        const show = charIdx < visibleCount;
        const alpha = alphas ? alphas[charIdx] : (show ? 1 : 0);
        if (alpha > 0) {
          drawSingleChar(ctx, ch, colX, startY + ci * lineStep, alpha, p);
        }
        charIdx++;
      });
      colX += colWidths[li] + colStep;
    });
  }

  function drawFrame(visibleCount, globalAlpha = 1, alphas = null) {
    const canvas = document.createElement('canvas');
    canvas.width  = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    if (p.useBg) {
      ctx.fillStyle = p.bg;
      ctx.fillRect(0, 0, W, H);
    }

    ctx.font          = buildTypewriterFont(p);
    ctx.letterSpacing = p.letterSpacing + 'px';
    ctx.textBaseline  = 'top';
    ctx.shadowColor   = p.shadowColor;
    ctx.shadowBlur    = p.shadowBlur;
    ctx.shadowOffsetX = p.shadowX;
    ctx.shadowOffsetY = p.shadowY;
    ctx.globalAlpha   = globalAlpha;

    if (isVertical) {
      const useAlphas = alphas || charAlphas(visibleCount);
      drawVerticalContent(ctx, visibleCount, useAlphas, p);
    } else {
      const lineH = lineStep;
      const valignLayout = createValignLayout(ctx, lines, p.size, p.lineHeight);
      let startY = computeValignStartY(p.valign, H, 0, LAYOUT_PAD, valignLayout);

      let charCount = 0;
      let alphaIdx  = 0;
      lines.forEach((line, li) => {
        const y = startY + li * lineH;
        let x = LAYOUT_PAD;
        ctx.textAlign = p.align === 'center' ? 'center'
                      : p.align === 'right'  ? 'right'
                      :                        'left';
        if (p.align === 'center') x = W / 2;
        else if (p.align === 'right') x = W - LAYOUT_PAD;

        const used = drawHorizontalLine(
          ctx, line, x, y, visibleCount, charCount,
          alphas || (p.fade === 'seq' ? charAlphas(visibleCount) : null),
          alphaIdx, p
        );
        charCount += used;
        alphaIdx  += [...line].length;
      });
    }

    ctx.shadowColor   = 'transparent';
    ctx.shadowBlur    = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.globalAlpha   = 1;

    return canvas;
  }

  let trimBounds = null;
  if (p.trim && totalChars > 0) {
    trimBounds = findAlphaBounds(drawFrame(totalChars));
  }

  function finalize(canvas) {
    if (!trimBounds) return canvas;
    return cropCanvas(canvas, trimBounds);
  }

  const frames = [];

  if (totalChars === 0) {
    frames.push({ canvas: finalize(drawFrame(0)), delay });
    return frames;
  }

  for (let i = 1; i <= totalChars; i++) {
    frames.push({ canvas: finalize(drawFrame(i)), delay });
  }

  for (let w = 0; w < waitFrames; w++) {
    frames.push({ canvas: finalize(drawFrame(totalChars)), delay });
  }

  if (p.fade === 'all') {
    for (let f = 0; f < fadeFrames; f++) {
      const alpha = 1 - (f + 1) / fadeFrames;
      frames.push({ canvas: finalize(drawFrame(totalChars, alpha)), delay });
    }
    frames.push({ canvas: finalize(drawFrame(0, 0)), delay });
  } else if (p.fade === 'seq') {
    const perCharFrames = Math.max(1, Math.round(fadeFrames / totalChars));
    for (let c = totalChars - 1; c >= 0; c--) {
      for (let f = 0; f < perCharFrames; f++) {
        const fadeProgress = 1 - (f + 1) / perCharFrames;
        const alphas = charAlphas(totalChars, c, fadeProgress);
        frames.push({ canvas: finalize(drawFrame(totalChars, 1, alphas)), delay });
      }
    }
    frames.push({ canvas: finalize(drawFrame(0)), delay });
  }

  return frames;
}
