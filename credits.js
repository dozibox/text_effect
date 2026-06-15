/**
 * credits.js
 * 엔딩 크레딧 (스크롤 업) 프레임 배열 생성
 *
 * 반환 형식:
 * - 단일: { mode:'single', frames:[...] }
 * - 분할: { mode:'multi', previewFrames:[...], segments:[{ name, frames }] }
 */

function getCreditsParams() {
  const gv = (id) => {
    const el = document.getElementById(id);
    return el ? el.value : '';
  };
  const gc = (id) => {
    const el = document.getElementById(id);
    return el ? el.checked : false;
  };
  return {
    text:     gv('cr-text'),
    font:     resolveFontFamily('cr-font', 'cr-fontCustom'),
    size:     readPt('cr-size', 24),
    letter:   readPt('cr-letter', 0),
    lineH:    parseFloat(gv('cr-line')) || 1.6,
    align:    gv('cr-align') || 'center',
    bold:     gc('cr-bold'),
    useBg:    gc('cr-usebg'),
    bg:       gv('cr-bg') || '#000000',
    fill:     gv('cr-fill') || '#ffffff',
    duration: parseInt(gv('cr-duration'), 10) || 10,
    fps:      parseInt(gv('cr-fps'), 10) || 24,
    split:    gv('cr-split') || 'single',
    W:        readCanvasDim('cr-w', 480),
    H:        readCanvasDim('cr-h', 240),
  };
}

function splitCreditLines(text) {
  return String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
}

function buildCreditsFont(p) {
  return [
    p.bold ? 'bold' : '',
    `${p.size}px`,
    p.font,
  ].filter(Boolean).join(' ');
}

function measureCreditsBlockHeight(ctx, lines, p) {
  const blockPad = 2;
  const coreH = measureTextBlockHeight(ctx, lines, p.size, p.lineH);
  return Math.max(Math.ceil(coreH + blockPad * 2), 1);
}

function drawCreditLine(ctx, line, y, p) {
  const letter = p.letter || 0;
  const lineW = measureLineWidth(ctx, line, letter);
  let x = computeHalignStartX(p.align, p.W, lineW);

  ctx.textAlign = 'left';
  const prevSpacing = ctx.letterSpacing;
  ctx.letterSpacing = '0px';
  for (const ch of [...line]) {
    ctx.fillText(ch, x, y);
    x += ctx.measureText(ch).width + letter;
  }
  ctx.letterSpacing = prevSpacing;
}

function drawCreditsTextBlock(ctx, lines, p, offsetY) {
  const lineStep = p.size * p.lineH;
  const blockPad = 2;

  ctx.font = buildCreditsFont(p);
  ctx.textBaseline = 'top';
  ctx.letterSpacing = '0px';
  ctx.fillStyle = p.fill;

  lines.forEach((line, i) => {
    drawCreditLine(ctx, line, offsetY + blockPad + i * lineStep, p);
  });
}

/** 스크롤 Y: 시작=텍스트 전체가 화면 아래 → 하단에서 등장, 끝=텍스트 전체가 위로 지나감 */
function creditScrollY(progress, textH, canvasH) {
  const startY = canvasH;
  const endY = -textH;
  return Math.round(startY + progress * (endY - startY));
}

function measureCreditsTextHeight(lines, p) {
  const probe = document.createElement('canvas').getContext('2d');
  probe.font = buildCreditsFont(p);
  return measureCreditsBlockHeight(probe, lines, p);
}

function buildCreditAnimation(textLines, totalFrames, p) {
  const delay = Math.round(1000 / p.fps);
  const textH = measureCreditsTextHeight(textLines, p);
  const frameCount = Math.max(1, totalFrames);

  const frames = [];
  for (let f = 0; f < frameCount; f++) {
    const canvas = document.createElement('canvas');
    canvas.width = p.W;
    canvas.height = p.H;
    const ctx = canvas.getContext('2d');

    if (p.useBg) {
      ctx.fillStyle = p.bg;
      ctx.fillRect(0, 0, p.W, p.H);
    }

    const progress = frameCount > 1 ? f / (frameCount - 1) : 1;
    const scrollY = creditScrollY(progress, textH, p.H);
    drawCreditsTextBlock(ctx, textLines, p, scrollY);

    frames.push({ canvas, delay });
  }
  return frames;
}

function splitParagraphs(allLines) {
  const paragraphs = [];
  let current = [];
  allLines.forEach(line => {
    if (line.trim() === '') {
      if (current.length) { paragraphs.push(current); current = []; }
    } else {
      current.push(line);
    }
  });
  if (current.length) paragraphs.push(current);
  return paragraphs;
}

function distributeFrameCounts(totalFrames, weights) {
  const sum = weights.reduce((s, w) => s + w, 0) || 1;
  const counts = weights.map(w => Math.max(1, Math.floor(totalFrames * w / sum)));
  let used = counts.reduce((s, c) => s + c, 0);

  while (used > totalFrames) {
    const i = counts.indexOf(Math.max(...counts));
    counts[i]--;
    used--;
  }
  while (used < totalFrames) {
    const i = counts.indexOf(Math.min(...counts));
    counts[i]++;
    used++;
  }
  return counts;
}

function buildCreditsFrames() {
  const p = getCreditsParams();
  const totalFrames = Math.max(1, p.duration * p.fps);
  const allLines = splitCreditLines(p.text);

  if (p.split === 'single') {
    return {
      mode: 'single',
      frames: buildCreditAnimation(allLines, totalFrames, p),
    };
  }

  const paragraphs = splitParagraphs(allLines);
  if (paragraphs.length <= 1) {
    return {
      mode: 'single',
      frames: buildCreditAnimation(allLines, totalFrames, p),
    };
  }

  const weights = paragraphs.map(pg => pg.join('').length || 1);
  const counts = distributeFrameCounts(totalFrames, weights);

  const segments = paragraphs.map((pg, i) => ({
    name: `credit_${String(i + 1).padStart(2, '0')}.apng`,
    frames: buildCreditAnimation(pg, counts[i], p),
  }));

  const previewFrames = buildCreditAnimation(allLines, totalFrames, p);

  return { mode: 'multi', previewFrames, segments };
}
