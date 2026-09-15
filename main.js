/**
 * main.js
 * UI 이벤트 연결 / 미리보기 애니메이션 / 내보내기 처리
 */

let currentTab     = 'typewriter';
let frames         = [];
let exportSegments = null;
let animTimer      = null;
let animIdx        = 0;
let playing        = true;
let previewTimer   = null;

const $ = (id) => document.getElementById(id);

/** pt → px (96dpi, CSS·Canvas 표준: 1pt = 4/3px) */
function ptToPx(pt) {
  return pt * (96 / 72);
}

/** 입력 필드(pt) → 렌더링용 px */
function readPt(id, defaultPt) {
  const v = parseFloat($(id)?.value);
  return ptToPx(Number.isFinite(v) ? v : defaultPt);
}

const LAYOUT_PAD = 0;

const topBaselineInkCache = new Map();

/** textBaseline:'top', y=0 기준 해당 줄의 실제 잉크 높이 (ctx.font 설정 후 호출) */
function measureLineInkHeight(ctx, text) {
  const sample = text && String(text).length ? String(text) : '가';
  const key = `${ctx.font}|${sample}`;
  if (topBaselineInkCache.has(key)) return topBaselineInkCache.get(key);

  const sizeMatch = /(\d+(?:\.\d+)?)px/.exec(ctx.font);
  const size = sizeMatch ? parseFloat(sizeMatch[1]) : 16;
  const prevBaseline = ctx.textBaseline;
  ctx.textBaseline = 'top';
  const textW = Math.ceil(ctx.measureText(sample).width);
  ctx.textBaseline = prevBaseline;

  const probe = document.createElement('canvas');
  const w = Math.max(Math.ceil(size * 2), textW + 4);
  const h = Math.ceil(size * 2.5);
  probe.width = w;
  probe.height = h;
  const pctx = probe.getContext('2d', { willReadFrequently: true });
  pctx.font = ctx.font;
  pctx.textBaseline = 'top';
  pctx.fillStyle = '#000';
  pctx.fillText(sample, 0, 0);

  const data = pctx.getImageData(0, 0, w, h).data;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 0) maxY = y;
    }
  }

  const inkH = maxY >= 0 ? maxY + 1 : size;
  topBaselineInkCache.set(key, inkH);
  return inkH;
}

function measureTextBlockHeight(ctx, linesOrCount, size, lineHeightMult) {
  const lineCount = Array.isArray(linesOrCount) ? linesOrCount.length : linesOrCount;
  if (lineCount <= 0) return 0;
  const lineStep = size * lineHeightMult;
  const lastLine = Array.isArray(linesOrCount) ? linesOrCount[lineCount - 1] : '';
  const inkH = measureLineInkHeight(ctx, lastLine);
  return (lineCount - 1) * lineStep + inkH;
}

/** 세로 정렬 시작 Y — bottom은 마지막 줄 잉크를 캔버스 하단에 맞춤 */
function computeValignStartY(valign, canvasH, blockH, pad = LAYOUT_PAD, layout = null) {
  if (layout) {
    const { lineCount, lineStep, ctx, lastLine } = layout;
    if (lineCount <= 0) return 0;
    const lastInkH = measureLineInkHeight(ctx, lastLine);
    if (valign === 'bottom') {
      return canvasH - (lineCount - 1) * lineStep - lastInkH;
    }
    if (valign === 'middle') {
      return (canvasH - ((lineCount - 1) * lineStep + lastInkH)) / 2;
    }
    return pad;
  }
  if (blockH <= 0) return 0;
  if (valign === 'middle') return (canvasH - blockH) / 2;
  if (valign === 'bottom') return canvasH - blockH;
  return pad;
}

function createValignLayout(ctx, lines, size, lineHeightMult) {
  const lineCount = Array.isArray(lines) ? lines.length : 0;
  return {
    lineCount,
    lineStep: size * lineHeightMult,
    ctx,
    lastLine: lineCount > 0 ? lines[lineCount - 1] : '',
  };
}

function measureLineWidth(ctx, line, letterPx) {
  if (!line) return 0;
  const prev = ctx.letterSpacing;
  ctx.letterSpacing = `${letterPx}px`;
  const w = ctx.measureText(line).width;
  ctx.letterSpacing = prev;
  return w;
}

/** 가로 정렬 시작 X (줄 너비 기준) */
function computeHalignStartX(align, canvasW, lineW, pad = LAYOUT_PAD) {
  if (lineW <= 0) return pad;
  let x = pad;
  if (align === 'center') x = (canvasW - lineW) / 2;
  else if (align === 'right') x = canvasW - lineW - pad;
  const maxX = Math.max(0, canvasW - lineW);
  return Math.max(0, Math.min(x, maxX));
}

const DEFAULT_FONT_FAMILY = "'Noto Sans KR',sans-serif";

/** select + 직접 입력 폰트명 → CSS font-family 값 */
function resolveFontFamily(selectId, customId) {
  const sel = $(selectId);
  if (!sel) return DEFAULT_FONT_FAMILY;
  if (sel.value === 'custom') {
    const name = ($(customId)?.value || '').trim();
    if (!name) return DEFAULT_FONT_FAMILY;
    if (/[\s"']/.test(name)) {
      return `"${name.replace(/"/g, '\\"')}", sans-serif`;
    }
    return `${name}, sans-serif`;
  }
  return sel.value || DEFAULT_FONT_FAMILY;
}

const FONT_SELECTS = [
  ['tw-font', 'tw-fontCustom-wrap'],
  ['gl-font', 'gl-fontCustom-wrap'],
  ['cr-font', 'cr-fontCustom-wrap'],
  ['fd-font', 'fd-fontCustom-wrap'],
  ['fl-font', 'fl-fontCustom-wrap'],
];

function updateCustomFontVisibility(selectId, wrapId) {
  const sel = $(selectId);
  const wrap = $(wrapId);
  if (!sel || !wrap) return;
  wrap.classList.toggle('hidden', sel.value !== 'custom');
}

FONT_SELECTS.forEach(([selectId, wrapId]) => {
  const sel = $(selectId);
  if (!sel) return;
  sel.addEventListener('change', () => {
    updateCustomFontVisibility(selectId, wrapId);
    schedulePreview();
  });
  updateCustomFontVisibility(selectId, wrapId);
});

// ── 탭 전환
document.querySelectorAll('.tab').forEach(btn => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab;
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    btn.classList.add('active');
    document.querySelectorAll('.tab-content').forEach(el => el.classList.add('hidden'));
    $('tab-' + tab).classList.remove('hidden');
    currentTab = tab;
    schedulePreview(0);
  });
});

const CANVAS_DIM_IDS = new Set(['tw-w', 'tw-h', 'gl-w', 'gl-h', 'cr-w', 'cr-h', 'fd-w', 'fd-h', 'fl-w', 'fl-h']);
const LAYOUT_SEG_IDS = new Set([
  'tw-align', 'tw-valign', 'gl-align', 'gl-valign', 'fd-align', 'fd-valign', 'fl-align', 'fl-valign', 'cr-align',
]);

const TAB_CANVAS_DIMS = {
  typewriter: ['tw-w', 'tw-h'],
  glitch:     ['gl-w', 'gl-h'],
  credits:    ['cr-w', 'cr-h'],
  fade:       ['fd-w', 'fd-h'],
  flash:      ['fl-w', 'fl-h'],
};

function readCanvasDim(id, fallback) {
  const v = parseInt($(id)?.value, 10);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

function getActiveCanvasDims() {
  const [wId, hId] = TAB_CANVAS_DIMS[currentTab] || TAB_CANVAS_DIMS.fade;
  return {
    w: readCanvasDim(wId, 480),
    h: readCanvasDim(hId, 240),
  };
}

function syncPreviewCanvasToSettings() {
  const { w, h } = getActiveCanvasDims();
  const canvas = $('mainCanvas');
  if (!canvas) return;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d').clearRect(0, 0, w, h);
  }
}

function onPreviewSettingChange(sourceId) {
  if (CANVAS_DIM_IDS.has(sourceId)) syncPreviewCanvasToSettings();
  const immediate = CANVAS_DIM_IDS.has(sourceId) || LAYOUT_SEG_IDS.has(sourceId);
  schedulePreview(immediate ? 0 : 350);
}

// ── Segmented control
document.querySelectorAll('.seg').forEach(seg => {
  seg.querySelectorAll('.seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      seg.querySelectorAll('.seg-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const hiddenId = seg.dataset.name;
      if (hiddenId) $(hiddenId).value = btn.dataset.value;
      onPreviewSettingChange(hiddenId || '');
    });
  });
});

document.querySelectorAll('input, select, textarea').forEach(el => {
  el.addEventListener('input',  () => onPreviewSettingChange(el.id));
  el.addEventListener('change', () => onPreviewSettingChange(el.id));
});

$('refreshBtn').addEventListener('click', () => schedulePreview(0));
$('replayBtn').addEventListener('click', replayAnim);
$('playBtn').addEventListener('click', toggleAnim);
$('apngBtn').addEventListener('click', exportAPNG);
$('gifBtn').addEventListener('click', exportGIF);

function schedulePreview(delay = 350) {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(buildAndPlay, delay);
}

function normalizeBuildResult(result) {
  if (Array.isArray(result)) {
    return { frames: result, exportSegments: null };
  }
  if (result.mode === 'multi') {
    return { frames: result.previewFrames, exportSegments: result.segments };
  }
  return { frames: result.frames || [], exportSegments: null };
}

function isApngCompressEnabled() {
  const id = currentTab === 'typewriter' ? 'tw-apngCompress'
    : currentTab === 'glitch' ? 'gl-apngCompress'
    : currentTab === 'fade' ? 'fd-apngCompress'
    : currentTab === 'flash' ? 'fl-apngCompress'
    : 'cr-apngCompress';
  const el = $(id);
  return el ? el.checked : true;
}

function isLoopEnabled() {
  const id = currentTab === 'typewriter' ? 'tw-loop'
    : currentTab === 'glitch' ? 'gl-loop'
    : currentTab === 'fade' ? 'fd-loop'
    : currentTab === 'flash' ? 'fl-loop'
    : 'cr-loop';
  const el = $(id);
  return el ? el.checked : true;
}

function getAnimFrameIndex() {
  if (!frames.length) return 0;
  return isLoopEnabled()
    ? animIdx % frames.length
    : Math.min(animIdx, frames.length - 1);
}

function estimateApngSizeMb(frameList) {
  if (!frameList.length) return 0;
  const W = frameList[0].canvas.width;
  const H = frameList[0].canvas.height;
  const rawBytes = W * H * 4 * frameList.length;
  const ratio = isApngCompressEnabled() ? 0.04 : 0.25;
  return (rawBytes * ratio) / 1024 / 1024;
}

function updatePreviewInfo() {
  if (!frames.length) {
    $('previewInfo').textContent = '프레임 0 / 0';
    return;
  }
  const mb = estimateApngSizeMb(frames);
  const segNote = exportSegments ? ` · 내보내기 ${exportSegments.length}개 파일` : '';
  $('previewInfo').textContent =
    `프레임 ${getAnimFrameIndex() + 1} / ${frames.length} (예상: ~${mb.toFixed(2)}MB)${segNote}`;
}

async function buildAndPlay() {
  stopAnim();
  exportSegments = null;

  if (document.fonts?.ready) {
    try { await document.fonts.ready; } catch (_) { /* ignore */ }
  }

  let result;
  try {
    if (currentTab === 'typewriter') result = buildTypewriterFrames();
    else if (currentTab === 'glitch') result = buildGlitchFrames();
    else if (currentTab === 'fade') result = buildFadeFrames();
    else if (currentTab === 'flash') result = buildFlashFrames();
    else result = buildCreditsFrames();
  } catch (e) {
    console.error(e);
    $('previewInfo').textContent = '오류: ' + e.message;
    return;
  }

  const normalized = normalizeBuildResult(result);
  frames = normalized.frames;
  exportSegments = normalized.exportSegments;

  if (!frames.length) {
    updatePreviewInfo();
    return;
  }

  const canvas = $('mainCanvas');
  canvas.width  = frames[0].canvas.width;
  canvas.height = frames[0].canvas.height;

  animIdx = 0;
  playing = true;
  $('playBtn').textContent = '⏸ 일시정지';
  tick();
}

function tick() {
  if (!frames.length) return;
  const idx    = getAnimFrameIndex();
  const f      = frames[idx];
  const canvas = $('mainCanvas');
  const ctx    = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(f.canvas, 0, 0);
  updatePreviewInfo();

  if (playing) {
    animTimer = setTimeout(() => {
      if (isLoopEnabled()) {
        animIdx = (animIdx + 1) % frames.length;
        tick();
      } else if (animIdx < frames.length - 1) {
        animIdx++;
        tick();
      } else {
        playing = false;
        $('playBtn').textContent = '▶ 재생';
      }
    }, f.delay);
  }
}

function stopAnim() {
  clearTimeout(animTimer);
  animTimer = null;
}

function replayAnim() {
  animIdx = 0;
  playing = true;
  $('playBtn').textContent = '⏸ 일시정지';
  tick();
}

function toggleAnim() {
  playing = !playing;
  $('playBtn').textContent = playing ? '⏸ 일시정지' : '▶ 재생';
  if (playing) tick();
}

function showProgress(label = '처리 중...', pct = 0) {
  $('progressWrap').classList.remove('hidden');
  $('progressFill').style.width  = pct + '%';
  $('progressLabel').textContent = label;
}

function hideProgress() {
  $('progressWrap').classList.add('hidden');
}

async function encodeFrameList(frameList, onProgress) {
  const W = frameList[0].canvas.width;
  const H = frameList[0].canvas.height;
  const rawFrames = [];
  const delays    = [];

  for (let i = 0; i < frameList.length; i++) {
    if (onProgress) onProgress(i, frameList.length);
    const ctx = frameList[i].canvas.getContext('2d');
    rawFrames.push(ctx.getImageData(0, 0, W, H).data);
    delays.push(frameList[i].delay);
    if (i % 10 === 0) await sleep(0);
  }

  const colors = isApngCompressEnabled() ? 256 : 0;
  return encodeAPNG(W, H, rawFrames, delays, { colors, loop: isLoopEnabled() });
}

async function exportAPNG() {
  if (!frames.length) { alert('먼저 미리보기를 생성해주세요.'); return; }
  $('apngBtn').disabled = true;

  try {
    const targets = exportSegments || [{ name: 'animation.apng', frames }];

    for (let s = 0; s < targets.length; s++) {
      const seg = targets[s];
      showProgress(`[${s + 1}/${targets.length}] 픽셀 추출 중...`, 0);

      const apng = await encodeFrameList(seg.frames, (i, total) => {
        const base = (s / targets.length) * 100;
        const part = ((i + 1) / total) * (100 / targets.length) * 0.85;
        showProgress(`[${s + 1}/${targets.length}] 프레임 ${i + 1}/${total}`, Math.round(base + part));
      });

      showProgress(`[${s + 1}/${targets.length}] APNG 인코딩 완료`, Math.round(((s + 1) / targets.length) * 100));
      downloadBlob(apng, seg.name, 'image/png');
      if (targets.length > 1) await sleep(300);
    }

    showProgress('완료!', 100);
  } catch (e) {
    alert('오류: ' + e.message);
    console.error(e);
  }

  hideProgress();
  $('apngBtn').disabled = false;
}

async function exportGIF() {
  if (!frames.length) { alert('먼저 미리보기를 생성해주세요.'); return; }
  $('gifBtn').disabled = true;
  showProgress('GIF 라이브러리 로드 중...', 5);

  if (typeof GIF === 'undefined') {
    await loadScript('https://cdnjs.cloudflare.com/ajax/libs/gif.js/0.2.0/gif.js');
  }

  showProgress('GIF 생성 중 (시간이 걸릴 수 있어요)...', 10);

  try {
    const W = frames[0].canvas.width;
    const H = frames[0].canvas.height;
    const gif = new GIF({
      workers: 2,
      quality: 10,
      width:   W,
      height:  H,
      repeat:  isLoopEnabled() ? 0 : -1,
      workerScript: 'https://cdnjs.cloudflare.com/ajax/libs/gif.js/0.2.0/gif.worker.js',
    });

    frames.forEach(f => gif.addFrame(f.canvas, { delay: f.delay, copy: true }));

    gif.on('progress', p => showProgress('GIF 렌더링 중...', Math.round(10 + p * 85)));
    gif.on('finished', blob => {
      showProgress('완료!', 100);
      downloadBlob(new Uint8Array(blob), 'animation.gif', 'image/gif');
      setTimeout(hideProgress, 800);
      $('gifBtn').disabled = false;
    });
    gif.on('error', (e) => {
      alert('GIF 오류: ' + e);
      hideProgress();
      $('gifBtn').disabled = false;
    });

    gif.render();
  } catch (e) {
    alert('오류: ' + e.message);
    hideProgress();
    $('gifBtn').disabled = false;
  }
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function downloadBlob(data, filename, mime) {
  const blob = new Blob([data], { type: mime });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload  = resolve;
    s.onerror = () => reject(new Error('Script load failed: ' + src));
    document.head.appendChild(s);
  });
}

schedulePreview(200);
