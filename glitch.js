/**
 * glitch.js
 * 글리치 효과 프레임 배열 생성 (문자 치환)
 */

const GLITCH_POOLS = {
  latin:  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()-=+[]{}|;:,.<>?',
  kana:   'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン゛゜ァィゥェォッャュョ',
  hangul: '가나다라마바사아자차카타파하거너더러머버서어저처케테페헤고노도로모보소오조초코토포호구누두루무부수우주추쿠투푸후',
  symbol: '█▓▒░▄▀■□●○◆◇▲△▼▽★☆♠♣♥♦═║╔╗╚╝╠╣╦╩╬',
};

function getGlitchPool() {
  const gc = (id) => document.getElementById(id).checked;
  let pool = '';
  if (gc('gl-latin'))  pool += GLITCH_POOLS.latin;
  if (gc('gl-kana'))   pool += GLITCH_POOLS.kana;
  if (gc('gl-hangul')) pool += GLITCH_POOLS.hangul;
  if (gc('gl-symbol')) pool += GLITCH_POOLS.symbol;
  return pool || GLITCH_POOLS.latin;
}

function buildGlitchFont(p) {
  return [
    p.bold ? 'bold' : '',
    `${p.size}px`,
    p.font,
  ].filter(Boolean).join(' ');
}

function getGlitchParams() {
  const gv = (id) => document.getElementById(id).value;
  const gc = (id) => document.getElementById(id).checked;
  return {
    text:         gv('gl-text'),
    font:         resolveFontFamily('gl-font', 'gl-fontCustom'),
    size:         readPt('gl-size', 24),
    letter:       readPt('gl-letter', 0),
    lineHeight:   parseFloat(gv('gl-line'))    || 1.6,
    bold:         gc('gl-bold'),
    align:        gv('gl-align'),
    valign:       gv('gl-valign'),
    useBg:        gc('gl-usebg'),
    bg:           gv('gl-bg'),
    fill:         gv('gl-fill'),
    strokeColor:  gv('gl-stroke'),
    strokeWidth:  parseInt(gv('gl-swidth'), 10) || 0,
    shadowColor:  gv('gl-shadow'),
    shadowBlur:   parseInt(gv('gl-sblur'), 10)  || 0,
    shadowX:      parseInt(gv('gl-sx'), 10)     || 0,
    shadowY:      parseInt(gv('gl-sy'), 10)     || 0,
    fps:          parseInt(gv('gl-fps'), 10)    || 15,
    wait:         parseInt(gv('gl-wait'), 10)   || 800,
    intensity:    parseInt(gv('gl-intensity'), 10) || 5,
    simultaneous: gc('gl-simultaneous'),
    W:            parseInt(gv('gl-w'), 10)      || 480,
    H:            parseInt(gv('gl-h'), 10)      || 240,
  };
}

function buildGlitchFrames() {
  const p = getGlitchParams();
  const { W, H, fps } = p;
  const pool       = getGlitchPool();
  const delay      = Math.round(1000 / fps);
  const waitFrames = Math.round(p.wait / 1000 * fps);
  const fontStr    = buildGlitchFont(p);

  const lines = p.text.split('\n');

  const flatChars = [];
  lines.forEach((line) => {
    [...line].forEach((ch) => flatChars.push(ch));
  });
  const total = flatChars.length;

  const rand = (src) => src[Math.floor(Math.random() * src.length)];

  function drawLineText(ctx, text, x, y) {
    if (!text) return;
    if (p.strokeWidth > 0) {
      ctx.strokeStyle = p.strokeColor;
      ctx.lineWidth   = p.strokeWidth * 2;
      ctx.lineJoin    = 'round';
      ctx.strokeText(text, x, y);
    }
    ctx.fillStyle = p.fill;
    ctx.fillText(text, x, y);
  }

  function drawGlitchContext(ctx) {
    ctx.font          = fontStr;
    ctx.letterSpacing = p.letter + 'px';
    ctx.textBaseline  = 'top';
    ctx.shadowColor   = p.shadowColor;
    ctx.shadowBlur    = p.shadowBlur;
    ctx.shadowOffsetX = p.shadowX;
    ctx.shadowOffsetY = p.shadowY;
  }

  function layoutGlitchFrame(ctx) {
    const lineStep = p.size * p.lineHeight;
    const valignLayout = createValignLayout(ctx, lines, p.size, p.lineHeight);
    const startY = computeValignStartY(p.valign, H, 0, LAYOUT_PAD, valignLayout);
    return { lineStep, startY };
  }

  /** 동시 모드: 전체 글리치 → 순차 복구 */
  function drawFrameRecover(revealedCount) {
    const canvas = document.createElement('canvas');
    canvas.width  = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    if (p.useBg) {
      ctx.fillStyle = p.bg;
      ctx.fillRect(0, 0, W, H);
    }

    drawGlitchContext(ctx);
    const { lineStep, startY } = layoutGlitchFrame(ctx);

    let charIdx = 0;
    lines.forEach((line, li) => {
      const y = startY + li * lineStep;
      const lineW = measureLineWidth(ctx, line, p.letter);
      const x = computeHalignStartX(p.align, W, lineW);
      ctx.textAlign = 'left';
      const rendered = [...line].map((ch) => {
        if (ch === ' ') {
          charIdx++;
          return ' ';
        }
        const out = charIdx < revealedCount ? ch : rand(pool);
        charIdx++;
        return out;
      }).join('');
      drawLineText(ctx, rendered, x, y);
    });

    return canvas;
  }

  /** 기본 모드: 타자처럼 등장 — 새 글자만 글리치 후 원문 */
  function drawFrameTypewriter(revealedCount, glitchIndex) {
    const canvas = document.createElement('canvas');
    canvas.width  = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    if (p.useBg) {
      ctx.fillStyle = p.bg;
      ctx.fillRect(0, 0, W, H);
    }

    drawGlitchContext(ctx);
    const { lineStep, startY } = layoutGlitchFrame(ctx);

    let charIdx = 0;
    lines.forEach((line, li) => {
      let visible = '';
      for (const ch of [...line]) {
        if (charIdx >= revealedCount) break;
        if (ch === ' ') {
          visible += ' ';
        } else if (charIdx === glitchIndex) {
          visible += rand(pool);
        } else {
          visible += ch;
        }
        charIdx++;
      }
      if (!visible) return;

      const y = startY + li * lineStep;
      const lineW = measureLineWidth(ctx, visible, p.letter);
      const x = computeHalignStartX(p.align, W, lineW);
      ctx.textAlign = 'left';
      drawLineText(ctx, visible, x, y);
    });

    return canvas;
  }

  const frames = [];

  if (p.simultaneous) {
    for (let f = 0; f < p.intensity; f++) {
      frames.push({ canvas: drawFrameRecover(0), delay });
    }
    for (let ci = 1; ci <= total; ci++) {
      for (let f = 0; f < p.intensity; f++) {
        frames.push({ canvas: drawFrameRecover(ci), delay });
      }
    }
  } else {
    for (let i = 0; i < total; i++) {
      if (flatChars[i] === ' ') {
        frames.push({ canvas: drawFrameTypewriter(i + 1, -1), delay });
        continue;
      }
      for (let f = 0; f < p.intensity; f++) {
        frames.push({ canvas: drawFrameTypewriter(i + 1, i), delay });
      }
      frames.push({ canvas: drawFrameTypewriter(i + 1, -1), delay });
    }
  }

  for (let w = 0; w < waitFrames; w++) {
    frames.push({ canvas: drawFrameRecover(total), delay });
  }

  return frames;
}
