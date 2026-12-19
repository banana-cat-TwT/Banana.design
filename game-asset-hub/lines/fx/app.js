/* ------------------------------------------------------------------
   特效模块控制器
   只通过 postMessage 与外壳通信；上游产物由 gah:init / gah:upstream 下发
   视口使用 Canvas2D 程序化粒子，不依赖 WebGL，因此无 GPU 环境同样可预览。
------------------------------------------------------------------ */
import { EXAMPLES, STEPS, QA_ITEMS, FX_META, OUTPUT_LABEL, SHAPE_LABEL, BLEND_LABEL } from './data/copy.js';
import { createRng, seedFrom, sha256Hex, formatBytes } from '../../shared/mock/deterministic.js';
import { drawFrame, paintStage, gradientCss, sampleCurve } from './render/atlas.js';
import { getProvider } from '../../shared/providers/registry.js';
import { runPipeline } from './pipeline/step-runner.js';
import { deriveFxSpec } from './pipeline/steps/s1-fx-spec.js';
import { CancelledError } from './pipeline/errors.js';
import { STEP_DURATION } from './pipeline/plan.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const DEFAULT_PARAMS = {
  G06: 'paper', G07: 0,
  F01: 'fire', F02: 'atlas', F03: 140, F04: 1.1, F05: 'auto',
  F06: '16', F07: '2048', F08: true
};

const ICONS = {
  parse: '<path d="M3.5 4h9M3.5 7.5h9M3.5 11h5.5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>',
  sketch: '<path d="M3 13l.9-3.4 6.7-6.7 2.5 2.5-6.7 6.7L3 13zM9.4 4l2.5 2.5" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>',
  mesh: '<path d="M8 2.2 13.5 5.3v5.4L8 13.8 2.5 10.7V5.3zM2.5 5.3 8 8.4l5.5-3.1M8 8.4v5.4" fill="none" stroke="currentColor" stroke-width="1.05"/>',
  topo: '<path d="M2.5 6h11M2.5 10h11M6 2.5v11M10 2.5v11" fill="none" stroke="currentColor" stroke-width="1"/>',
  rig: '<circle cx="8" cy="3.4" r="1.5" fill="none" stroke="currentColor" stroke-width="1.1"/><circle cx="8" cy="12.6" r="1.5" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M8 4.9v6.2M5.6 8h4.8" stroke="currentColor" stroke-width="1.1"/>',
  export: '<path d="M8 2.4v7.2M5.4 7.2 8 9.8l2.6-2.6M3 11.2v2.4h10v-2.4" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>'
};

const TYPE_ICON = {
  json: '<path d="M6.2 3.2C4.8 3.2 4.4 4 4.4 5.2v1.4c0 1-.5 1.4-1.2 1.4.7 0 1.2.4 1.2 1.4v1.4c0 1.2.4 2 1.8 2M9.8 3.2c1.4 0 1.8.8 1.8 2v1.4c0 1 .5 1.4 1.2 1.4-.7 0-1.2.4-1.2 1.4v1.4c0 1.2-.4 2-1.8 2" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>',
  image: '<rect x="2.8" y="3.4" width="10.4" height="9.2" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M3.4 10.6 6.4 7.8l2.2 2.1 1.7-1.5 2.3 2.4" fill="none" stroke="currentColor" stroke-width="1"/><circle cx="6" cy="6" r=".9" fill="currentColor"/>',
  model: '<path d="M8 2.4 13.2 5.3v5.4L8 13.6 2.8 10.7V5.3zM2.8 5.3 8 8.2l5.2-2.9M8 8.2v5.4" fill="none" stroke="currentColor" stroke-width="1.05"/>',
  text: '<path d="M4 3.4h8M4 6.6h8M4 9.8h5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>'
};

const S = {
  inited: false,
  params: { ...DEFAULT_PARAMS },
  explicit: [],
  prompt: '',
  upstream: null,
  upstreamKey: '',
  running: false,
  cancelled: false,
  runId: null,
  startedAt: 0,
  stepIndex: -1,
  artifacts: [],
  fxSpec: null,
  plan: null,
  frames: null,
  sequence: null,
  atlas: null,
  frameData: null,
  sheet: null,
  qa: null,
  summary: null,
  manifest: null,
  staleFrom: null,
  pendingStale: null,
  seed: 0,
  time: 0,
  playing: false,
  frameIndex: 0,
  view: 'atlas',
  hudItems: [],
  reduced: window.matchMedia('(prefers-reduced-motion: reduce)').matches
};

const sleepers = new Set();
let progressTimer = 0;
let rafId = 0;
let lastTs = 0;

/* ------------------------------ 通信 ------------------------------ */
let msgSeq = 0;
function post(type, payload = {}) {
  if (window.parent === window) return;
  const msg = { v: 1, id: 'm' + (++msgSeq), type, payload };
  try {
    window.parent.postMessage(msg, location.origin);
  } catch {
    /* 独立打开时忽略 */
  }
}

function reportHeight() {
  const mod = $('#mod');
  if (!mod) return;
  const h = Math.ceil(mod.getBoundingClientRect().height + 2);
  post('gah:resize', { height: h });
}

/* ------------------------------ 工具 ------------------------------ */
function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function announce(text) {
  const el = $('#sr');
  if (el) el.textContent = text;
}

function toast(message) {
  const host = $('#stage');
  if (!host) return;
  const node = document.createElement('div');
  node.className = 'mtoast';
  node.textContent = message;
  host.appendChild(node);
  setTimeout(() => {
    node.style.opacity = '0';
    node.style.transform = 'translate(-50%, 6px)';
    setTimeout(() => node.remove(), 260);
  }, 1900);
}

function fmt(n) {
  return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/* ------------------------------ 上游 ------------------------------ */
function upstreamSignature(up) {
  if (!up) return '';
  const c = up.character;
  const it = up.item;
  return JSON.stringify([
    c?.assetId, c?.spec?.heightCm, c?.rig?.standard, c?.rig?.bones?.length,
    it?.assetId, it?.summary?.material, it?.name
  ]);
}

function applyUpstream(payload) {
  const rawChar = payload?.character?.spec && (payload.character.rig || payload.character.summary)
    ? payload.character
    : null;
  const item = payload?.item || null;
  const next = rawChar || item ? { character: rawChar, item } : null;
  const prevKey = S.upstreamKey;
  const nextKey = upstreamSignature(next);
  S.upstream = next;
  S.upstreamKey = nextKey;
  renderUpstream();
  setRunEnabled();
  paint();

  if (!next) {
    if (!S.plan && !S.running) showEmpty(true, 'missing');
    return;
  }
  if (S.plan && prevKey && prevKey !== nextKey) {
    showBanner({
      kind: 'info',
      code: 'UPSTREAM_UPDATED',
      message: '上游产物已更新，当前特效仍基于旧映射。建议从 S1 重跑，让锚点与色彩对齐新契约。',
      actions: [
        { id: 'rerun-upstream', label: '重跑全流程' },
        { id: 'dismiss', label: '保留当前' }
      ]
    });
  }
  if (!S.plan) showEmpty(true, 'ready');
}
function renderUpstream() {
  const bar = $('#upstream');
  if (!bar) return;
  const btnCharacter = $('#btn-character');
  const btnItem = $('#btn-item');
  const btnAnchor = $('#btn-anchor');
  if (!S.upstream) {
    bar.dataset.state = 'missing';
    $('#upstream-text').textContent = window.parent === window
      ? '独立打开时没有外壳缓存的上游产物；请从工作台进入，或先完成一次角色线 / 物品线运行。'
      : '等待上游产物：角色线提供体型与挂点，物品线提供材质与色彩。两者都缺时不会空跑。';
    if (btnCharacter) btnCharacter.hidden = false;
    if (btnItem) btnItem.hidden = false;
    if (btnAnchor) btnAnchor.hidden = true;
    $('#railhint').textContent = '先完成角色线或物品线，再生成特效。';
    return;
  }
  bar.dataset.state = 'ready';
  const parts = [];
  const c = S.upstream.character;
  const it = S.upstream.item;
  if (c) {
    const height = c.spec?.heightCm ? `${c.spec.heightCm} cm` : '';
    parts.push(`角色 ${c.name || '角色'}${height ? ' · ' + height : ''}${c.rig?.bones?.length ? ' · ' + c.rig.bones.length + ' 骨' : ''}`);
  }
  if (it) {
    const mat = it.summary?.material ? ` · ${it.summary.material}` : '';
    const tris = it.summary?.tris ? ` · ${fmt(it.summary.tris)} tris` : '';
    parts.push(`物品 ${it.name || '物品'}${mat}${tris}`);
  }
  $('#upstream-text').textContent = `已接入 · ${parts.join('　/　')}${c && it ? '（双源）' : ''}`;
  if (btnCharacter) btnCharacter.hidden = false;
  if (btnItem) btnItem.hidden = false;
  if (btnAnchor) btnAnchor.hidden = false;
  $('#railhint').textContent = '上游已就绪，选择示例或输入描述后运行。';
}

/* ------------------------------ 初始化 UI ------------------------------ */
function buildChips() {
  const host = $('#chips');
  host.innerHTML = EXAMPLES.map((e, i) => `<button type="button" data-example="${i}">${e}</button>`).join('');
  host.querySelectorAll('[data-example]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('#prompt').value = EXAMPLES[Number(btn.dataset.example)];
      updateCount();
      if (!S.running) startRun({ from: 0 });
    });
  });
}

function buildRail() {
  const host = $('#rail');
  host.innerHTML = STEPS.map((s, i) => `
    <li class="step" data-step="${s.id}" data-state="pending">
      <div class="step__top">
        <span class="step__no">${String(i + 1).padStart(2, '0')}</span>
        <span class="step__icon" aria-hidden="true">
          <svg viewBox="0 0 16 16" width="15" height="15">${ICONS[s.icon] || ''}</svg>
        </span>
      </div>
      <h3>${s.name}</h3>
      <p>${s.sub}</p>
      <span class="step__state">等待</span>
    </li>`).join('');
}

const STATE_TEXT = {
  pending: '等待', running: '运行中', done: '完成', warn: '建议',
  error: '阻断', stale: '待更新', skipped: '跳过'
};

function setStepState(stepId, state) {
  const el = $(`.step[data-step="${stepId}"]`);
  if (!el) return;
  el.dataset.state = state;
  const label = el.querySelector('.step__state');
  if (label) label.textContent = STATE_TEXT[state] || state;
}

function resetSteps(fromIndex = 0) {
  STEPS.forEach((s, i) => {
    if (i >= fromIndex) setStepState(s.id, 'pending');
  });
}

function updateProgress(pct, label) {
  if (typeof pct === 'number' && Number.isFinite(pct)) {
    const p = Math.max(0, Math.min(100, pct));
    $('#bar').style.width = p + '%';
    $('#pct').textContent = Math.round(p) + '%';
    $('#progress').setAttribute('aria-valuenow', String(Math.round(p)));
  }
  if (label) $('#phase').textContent = label;
}

function updateCount() {
  const input = $('#prompt');
  $('#count').textContent = `${input.value.length} / 120`;
  $('#clear').hidden = input.value.length === 0;
}

function renderLogsEmpty() {
  $('#logs').innerHTML = '<li class="logs__empty">等待运行 · 每步会输出类型识别、发射器参数、逐帧合成、图集切图与引擎映射。<br><b>SEED</b> 相同则帧序列一致。</li>';
}

function pushLog(tag, message) {
  const list = $('#logs');
  if (list.querySelector('.logs__empty')) list.innerHTML = '';
  const t = S.startedAt ? ((performance.now() - S.startedAt) / 1000) : 0;
  const li = document.createElement('li');
  li.className = 'log';
  li.dataset.tag = tag;
  li.innerHTML = `<span class="log__t">+${t.toFixed(1)}s</span><span class="log__tag">${tag}</span><span class="log__m"></span>`;
  li.querySelector('.log__m').textContent = message;
  const pane = list.parentElement;
  const nearBottom = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 60;
  list.appendChild(li);
  if (list.children.length > 200) list.removeChild(list.firstElementChild);
  $('#logcount').textContent = String(list.querySelectorAll('.log').length);
  if (nearBottom) {
    pane.scrollTop = pane.scrollHeight;
    $('#tobottom').hidden = true;
  } else {
    $('#tobottom').hidden = false;
  }
}

function renderArtifacts() {
  const host = $('#artifacts');
  $('#artcount').textContent = String(S.artifacts.length);
  if (!S.artifacts.length) {
    host.innerHTML = '<li class="artifacts__empty">产物会按步骤出现，点击可查看规格、发射器规划、序列帧预览、图集与参数清单。</li>';
    return;
  }
  host.innerHTML = S.artifacts.map((a) => `
    <li>
      <button class="artifact" type="button" data-artifact="${a.id}">
        <span class="artifact__ico" data-type="${a.type}" aria-hidden="true">
          <svg viewBox="0 0 16 16" width="14" height="14">${TYPE_ICON[a.type] || TYPE_ICON.text}</svg>
        </span>
        <span class="artifact__main">
          <span class="artifact__name">${a.label || a.path.split('/').pop()}</span>
          <span class="artifact__meta">${a.path} · ${formatBytes(a.bytes)}${a.downloadable ? ' · 可下载' : ''}</span>
        </span>
        <span class="artifact__chev" aria-hidden="true">
          <svg viewBox="0 0 12 12" width="11" height="11"><path d="M4.5 2.5 8 6l-3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>
        </span>
      </button>
    </li>`).join('');
  host.querySelectorAll('[data-artifact]').forEach((btn) => {
    btn.addEventListener('click', () => openArtifact(btn.dataset.artifact));
  });
}

function canvasFingerprint(canvas) {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  const ctx = c.getContext('2d');
  ctx.drawImage(canvas, 0, 0, 16, 16);
  return Array.from(ctx.getImageData(0, 0, 16, 16).data).join(',');
}

function addArtifact(spec) {
  const base = {
    id: spec.id,
    step: spec.step,
    type: spec.type,
    path: spec.path,
    label: spec.label,
    mime: spec.mime || (spec.type === 'json' ? 'application/json' : ''),
    downloadable: !!spec.downloadable,
    data: spec.data,
    canvas: spec.canvas
  };
  if (spec.bytesOverride != null) {
    base.bytes = spec.bytesOverride;
  } else if (spec.bytes != null) {
    base.bytes = spec.bytes;
  } else if (spec.canvas) {
    base.bytes = Math.round(spec.canvas.width * spec.canvas.height * 0.42 + 6400);
  } else if (spec.data != null) {
    base.bytes = new TextEncoder().encode(JSON.stringify(spec.data, null, 2)).length;
  } else {
    base.bytes = 0;
  }
  if (spec.hashOverride) {
    base.hash = spec.hashOverride;
  } else if (spec.data != null) {
    base.hash = 'sha256:' + sha256Hex(JSON.stringify(spec.data, null, 2));
  } else if (spec.canvas) {
    base.hash = 'sha256:' + sha256Hex(spec.path + ':' + canvasFingerprint(spec.canvas));
  } else {
    base.hash = 'sha256:' + sha256Hex(spec.path + ':' + base.bytes);
  }

  const existing = S.artifacts.findIndex((a) => a.id === base.id);
  if (existing >= 0) S.artifacts.splice(existing, 1);
  S.artifacts.push(base);
  renderArtifacts();
  post('gah:artifact', {
    runId: S.runId,
    stepId: base.step,
    artifact: {
      id: base.id, step: base.step, type: base.type, path: base.path,
      bytes: base.bytes, hash: base.hash, downloadable: base.downloadable,
      data: base.data != null ? base.data : undefined
    }
  });
  return base;
}

/* ------------------------------ 画布与视图 ------------------------------ */
function stageBg() {
  const bg = S.params.G06 || 'paper';
  if (bg === 'dark') return 'dark';
  if (bg === 'transparent') return null;
  return 'paper';
}

function applyBackground() {
  const bg = S.params.G06 || 'paper';
  $('#viewport').dataset.bg = bg;
  paint();
}

function fitCanvas() {
  const canvas = $('#fxcanvas');
  const stage = $('#stage');
  if (!canvas || !stage) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(280, stage.clientWidth);
  const h = Math.max(220, stage.clientHeight);
  const nw = Math.round(w * dpr);
  const nh = Math.round(h * dpr);
  if (canvas.width !== nw || canvas.height !== nh) {
    canvas.width = nw;
    canvas.height = nh;
  }
  paint();
}

function paint() {
  const canvas = $('#fxcanvas');
  if (!canvas || S.view === 'spec') return;
  if (!S.plan) {
    paintStage(canvas, stageBg());
    return;
  }
  drawFrame(canvas, S.plan, S.time, { bg: stageBg() });
}

function setHud(items) {
  S.hudItems = [...(items || [])];
  const hud = $('#hud');
  if (!S.hudItems.length || S.view === 'spec') {
    hud.hidden = true;
    return;
  }
  hud.hidden = false;
  hud.innerHTML = S.hudItems.map((i) => `<span>${i}</span>`).join('');
}

function setPlayButton() {
  const btn = $('#btn-play');
  if (!btn) return;
  btn.textContent = S.playing ? 'Ⅱ' : '▶';
  btn.setAttribute('aria-pressed', String(S.playing));
}

function play() {
  if (!S.plan || S.playing) return;
  S.playing = true;
  lastTs = 0;
  setPlayButton();
  if (!rafId) rafId = requestAnimationFrame(tick);
}

function pause() {
  S.playing = false;
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  setPlayButton();
}

function tick(ts) {
  rafId = 0;
  if (!S.playing || !S.plan || S.view === 'spec') return;
  const dt = lastTs ? Math.min(0.08, (ts - lastTs) / 1000) : 0.016;
  lastTs = ts;
  S.time = (S.time + dt) % S.plan.duration;
  paint();
  updateTransport();
  markFrame();
  rafId = requestAnimationFrame(tick);
}

function updateTransport() {
  if (!S.plan) return;
  const scrub = $('#scrub');
  $('#t-time').textContent = `${S.time.toFixed(2)} / ${S.plan.duration.toFixed(2)}s`;
  $('#t-type').textContent = (FX_META[S.plan.type]?.en) || 'FX';
  if (scrub && document.activeElement !== scrub) scrub.value = String(S.time);
}

function markFrame() {
  if (!S.plan) return;
  const buttons = $$('#filmstrip-frames .framebtn');
  if (!buttons.length) return;
  const idx = S.playing ? Math.min(buttons.length - 1, Math.floor(S.time * S.plan.fps)) : S.frameIndex;
  buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === idx)));
}

function renderFilmstrip(frames, plan) {
  const host = $('#filmstrip-frames');
  host.innerHTML = '';
  frames.forEach((canvas, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'framebtn';
    btn.dataset.frame = String(i);
    btn.setAttribute('aria-pressed', 'false');
    btn.setAttribute('aria-label', `第 ${i + 1} 帧`);
    const c = document.createElement('canvas');
    c.width = canvas.width;
    c.height = canvas.height;
    c.getContext('2d').drawImage(canvas, 0, 0);
    const tag = document.createElement('i');
    tag.textContent = String(i).padStart(2, '0');
    btn.append(c, tag);
    btn.addEventListener('click', () => selectFrame(i));
    host.appendChild(btn);
  });
  if (plan) $('#film-meta').textContent = `${frames.length} 帧 · ${plan.fps} fps · ${plan.duration.toFixed(2)}s`;
  if (S.view === 'atlas') $('#filmstrip').hidden = false;
  markFrame();
}

function selectFrame(i) {
  if (!S.plan || !S.frames?.length) return;
  pause();
  S.frameIndex = Math.max(0, Math.min(S.frames.length - 1, i));
  S.time = S.frameIndex / S.plan.fps;
  setView('atlas', { silent: true });
  paint();
  updateTransport();
  markFrame();
  announce(`预览第 ${S.frameIndex + 1} 帧`);
}

/** 完成后默认停在效果最完整的帧，避免首帧（出生瞬间）看起来是空的 */
function selectRepresentativeFrame() {
  const total = S.frames?.length || 0;
  if (!total) return;
  selectFrame(Math.max(1, Math.round(total * 0.35)));
}

function setView(view, { silent = false } = {}) {
  S.view = view === 'spec' ? 'spec' : 'atlas';
  $$('.fxviews [data-view]').forEach((btn) => {
    const on = btn.dataset.view === S.view;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-pressed', String(on));
  });
  const isSpec = S.view === 'spec';
  $('#specpane').hidden = !isSpec;
  $('#fxcanvas').hidden = isSpec;
  $('#transport').hidden = isSpec || !S.plan;
  $('#filmstrip').hidden = isSpec || !S.frames?.length;
  $('#hud').hidden = isSpec || !S.hudItems.length;
  if (isSpec) {
    pause();
    renderSpecPane();
  } else {
    paint();
    updateTransport();
    setHud(S.hudItems);
  }
  if (!silent) announce(isSpec ? '切换到参数清单' : '切换到序列帧图集');
}

/* ------------------------------ 参数清单视图 ------------------------------ */
function curveSvg(points, color) {
  const w = 240;
  const h = 44;
  const pad = 4;
  const max = Math.max(1, ...points.map((p) => p.v));
  const pts = points
    .map((p) => `${(pad + p.t * (w - pad * 2)).toFixed(1)},${(h - pad - (p.v / max) * (h - pad * 2)).toFixed(1)}`)
    .join(' ');
  return `<svg class="spec-curve" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
    <polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/>
  </svg>`;
}

function renderSpecPane() {
  const host = $('#specpane');
  if (!S.sheet) {
    host.innerHTML = '<div class="spec-empty">尚未生成参数清单。<br>生成一次特效后，这里会列出粒子数量、发射形状、生命期、尺寸曲线与颜色渐变，可直接对照引擎里的蓝图 / Niagara。</div>';
    return;
  }
  const sh = S.sheet;
  const stops = sh.particle.colorGradient;
  const sizePoints = sh.particle.sizeCurve;
  const peak = Math.max(...sizePoints.map((p) => p.v));
  const rows = (list) => list.map(([k, v]) => `<div class="spec-row"><b>${k}</b><span>${v}</span></div>`).join('');
  const mappingRows = sh.upstream.mapping.map((m) => `
    <tr><td>${escapeHtml(m.param)}</td><td>${escapeHtml(m.from)}</td><td>${escapeHtml(m.value)}</td></tr>`).join('');
  const sourceChips = [
    sh.upstream.character ? `角色 · ${escapeHtml(sh.upstream.character.name || sh.upstream.character.assetId)}` : '',
    sh.upstream.item ? `物品 · ${escapeHtml(sh.upstream.item.name || sh.upstream.item.assetId)}` : '',
    `色相 ${sh.upstream.tintShiftDeg >= 0 ? '+' : ''}${sh.upstream.tintShiftDeg}°`,
    `尺寸 ×${sh.upstream.sizeScale}`
  ].filter(Boolean).map((c) => `<span class="spec-chip">${c}</span>`).join('');

  host.innerHTML = `
    <div class="spec-head">
      <div>
        <p class="micro">PARAMETER SHEET · ${escapeHtml(sh.schema)}</p>
        <h3 class="spec-title">${escapeHtml(sh.effect.label)} · ${OUTPUT_LABEL.spec}</h3>
      </div>
      <span class="spec-sub">${sh.effect.frames} 帧 / ${sh.effect.fps} fps / ${sh.effect.duration.toFixed(2)}s${sh.effect.loop ? ' / 循环' : ' / 单次'}</span>
    </div>
    <div class="spec-grid">
      <div class="spec-card">
        <h4>Emitter · 发射器</h4>
        <div class="spec-rows">${rows([
          ['形状 shape', SHAPE_LABEL[sh.emitter.shape] || sh.emitter.shape],
          ['发射率 rate', `${sh.emitter.rate} / s`],
          ['模式 mode', sh.emitter.burst ? 'Burst · 单次' : 'Continuous · 持续'],
          ['数量 count', `${sh.emitter.count} 粒子`],
          ['扩散 spread', `${sh.emitter.spreadDeg}°`],
          ['原点 origin', `x ${sh.emitter.origin.x} · y ${sh.emitter.origin.y}`]
        ])}</div>
      </div>
      <div class="spec-card">
        <h4>Particle · 粒子</h4>
        <div class="spec-rows">${rows([
          ['生命期 lifetime', `${sh.particle.lifetime.toFixed(2)} s`],
          ['速度 speed', String(sh.particle.speed)],
          ['重力 gravity', String(sh.particle.gravity)],
          ['阻尼 drag', String(sh.particle.drag)],
          ['湍流 turbulence', String(sh.particle.turbulence)],
          ['基准尺寸 size', sh.particle.sizeMax.toFixed(3)],
          ['混合 blend', BLEND_LABEL[sh.render.blend] || sh.render.blend]
        ])}</div>
      </div>
      <div class="spec-card">
        <h4>Size · 尺寸曲线</h4>
        ${curveSvg(sizePoints, '#c9a24a')}
        <div class="spec-rows">${rows([
          ['出生 start', sampleCurve(sizePoints, 0).toFixed(2)],
          ['峰值 peak', peak.toFixed(2)],
          ['消亡 end', sampleCurve(sizePoints, 1).toFixed(2)]
        ])}</div>
      </div>
      <div class="spec-card">
        <h4>Alpha · 透明度曲线</h4>
        ${curveSvg(sh.particle.alphaCurve, '#8a9aa6')}
        <div class="spec-rows">${rows([
          ['起止', `${sampleCurve(sh.particle.alphaCurve, 0).toFixed(2)} → ${sampleCurve(sh.particle.alphaCurve, 1).toFixed(2)}`],
          ['区间数', String(sh.particle.alphaCurve.length)]
        ])}</div>
      </div>
      <div class="spec-card spec-card--wide">
        <h4>Color · 颜色渐变</h4>
        <div class="spec-gradient" style="background:${gradientCss(stops)}"></div>
        <div class="spec-stops">${stops.map((s) => `<span>${Math.round(s.t * 100)}% · ${s.color}</span>`).join('')}</div>
      </div>
      <div class="spec-card">
        <h4>Render · 图集</h4>
        <div class="spec-rows">${rows([
          ['规格 size', `${sh.render.atlas.atlasSize} px`],
          ['网格 grid', `${sh.render.atlas.cols} × ${sh.render.atlas.rows}`],
          ['单格 cell', `${sh.render.atlas.cell} px`],
          ['轴心 pivot', `${sh.render.pivot.x} / ${sh.render.pivot.y}`],
          ['柔和度 softness', String(sh.render.softness)]
        ])}</div>
      </div>
      <div class="spec-card">
        <h4>Engine · 引擎</h4>
        <div class="spec-rows">${rows([
          ['Unity', sh.engineHint.unity],
          ['Unreal', sh.engineHint.unreal]
        ])}</div>
      </div>
      <div class="spec-card spec-card--wide">
        <h4>Upstream · 上游映射</h4>
        <table class="spec-map">
          <thead><tr><th>参数</th><th>来源</th><th>折算</th></tr></thead>
          <tbody>${mappingRows}</tbody>
        </table>
        <div class="spec-chips">${sourceChips}</div>
      </div>
    </div>`;
}

/* ------------------------------ 参数 ------------------------------ */
function applyParams(payload, { initial = false } = {}) {
  if (!payload) return;
  const prevBg = S.params.G06;
  const prevOutput = S.params.F02;
  if (payload.params) S.params = { ...S.params, ...payload.params };
  if (Array.isArray(payload.explicit)) S.explicit = payload.explicit;
  if (S.params.G06 !== prevBg) applyBackground();
  if (S.params.F02 !== prevOutput) setView(S.params.F02 === 'spec' ? 'spec' : 'atlas');
  if (initial) {
    S.inited = true;
    setRunEnabled();
  }
  if (!initial && payload.apply === 'next' && S.plan && Number.isInteger(payload.staleFrom)) {
    const from = payload.staleFrom;
    if (from >= 0 && from < STEPS.length) {
      if (S.running) {
        S.pendingStale = S.pendingStale == null ? from : Math.min(S.pendingStale, from);
        return;
      }
      markParamsStale(from);
    }
  }
}

function markParamsStale(from) {
  S.staleFrom = S.staleFrom == null ? from : Math.min(S.staleFrom, from);
  const start = S.staleFrom;
  STEPS.forEach((s, i) => {
    if (i >= start) setStepState(s.id, 'stale');
  });
  showBanner({
    kind: 'warn',
    code: 'PARAMS_CHANGED',
    message: `参数已变更，${STEPS[start].id}–S6 需要重跑；上游映射与已有产物保留。`,
    actions: [
      { id: 'rerun-stale', label: `从 ${STEPS[start].id} 重跑` },
      { id: 'dismiss', label: '稍后' }
    ]
  });
  $('#resultbar').hidden = true;
}

function setRunEnabled() {
  const run = $('#run');
  if (!run) return;
  $('#mod').dataset.running = S.running ? 'true' : 'false';
  const can = S.inited && !!S.upstream && !S.running;
  run.disabled = !can;
  if (S.running) {
    $('#runhint').textContent = '流水线运行中…';
  } else if (!S.inited) {
    $('#runhint').textContent = '等待外壳初始化…';
  } else if (!S.upstream) {
    $('#runhint').textContent = '需要先完成角色线或物品线';
  } else {
    $('#runhint').textContent = '6 步 · 约 6 秒 · 本地模拟';
  }
}

/* ------------------------------ Banner ------------------------------ */
function showBanner({ kind = 'warn', code = '', message = '', actions = [] }) {
  const el = $('#banner');
  el.hidden = false;
  el.dataset.kind = kind;
  el.innerHTML = `
    <span class="banner__code">${code}</span>
    <span class="banner__msg">${message}</span>
    <div class="banner__actions"></div>`;
  const host = el.querySelector('.banner__actions');
  actions.forEach((a, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `btn btn--sm ${i === 0 ? 'btn--primary' : 'btn--ghost'}`;
    btn.textContent = a.label;
    btn.addEventListener('click', () => runBannerAction(a.id));
    host.appendChild(btn);
  });
  announce(`${code} ${message}`);
}

function hideBanner() {
  $('#banner').hidden = true;
  $('#banner').innerHTML = '';
  S.staleFrom = null;
}

function runBannerAction(id) {
  if (id === 'dismiss') {
    hideBanner();
    return;
  }
  if (id === 'go-character') {
    hideBanner();
    post('gah:request-line', { suggestedLineId: 'character', prompt: '' });
    return;
  }
  if (id === 'go-item') {
    hideBanner();
    post('gah:request-line', { suggestedLineId: 'item', prompt: '' });
    return;
  }
  if (id === 'rerun-stale') {
    const from = S.staleFrom ?? 0;
    hideBanner();
    startRun({ from });
    return;
  }
  if (id === 'rerun-upstream') {
    hideBanner();
    startRun({ from: 0 });
  }
}

/* ------------------------------ 运行 ------------------------------ */
function makeSleep() {
  return function sleep(ms) {
    const scaled = S.reduced ? Math.max(16, Math.min(120, ms * 0.06)) : ms;
    return new Promise((resolve, reject) => {
      if (S.cancelled) {
        reject(new CancelledError());
        return;
      }
      const timer = setTimeout(() => {
        sleepers.delete(onCancel);
        if (S.cancelled) reject(new CancelledError());
        else resolve();
      }, scaled);
      const onCancel = () => {
        clearTimeout(timer);
        sleepers.delete(onCancel);
        reject(new CancelledError());
      };
      sleepers.add(onCancel);
    });
  };
}

function startStep(i, step) {
  S.stepIndex = i;
  setStepState(step.id, 'running');
  const base = i / STEPS.length;
  const span = 1 / STEPS.length;
  const duration = S.reduced ? 90 : STEP_DURATION[step.id];
  const t0 = performance.now();
  clearInterval(progressTimer);
  progressTimer = setInterval(() => {
    const t = Math.min(0.96, (performance.now() - t0) / duration);
    updateProgress((base + span * t) * 100);
  }, 60);
  updateProgress(base * 100, `${step.id} ${step.name} · 运行中`);
  post('gah:state', {
    status: 'running', stepIndex: i, stepId: step.id,
    progress: base, runId: S.runId
  });
}

function finishStep(stepId, state) {
  clearInterval(progressTimer);
  const step = STEPS.find((s) => s.id === stepId);
  const i = STEPS.findIndex((s) => s.id === stepId);
  setStepState(stepId, state);
  post('gah:state', {
    status: 'running', stepIndex: i, stepId,
    progress: (i + 1) / STEPS.length, runId: S.runId
  });
  if (step) updateProgress(((i + 1) / STEPS.length) * 100, `${step.id} ${step.name} · ${state === 'warn' ? '有建议' : '完成'}`);
}

function failStep(stepId, err) {
  clearInterval(progressTimer);
  setStepState(stepId, 'error');
  updateProgress(undefined, `${stepId} · 阻断`);
  post('gah:error', {
    code: err.code || 'STEP_FAILED',
    message: err.message || '步骤失败',
    stepId,
    runId: S.runId
  });
}

function markBlocked(stepId, info) {
  clearInterval(progressTimer);
  const i = STEPS.findIndex((s) => s.id === stepId);
  setStepState(stepId, 'warn');
  updateProgress(((i + 0.4) / STEPS.length) * 100, `${stepId} · 已暂停`);
  S.running = false;
  setRunEnabled();
  $('#run').dataset.state = 'idle';
  $('#run').querySelector('.runbtn__label').textContent = '重新运行';
  $('#cancel').hidden = true;
  showBanner({
    kind: info.code === 'UPSTREAM_MISSING' ? 'error' : 'warn',
    code: info.code,
    message: info.message,
    actions: info.actions || []
  });
  post('gah:state', {
    status: 'blocked', stepIndex: i, stepId, progress: (i + 0.4) / STEPS.length, runId: S.runId
  });
  post('gah:error', { code: info.code, message: info.message, stepId, runId: S.runId });
}

function resetVisual() {
  S.fxSpec = null;
  S.plan = null;
  S.frames = null;
  S.sequence = null;
  S.atlas = null;
  S.frameData = null;
  S.sheet = null;
  S.qa = null;
  S.summary = null;
  S.manifest = null;
  S.time = 0;
  S.frameIndex = 0;
  pause();
  $('#filmstrip').hidden = true;
  $('#filmstrip-frames').innerHTML = '';
  $('#film-meta').textContent = '—';
  $('#transport').hidden = true;
  $('#specpane').hidden = true;
  $('#m-type').textContent = '—';
  $('#m-frames').textContent = '—';
  $('#m-particles').textContent = '—';
  $('#m-atlas').textContent = '—';
  $('#m-qa').textContent = '—';
  $('#vpmeta').textContent = '';
  S.hudItems = [];
  setHud([]);
  paint();
}

async function startRun({ from = 0 } = {}) {
  if (S.running) return;
  if (!S.inited) {
    toast('模块尚未收到外壳参数');
    return;
  }
  if (!S.upstream) {
    showBanner({
      kind: 'warn',
      code: 'UPSTREAM_MISSING',
      message: '特效线需要上游产物确定挂点、体型或材质色彩。先完成一次单人角色线或物品线运行，再回来生成特效。',
      actions: [
        { id: 'go-character', label: '去跑单人角色线' },
        { id: 'go-item', label: '去跑物品线' },
        { id: 'dismiss', label: '稍后' }
      ]
    });
    toast('先完成角色线或物品线');
    return;
  }
  const prompt = $('#prompt').value.trim();
  if (!prompt) {
    toast('先写一句特效描述');
    $('#prompt').focus();
    return;
  }

  // 局部重跑要带回上游产物；缺了就退回到能覆盖缺口的起点
  let fallbackReason = '';
  if (from > 0) {
    const lack = [];
    if (from >= 1 && !S.fxSpec) lack.push('FX_SPEC');
    if (from >= 2 && !S.plan) lack.push('EMITTER_PLAN');
    if (from >= 3 && !S.frames?.length) lack.push('FRAMES');
    if (from >= 4 && !S.atlas) lack.push('ATLAS');
    if (from >= 5 && !S.sheet) lack.push('PARAM_SHEET');
    if (lack.length) {
      fallbackReason = `缺少上游产物 ${lack.join('/')}`;
      from = 0;
    }
  }

  if (from === 0) {
    S.artifacts = [];
    renderArtifacts();
    renderLogsEmpty();
    resetSteps(0);
    $('#resultbar').hidden = true;
    resetVisual();
    showEmpty(false);
  } else {
    S.artifacts = S.artifacts.filter((a) => STEPS.findIndex((s) => s.id === a.step) < from);
    renderArtifacts();
    resetSteps(from);
    $('#resultbar').hidden = true;
  }

  hideBanner();
  S.running = true;
  S.cancelled = false;
  S.prompt = prompt;
  S.runId = 'run_' + Date.now().toString(36) + Math.floor(Math.random() * 999).toString(36);
  const runId = S.runId;
  S.startedAt = performance.now();
  S.staleFrom = null;
  S.pendingStale = null;
  const seed = (Number(S.params.G07) > 0 ? Number(S.params.G07) : seedFrom(prompt + JSON.stringify(S.params))) >>> 0;
  S.seed = seed;
  if (from > 0) {
    // 局部重跑按当前参数刷新规格，否则会沿用旧类型 / 预算
    S.fxSpec = deriveFxSpec({
      upstream: S.upstream, params: S.params, explicit: S.explicit, prompt, seed
    });
  } else {
    S.fxSpec = null;
  }

  setRunEnabled();
  $('#run').dataset.state = 'running';
  $('#run').querySelector('.runbtn__label').textContent = '流水线运行中';
  $('#cancel').hidden = false;
  $('#railhint').hidden = true;
  $('#m-seed').textContent = String(seed);
  $('#m-qa').textContent = '—';
  if (from === 0) {
    const sources = [S.upstream.character ? '角色' : '', S.upstream.item ? '物品' : ''].filter(Boolean).join(' + ');
    pushLog('SYS', `种子 ${seed} · 上游 ${sources} · 参数签名 ${sha256Hex(JSON.stringify(S.params)).slice(0, 8)}`);
    if (fallbackReason) pushLog('WARN', `${fallbackReason}，已改为从 S1 重跑`);
  } else {
    pushLog('SYS', `从 ${STEPS[from].id} 重跑 · 复用上游映射与已完成产物`);
  }

  const ctx = {
    runId: S.runId,
    prompt,
    params: { ...S.params },
    explicit: [...S.explicit],
    seed,
    rng: createRng(seed, prompt),
    artifacts: S.artifacts,
    provider: getProvider('fx'),
    upstream: S.upstream,
    get cancelled() { return S.cancelled; },
    fxSpec: S.fxSpec,
    plan: S.plan,
    frames: S.frames,
    sequence: S.sequence,
    atlas: S.atlas,
    frameData: S.frameData,
    sheet: S.sheet,
    qa: S.qa,
    summary: S.summary,
    manifest: S.manifest,
    ui: {
      setFrames: (frames, plan) => {
        S.frames = frames;
        if (plan) S.plan = plan;
        renderFilmstrip(frames, plan);
        const scrub = $('#scrub');
        if (scrub && plan) scrub.max = String(plan.duration);
        $('#transport').hidden = S.view === 'spec';
        updateTransport();
        setHud([`${frames.length} 帧`, `${plan.fps} fps`, `${plan.count} 粒子`]);
      },
      setAtlas: (atlas, frameData) => {
        S.atlas = atlas;
        S.frameData = frameData;
        $('#m-atlas').textContent = `${atlas.width}×${atlas.height}`;
        $('#vpmeta').textContent = `${frameData.image.cols}×${frameData.image.rows} · ${frameData.image.cell}px`;
      },
      setSheet: (sheet) => {
        S.sheet = sheet;
        if (S.view === 'spec') renderSpecPane();
      },
      setResult: (result) => {
        S.qa = result.qa;
        S.summary = result.summary;
        S.manifest = result.manifest;
        S.sheet = result.sheet || S.sheet;
        if (result.plan) S.plan = result.plan;
        renderResultBar(result);
        const pass = result.qa.checks.filter((c) => c.status === 'pass').length;
        $('#m-type').textContent = result.summary.label;
        $('#m-frames').textContent = String(result.summary.frames);
        $('#m-particles').textContent = String(result.summary.particles);
        $('#m-atlas').textContent = result.summary.atlas;
        $('#m-qa').textContent = `${pass}/${result.qa.checks.length}`;
        $('#m-seed').textContent = String(result.summary.seed);
        selectRepresentativeFrame();
        updateTransport();
        if (S.params.F02 === 'spec') setView('spec');
        setHud([`${result.summary.label}`, `${result.summary.frames} 帧`, `${result.summary.particles} 粒子`, `QA ${pass}/${result.qa.checks.length}`]);
        if (S.view === 'spec') renderSpecPane();
      }
    },
    log: (tag, message) => pushLog(tag, message),
    sleep: makeSleep(),
    addArtifact,
    artifactsFor: (stepId) => S.artifacts.filter((a) => a.step === stepId),
    beginStep: (i, step) => startStep(i, step),
    completeStep: (stepId, state) => finishStep(stepId, state),
    retryStep: (stepId) => {
      pushLog('SYS', `自动重试 ${stepId} · 第 2 次尝试`);
      setStepState(stepId, 'running');
    },
    failStep: (stepId, err) => failStep(stepId, err),
    markBlocked: (stepId, info) => markBlocked(stepId, info),
    elapsed: () => performance.now() - S.startedAt
  };

  try {
    const result = await runPipeline(ctx, { fromIndex: from });
    clearInterval(progressTimer);
    // 运行期间被重置 / 切线，丢弃这次运行的回写
    if (S.runId !== runId) return;
    S.running = false;
    clearInterval(progressTimer);
    $('#cancel').hidden = true;
    $('#run').dataset.state = 'idle';
    S.fxSpec = ctx.fxSpec || S.fxSpec;
    S.plan = ctx.plan || S.plan;
    S.frames = ctx.frames || S.frames;
    S.sequence = ctx.sequence || S.sequence;
    S.atlas = ctx.atlas || S.atlas;
    S.frameData = ctx.frameData || S.frameData;
    S.sheet = ctx.sheet || S.sheet;
    S.qa = ctx.qa || S.qa;
    S.summary = ctx.summary || S.summary;
    S.manifest = ctx.manifest || S.manifest;
    setRunEnabled();
    if (result.blocked) return;
    if (S.view === 'atlas') {
      paint();
      updateTransport();
    }
    if (S.pendingStale != null) {
      const pending = S.pendingStale;
      S.pendingStale = null;
      markParamsStale(pending);
    }
    $('#run').querySelector('.runbtn__label').textContent = S.qa ? '再生成一次' : '生成特效';
    if (S.qa) {
      updateProgress(100, '完成 · 本地代理');
      if (S.params.F02 === 'spec' && S.view !== 'spec') setView('spec');
      post('gah:done', {
        runId: S.runId,
        label: '本地特效代理',
        summary: S.summary,
        manifest: { schema: S.manifest.schema, assetId: S.manifest.assetId, artifacts: S.manifest.artifacts.length },
        qa: { status: S.qa.status, blockers: S.qa.blockers, warns: S.qa.warns },
        upstream: {
          from: 'fx',
          assetId: S.manifest.assetId,
          name: S.summary?.name,
          spec: S.fxSpec,
          summary: S.summary,
          seed: S.seed,
          at: Date.now()
        }
      });
      announce('特效生成完成，可切换序列帧或参数清单');
    }
  } catch (err) {
    clearInterval(progressTimer);
    if (S.runId !== runId) return;
    S.running = false;
    clearInterval(progressTimer);
    $('#cancel').hidden = true;
    $('#run').dataset.state = 'idle';
    setRunEnabled();
    $('#run').querySelector('.runbtn__label').textContent = '再生成一次';
    if (err.name === 'CancelledError' || S.cancelled) {
      S.cancelled = false;
      pushLog('WARN', 'CANCELLED · 已取消，保留已完成步骤的产物');
      const current = STEPS[S.stepIndex];
      if (current) setStepState(current.id, 'warn');
      updateProgress(undefined, '已取消');
      post('gah:state', { status: 'cancelled', stepIndex: S.stepIndex, progress: 0, runId: S.runId });
      toast('已取消运行');
      return;
    }
    pushLog('ERR', err.message || '运行失败');
    toast('运行失败，请重试');
    console.error('[fx] run failed', err);
  }
}

function cancelRun() {
  if (!S.running) return;
  S.cancelled = true;
  sleepers.forEach((fn) => {
    try { fn(); } catch { /* ignore */ }
  });
  sleepers.clear();
}

/* ------------------------------ 完成区 ------------------------------ */
function renderResultBar({ summary, qa, exportEnabled }) {
  const bar = $('#resultbar');
  bar.hidden = false;
  const pass = qa.checks.filter((c) => c.status === 'pass').length;
  $('#resultnote').textContent = `${summary.name} · ${summary.frames} 帧 · ${summary.fps} fps · ${summary.particles} 粒子 · ${summary.atlas} · QA ${pass}/${qa.checks.length}${exportEnabled ? '' : ' · 导出已停用'}`;
  ['btn-atlas', 'btn-frames', 'btn-sheet', 'btn-manifest'].forEach((id) => {
    const btn = $('#' + id);
    if (btn) btn.disabled = !exportEnabled;
  });
  announce(`特效生成完成：${summary.name}`);
  if (qa.status === 'blocker') {
    showBanner({
      kind: 'error',
      code: 'QA_BLOCKER',
      message: 'QA 存在阻断项，导出按钮已停用。可查看 QA 列表定位问题，或调整参数后重跑。',
      actions: [{ id: 'dismiss', label: '忽略' }]
    });
  } else if (qa.status === 'warn') {
    pushLog('WARN', 'QA_WARN · 存在建议修正项，导出仍可用');
  }
}

/* ------------------------------ 产物抽屉 ------------------------------ */
function renderQaList(qa) {
  if (!qa || !qa.checks) return '';
  return `<div class="qa-list">${qa.checks.map((c) => `
    <div class="qa-row" data-status="${c.status}">
      <b>${c.id}</b><span>${c.label}${c.hint ? ' · ' + c.hint : ''}</span><i>${c.value ?? ''}</i>
    </div>`).join('')}</div>`;
}

function openArtifact(id) {
  const a = S.artifacts.find((x) => x.id === id);
  if (!a) return;
  const body = $('#drawerBody');
  $('#drawer-kicker').textContent = `${a.step} · ${a.type.toUpperCase()}`;
  $('#drawer-title').textContent = a.label || a.path.split('/').pop();

  let content = '';
  if (a.id === 'qa') {
    content = renderQaList(a.data);
  } else if (a.canvas) {
    const url = a.canvas.toDataURL('image/png');
    content = `<img class="drawer__img" src="${url}" alt="${a.label || a.path}" />
      <div class="drawer__meta">
        <span class="tag">${a.canvas.width} × ${a.canvas.height}</span>
        <span class="tag">${formatBytes(a.bytes)}</span>
        <span class="tag">${a.hash.slice(0, 16)}…</span>
      </div>`;
  } else if (a.data) {
    content = `<pre>${escapeHtml(JSON.stringify(a.data, null, 2))}</pre>
      <div class="drawer__meta"><span class="tag">${formatBytes(a.bytes)}</span><span class="tag">${a.hash.slice(0, 18)}…</span></div>`;
  } else {
    content = `<p class="drawer__empty">逻辑产物：演示模式不生成真实二进制文件，仅保留路径、体积与哈希。</p>
      <div class="drawer__meta"><span class="tag">${formatBytes(a.bytes)}</span><span class="tag">${a.hash.slice(0, 18)}…</span></div>`;
  }

  if (a.id === 'manifest' && a.data) {
    content += `<div class="drawer__section"><h3>QA ${a.data.qa.status.toUpperCase()}</h3>${renderQaList({ checks: a.data.qa.checks.map((c) => ({ ...c, label: QA_ITEMS.find((q) => q.id === c.id)?.label || c.id })) })}</div>`;
  }

  content += `<div class="drawer__section"><h3>操作</h3><div style="display:flex;gap:6px;flex-wrap:wrap">
    <button class="btn btn--sm" data-download="${a.id}" ${a.downloadable ? '' : 'disabled'}>${a.downloadable ? '下载' : '演示模式不可下载'}</button>
    <button class="btn btn--sm btn--ghost" data-close-drawer>关闭</button>
  </div></div>`;

  body.innerHTML = content;
  body.querySelectorAll('[data-download]').forEach((btn) => {
    btn.addEventListener('click', () => downloadArtifact(btn.dataset.download));
  });
  body.querySelectorAll('[data-close-drawer]').forEach((btn) => {
    btn.addEventListener('click', closeDrawer);
  });
  $('#drawer').hidden = false;
  $('#drawer-close').focus();
}

function openAnchorDrawer() {
  if (!S.upstream) return;
  const c = S.upstream.character;
  const it = S.upstream.item;
  const data = {
    schema: 'gah.fx-upstream/1',
    character: c
      ? {
        assetId: c.assetId || '',
        name: c.name || '',
        heightCm: c.spec?.heightCm,
        rigStandard: c.rig?.standard || c.spec?.rigStandard,
        bones: c.rig?.bones?.length || 0,
        socket: 'hand.R · y 0.62（归一化）'
      }
      : null,
    item: it
      ? {
        assetId: it.assetId || '',
        name: it.name || '',
        material: it.summary?.material,
        tris: it.summary?.tris,
        seed: it.summary?.seed
      }
      : null,
    usage: [
      '角色：身高折算粒子尺寸倍率；冲击类原点取手部挂点高度',
      '物品：材质名参与色相偏移，避免特效与物品配色脱节'
    ]
  };
  $('#drawer-kicker').textContent = 'UPSTREAM · MAPPING';
  $('#drawer-title').textContent = '上游映射契约';
  $('#drawerBody').innerHTML = `
    <pre>${escapeHtml(JSON.stringify(data, null, 2))}</pre>
    <div class="drawer__meta">
      <span class="tag">${c ? '角色已接入' : '无角色'}</span>
      <span class="tag">${it ? '物品已接入' : '无物品'}</span>
    </div>
    <div class="drawer__section"><button class="btn btn--sm btn--ghost" data-close-drawer>关闭</button></div>`;
  $('#drawerBody').querySelectorAll('[data-close-drawer]').forEach((btn) => {
    btn.addEventListener('click', closeDrawer);
  });
  $('#drawer').hidden = false;
  $('#drawer-close').focus();
}

function closeDrawer() {
  $('#drawer').hidden = true;
  $('#drawerBody').innerHTML = '';
}

function downloadArtifact(id) {
  const a = S.artifacts.find((x) => x.id === id);
  if (!a || !a.downloadable) return;
  let url = '';
  const filename = a.path.split('/').pop();
  if (a.canvas) {
    url = a.canvas.toDataURL('image/png');
  } else if (a.data) {
    const blob = new Blob([JSON.stringify(a.data, null, 2)], { type: 'application/json' });
    url = URL.createObjectURL(blob);
  }
  if (!url) return;
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  if (url.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast(`已导出 ${filename}`);
}

/* ------------------------------ 空状态 ------------------------------ */
function showEmpty(show, mode = 'missing') {
  const empty = $('#empty');
  empty.hidden = !show;
  if (!show) return;
  const title = $('#empty-title');
  const desc = $('#empty-desc');
  const cta = $('#empty-cta');
  if (mode === 'missing') {
    title.textContent = '先接入上游产物';
    desc.textContent = '特效线可由角色线的挂点 / 体型，或物品线的材质色彩驱动；两者皆缺时不会空跑。';
    cta.hidden = false;
  } else {
    title.textContent = '上游已接入 · 待生成特效';
    desc.textContent = '点击“生成特效”，会依次完成解析、发射规划、序列帧合成、图集打包、参数清单与导出。';
    cta.hidden = true;
  }
}

/* ------------------------------ 事件绑定 ------------------------------ */
function bindEvents() {
  const input = $('#prompt');
  input.addEventListener('input', updateCount);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      startRun({ from: 0 });
    }
  });
  $('#clear').addEventListener('click', () => {
    input.value = '';
    updateCount();
    input.focus();
  });
  $('#run').addEventListener('click', () => startRun({ from: 0 }));
  $('#cancel').addEventListener('click', cancelRun);

  $('#btn-character').addEventListener('click', () => {
    post('gah:request-line', { suggestedLineId: 'character', prompt: '' });
  });
  $('#btn-item').addEventListener('click', () => {
    post('gah:request-line', { suggestedLineId: 'item', prompt: '' });
  });
  $('#btn-anchor').addEventListener('click', openAnchorDrawer);
  $('#empty-cta').addEventListener('click', () => {
    post('gah:request-line', { suggestedLineId: 'character', prompt: '' });
  });

  $$('.fxviews [data-view]').forEach((btn) => {
    btn.addEventListener('click', () => setView(btn.dataset.view));
  });

  $('#btn-play').addEventListener('click', () => {
    if (!S.plan) return;
    if (S.playing) {
      pause();
      toast('已暂停预览');
    } else {
      play();
      toast('播放序列帧');
    }
  });
  $('#scrub').addEventListener('input', (e) => {
    if (!S.plan) return;
    pause();
    S.time = Number(e.target.value);
    S.frameIndex = Math.min(S.frames ? S.frames.length - 1 : 0, Math.floor(S.time * S.plan.fps));
    paint();
    updateTransport();
    markFrame();
  });

  $('#tool-full').addEventListener('click', async (e) => {
    const vp = $('#viewport');
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        e.currentTarget.setAttribute('aria-pressed', 'false');
      } else {
        await vp.requestFullscreen();
        e.currentTarget.setAttribute('aria-pressed', 'true');
      }
    } catch {
      toast('全屏不可用');
    }
  });
  document.addEventListener('fullscreenchange', () => {
    $('#tool-full').setAttribute('aria-pressed', String(!!document.fullscreenElement));
  });

  $$('.ctab').forEach((tab) => {
    tab.addEventListener('click', () => {
      $$('.ctab').forEach((t) => {
        const active = t === tab;
        t.classList.toggle('is-active', active);
        t.setAttribute('aria-selected', String(active));
      });
      const isLog = tab.dataset.tab === 'log';
      $('#logpane').hidden = !isLog;
      $('#artpane').hidden = isLog;
    });
  });

  const logScroll = $('#logpane');
  logScroll.addEventListener('scroll', () => {
    const near = logScroll.scrollHeight - logScroll.scrollTop - logScroll.clientHeight < 40;
    $('#tobottom').hidden = near;
  });
  $('#tobottom').addEventListener('click', () => {
    $('#logpane').scrollTop = $('#logpane').scrollHeight;
    $('#tobottom').hidden = true;
  });

  $('#drawer-close').addEventListener('click', closeDrawer);
  $('#drawer').addEventListener('click', (e) => {
    if (e.target.matches('[data-close-drawer]')) closeDrawer();
  });

  $('#btn-atlas').addEventListener('click', () => downloadArtifact('atlas'));
  $('#btn-frames').addEventListener('click', () => downloadArtifact('frames'));
  $('#btn-sheet').addEventListener('click', () => downloadArtifact('fx-parameters'));
  $('#btn-manifest').addEventListener('click', () => downloadArtifact('manifest'));
  $('#btn-rerun').addEventListener('click', () => startRun({ from: 0 }));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#drawer').hidden) {
      closeDrawer();
      e.stopPropagation();
    }
  });

  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin) return;
    const msg = event.data;
    if (!msg || msg.v !== 1 || typeof msg.type !== 'string') return;
    if (!msg.type.startsWith('gah:')) return;
    switch (msg.type) {
      case 'gah:init':
        applyTheme(msg.payload?.theme);
        applyParams({ params: msg.payload?.params, explicit: msg.payload?.explicit }, { initial: true });
        applyBackground();
        applyUpstream(msg.payload?.upstream);
        if (msg.payload?.prompt) {
          $('#prompt').value = msg.payload.prompt;
          updateCount();
        }
        break;
      case 'gah:upstream':
        applyUpstream(msg.payload?.upstream);
        break;
      case 'gah:params':
        applyParams(msg.payload);
        break;
      case 'gah:visibility':
        if (msg.payload?.visible) {
          fitCanvas();
        } else {
          pause();
        }
        break;
      case 'gah:reset':
        resetAll();
        break;
      case 'gah:run':
        if (msg.payload?.prompt) {
          $('#prompt').value = msg.payload.prompt;
          updateCount();
        }
        startRun({ from: 0 });
        break;
      default:
        break;
    }
  });
}

function applyTheme(theme) {
  if (!theme) return;
  Object.entries(theme).forEach(([k, v]) => {
    if (typeof v === 'string' && k.startsWith('--')) {
      document.documentElement.style.setProperty(k, v);
    }
  });
}

function resetAll() {
  cancelRun();
  S.runId = null;
  S.running = false;
  clearInterval(progressTimer);
  S.artifacts = [];
  S.startedAt = 0;
  S.stepIndex = -1;
  S.staleFrom = null;
  S.pendingStale = null;
  renderArtifacts();
  renderLogsEmpty();
  resetSteps(0);
  updateProgress(0, 'Idle · 待机');
  $('#logcount').textContent = '0';
  $('#resultbar').hidden = true;
  $('#m-seed').textContent = '—';
  resetVisual();
  hideBanner();
  closeDrawer();
  setView(S.params.F02 === 'spec' ? 'spec' : 'atlas', { silent: true });
  if (S.upstream) showEmpty(true, 'ready');
  else showEmpty(true, 'missing');
  setRunEnabled();
  toast('已重置');
}

/* ------------------------------ 启动 ------------------------------ */
function init() {
  buildChips();
  buildRail();
  renderLogsEmpty();
  renderArtifacts();
  bindEvents();
  updateCount();
  updateProgress(0, 'Idle · 待机');
  $('#prompt').value = EXAMPLES[0];
  updateCount();
  applyBackground();
  showEmpty(true, 'missing');
  $('#transport').hidden = true;
  $('#filmstrip').hidden = true;
  setView('atlas', { silent: true });
  setRunEnabled();

  const hasParent = window.parent !== window;
  if (!hasParent) {
    S.inited = true;
    setRunEnabled();
    $('#runhint').textContent = '独立运行 · 需从工作台接入上游产物';
  } else {
    setTimeout(() => {
      if (!S.inited) {
        S.inited = true;
        setRunEnabled();
      }
    }, 3200);
  }

  const mod = $('#mod');
  if ('ResizeObserver' in window) {
    let frame = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(reportHeight);
    });
    ro.observe(mod);
  }
  const stage = $('#stage');
  if ('ResizeObserver' in window && stage) {
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(fitCanvas._raf || 0);
      fitCanvas._raf = requestAnimationFrame(fitCanvas);
    });
    ro.observe(stage);
  }
  window.addEventListener('load', reportHeight);
  window.addEventListener('resize', fitCanvas);
  fitCanvas();
  reportHeight();

  post('gah:ready', {
    lineId: 'fx',
    version: '0.1.0',
    modes: ['atlas', 'spec'],
    needsUpstream: ['character', 'item']
  });
}

init();
