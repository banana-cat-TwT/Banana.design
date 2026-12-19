/* ------------------------------------------------------------------
   单人角色模块控制器
   只通过 postMessage 与外壳通信；可直接单独打开运行
------------------------------------------------------------------ */
import { EXAMPLES, STEPS, QA_ITEMS } from './data/copy.js';
import { createRng, seedFrom, sha256Hex, formatBytes } from '../../shared/mock/deterministic.js';
import { Viewer } from './render/viewer.js';
import { getProvider } from '../../shared/providers/registry.js';
import { runPipeline } from './pipeline/step-runner.js';
import { CancelledError } from './pipeline/errors.js';
import { STEP_DURATION } from './pipeline/plan.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const DEFAULT_PARAMS = {
  G01: 'stylized', G02: 'moss', G03: 'standard', G04: '2048', G05: 'pc',
  G06: 'paper', G07: 0, G08: 'glb', G09: 'three', G10: false,
  C01: 'ranger', C02: 'female', C03: 7, C04: 'standard', C05: 'a', C06: 'medium',
  C07: 'tied', C08: '#d8b79a', C09: '#7d8a72', C10: '#b55631', C11: 'light',
  C12: 'basic12', C13: 'humanoid24', C14: 'idle', C15: 'cartoon', C16: 15000,
  C17: 'quads', C18: 'cm', C19: '+z', C20: 'foot'
};

const ICONS = {
  parse: '<path d="M3.5 4h9M3.5 7.5h9M3.5 11h5.5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>',
  sketch: '<path d="M3 13l.9-3.4 6.7-6.7 2.5 2.5-6.7 6.7L3 13zM9.4 4l2.5 2.5" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>',
  mesh: '<path d="M8 2.2 13.5 5.3v5.4L8 13.8 2.5 10.7V5.3zM2.5 5.3 8 8.4l5.5-3.1M8 8.4v5.4" fill="none" stroke="currentColor" stroke-width="1.05"/>',
  topo: '<path d="M2.5 6h11M2.5 10h11M6 2.5v11M10 2.5v11" fill="none" stroke="currentColor" stroke-width="1"/>',
  rig: '<circle cx="8" cy="3.4" r="1.5" fill="none" stroke="currentColor" stroke-width="1.1"/><circle cx="8" cy="12.6" r="1.5" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M8 4.9v6.2M5.6 8h4.8" stroke="currentColor" stroke-width="1.1"/>',
  tex: '<path d="M8 2.2c2.6 3.3 4 5.2 4 6.9a4 4 0 0 1-8 0c0-1.7 1.4-3.6 4-6.9z" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M6.4 9.6a1.7 1.7 0 0 0 1.6 1.7" fill="none" stroke="currentColor" stroke-width="1"/>',
  export: '<path d="M8 2.4v7.2M5.4 7.2 8 9.8l2.6-2.6M3 11.2v2.4h10v-2.4" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>'
};

const TYPE_ICON = {
  json: '<path d="M6.2 3.2C4.8 3.2 4.4 4 4.4 5.2v1.4c0 1-.5 1.4-1.2 1.4.7 0 1.2.4 1.2 1.4v1.4c0 1.2.4 2 1.8 2M9.8 3.2c1.4 0 1.8.8 1.8 2v1.4c0 1 .5 1.4 1.2 1.4-.7 0-1.2.4-1.2 1.4v1.4c0 1.2-.4 2-1.8 2" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>',
  image: '<rect x="2.8" y="3.4" width="10.4" height="9.2" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M3.4 10.6 6.4 7.8l2.2 2.1 1.7-1.5 2.3 2.4" fill="none" stroke="currentColor" stroke-width="1"/><circle cx="6" cy="6" r=".9" fill="currentColor"/>',
  model: '<path d="M8 2.4 13.2 5.3v5.4L8 13.6 2.8 10.7V5.3zM2.8 5.3 8 8.2l5.2-2.9M8 8.2v5.4" fill="none" stroke="currentColor" stroke-width="1.05"/>',
  text: '<path d="M4 3.4h8M4 6.6h8M4 9.8h5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>',
  zip: '<rect x="3.4" y="3" width="9.2" height="10" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M8 3v2M8 6v2M8 9v2" stroke="currentColor" stroke-width="1.1"/>'
};

const S = {
  inited: false,
  params: { ...DEFAULT_PARAMS },
  explicit: [],
  prompt: '',
  running: false,
  cancelled: false,
  runId: null,
  startedAt: 0,
  stepIndex: -1,
  artifacts: [],
  logs: [],
  spec: null,
  concept: null,
  conceptApplied: 'A',
  blockout: null,
  gameMesh: null,
  topology: null,
  skeleton: null,
  rig: null,
  textures: null,
  materials: null,
  qa: null,
  summary: null,
  manifest: null,
  staleFrom: null,
  previewMode: 'idle',
  reduced: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  faults: new Set(),
  faultMode: 'once',
  dev: false,
  pendingParams: null,
  lastRunParams: null
};

const sleepers = new Set();
let progressTimer = 0;
let viewer = null;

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

function raf(fn) {
  requestAnimationFrame(() => requestAnimationFrame(fn));
}

/* ------------------------------ 初始化 ------------------------------ */
function buildChips() {
  const host = $('#chips');
  host.innerHTML = EXAMPLES.map((e, i) => `<button type="button" data-example="${i}">${e}</button>`).join('');
  host.querySelectorAll('[data-example]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const text = EXAMPLES[Number(btn.dataset.example)];
      $('#prompt').value = text;
      updateCount();
      startRun({ from: 0 });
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
  $('#logs').innerHTML = `<li class="logs__empty">等待运行 · 每步会输出解析结果、真实数值与警告。<br><b>SEED</b> 相同则结果一致。</li>`;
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
  const nearBottom = list.parentElement.scrollHeight - list.parentElement.scrollTop - list.parentElement.clientHeight < 60;
  list.appendChild(li);
  if (list.children.length > 200) list.removeChild(list.firstElementChild);
  $('#logcount').textContent = String(list.querySelectorAll('.log').length);
  if (nearBottom) {
    list.parentElement.scrollTop = list.parentElement.scrollHeight;
    $('#tobottom').hidden = true;
  } else {
    $('#tobottom').hidden = false;
  }
}

function renderArtifacts() {
  const host = $('#artifacts');
  $('#artcount').textContent = String(S.artifacts.length);
  if (!S.artifacts.length) {
    host.innerHTML = '<li class="artifacts__empty">产物会按步骤出现，点击可查看贴图、JSON 与 QA。</li>';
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
      data: base.id === 'spec' ? base.data : undefined
    }
  });
  return base;
}

/* ------------------------------ 视口 ------------------------------ */
function initViewer() {
  const canvas = $('#gl');
  viewer = new Viewer(canvas);
  if (!viewer.available) {
    canvas.hidden = true;
    setHud([]);
    $$('.tools button').forEach((b) => { b.disabled = true; });
    $$('.modes button').forEach((b) => {
      if (b.dataset.mode !== 'concept') b.disabled = true;
    });
    return;
  }
  viewer.onAction = (action) => {
    if (action === 'toggle-play') {
      toast(viewer.playing ? '播放待机' : '暂停待机');
    }
  };
  applyBackground();
}

function applyBackground() {
  const bg = S.params.G06 || 'paper';
  const vp = $('#viewport');
  vp.dataset.bg = bg;
  viewer?.setBackground(bg === 'paper' ? 'paper' : 'dark');
}

function setHud(items) {
  const hud = $('#hud');
  const list = [...(items || [])];
  // WebGL 不可用时这条说明必须一直可见，不能被后续统计信息顶掉
  if (viewer && !viewer.available) list.unshift('WebGL 不可用 · 已启用静态预览');
  if (!list.length) {
    hud.hidden = true;
    return;
  }
  hud.hidden = false;
  hud.innerHTML = list.map((i) => `<span>${i}</span>`).join('');
}

function showEmpty(show) {
  $('#empty').hidden = !show;
}

function setModeButtons(mode) {
  $$('.modes button').forEach((b) => {
    const available = modeAvailable(b.dataset.mode);
    b.disabled = !available;
    b.classList.toggle('is-active', b.dataset.mode === mode);
    b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  });
}

function modeAvailable(mode) {
  if (mode !== 'concept' && viewer && !viewer.available) return false;
  if (mode === 'concept') return !!S.concept;
  if (mode === 'blockout') return !!S.blockout;
  if (mode === 'material') return !!S.gameMesh;
  if (mode === 'rig') return !!S.rig;
  if (mode === 'anim') return !!S.rig && !!S.textures;
  return false;
}

function setPreviewMode(mode, { manual = false } = {}) {
  if (!modeAvailable(mode)) {
    if (manual) toast('该阶段的产物还没生成');
    return;
  }
  S.previewMode = mode;
  const concept = $('#concept');
  const showConcept = mode === 'concept';
  concept.hidden = !showConcept;
  $('#gl').hidden = showConcept;
  if (viewer) {
    viewer.setVisible(!showConcept);
    if (!showConcept) viewer.setMode(mode === 'anim' ? 'anim' : mode);
    viewer.playIdle(mode === 'anim' && !!S.rig);
    viewer.overlay.bones = mode === 'rig';
    viewer.overlay.weights = false;
    if (mode === 'rig') viewer.setOverlay({ bones: true, wire: true });
    if (mode === 'material') viewer.setOverlay({ bones: false, wire: false });
    if (mode === 'blockout') viewer.setOverlay({ bones: false, wire: false });
    if (mode === 'anim') viewer.setOverlay({ bones: false, wire: false });
    $('#posebar').hidden = mode !== 'rig';
    $('#tool-bones').setAttribute('aria-pressed', String(mode === 'rig'));
    $('#tool-weights').setAttribute('aria-pressed', 'false');
    $('#tool-wire').setAttribute('aria-pressed', String(mode === 'rig'));
    $('#weightlegend').hidden = true;
  }
  if (manual) {
    setModeButtons(mode);
    announce(`预览切换到 ${mode}`);
  }
  if (mode !== 'concept') $('#empty').hidden = true;
}

function renderConceptPager() {
  const host = $('#conceptPager');
  if (!S.concept) {
    host.innerHTML = '';
    return;
  }
  host.innerHTML = ['A', 'B', 'C'].map((id) =>
    `<button type="button" data-candidate="${id}" aria-pressed="${S.concept.selected === id}">${id}</button>`
  ).join('');
  host.querySelectorAll('[data-candidate]').forEach((btn) => {
    btn.addEventListener('click', () => selectCandidate(btn.dataset.candidate));
  });
}

function renderConceptView() {
  if (!S.concept) return;
  const canvas = $('#conceptCanvas');
  const sel = S.concept.selected;
  const src = sel === 'A' ? S.concept.sheet : S.concept.canvases[sel === 'B' ? 1 : 2];
  canvas.width = src.width;
  canvas.height = src.height;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, src.width, src.height);
  ctx.drawImage(src, 0, 0);
  renderConceptPager();
}

function selectCandidate(id) {
  if (!S.concept || S.running) return;
  if (S.concept.selected === id) return;
  S.concept.selected = id;
  renderConceptView();
  if (S.qa && S.conceptApplied !== id) {
    showBanner({
      kind: 'info',
      code: 'CONCEPT_SELECTED',
      message: `已选候选 ${id}${id === 'B' ? '（重装）' : id === 'C' ? '（修长）' : '（标准）'}。用此版本重跑 S3–S7 会重建体块与后续产物。`,
      actions: [
        { id: 'apply-concept', label: '重跑 S3–S7' },
        { id: 'dismiss', label: '仅预览' }
      ]
    });
  }
}

/* ------------------------------ 参数 ------------------------------ */
function applyParams(payload, { initial = false } = {}) {
  if (!payload) return;
  const prevBg = S.params.G06;
  if (payload.params) S.params = { ...S.params, ...payload.params };
  if (Array.isArray(payload.explicit)) S.explicit = payload.explicit;
  if (S.params.G06 !== prevBg) applyBackground();
  if (!initial && S.params.G06 !== prevBg) applyBackground();
  if (initial) {
    S.inited = true;
    $('#run').disabled = false;
    $('#runhint').textContent = '7 步 · 约 9 秒 · 本地模拟';
  }
  if (!initial && payload.apply === 'next' && S.qa && Number.isInteger(payload.staleFrom)) {
    const from = payload.staleFrom;
    if (from >= 0 && from < STEPS.length) {
      // 多次改参时保留最早的受影响步骤，避免漏跑上游
      S.staleFrom = S.staleFrom == null ? from : Math.min(S.staleFrom, from);
      const start = S.staleFrom;
      STEPS.forEach((s, i) => {
        if (i >= start) setStepState(s.id, 'stale');
      });
      showBanner({
        kind: 'warn',
        code: 'PARAMS_CHANGED',
        message: `参数已变更，${STEPS[start].id}–S7 需要重跑；上游产物保留。`,
        actions: [
          { id: 'rerun-stale', label: `从 ${STEPS[start].id} 重跑` },
          { id: 'dismiss', label: '稍后' }
        ]
      });
      $('#resultbar').hidden = true;
    }
  }
}

/* ------------------------------ Banner ------------------------------ */
let bannerActions = null;

function showBanner({ kind = 'warn', code = '', message = '', actions = [] }) {
  const el = $('#banner');
  el.hidden = false;
  el.dataset.kind = kind;
  el.innerHTML = `
    <span class="banner__code">${code}</span>
    <span class="banner__msg">${message}</span>
    <div class="banner__actions"></div>`;
  const host = el.querySelector('.banner__actions');
  bannerActions = actions;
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
  bannerActions = null;
  S.staleFrom = null;
}

function runBannerAction(id) {
  if (id === 'dismiss') {
    hideBanner();
    return;
  }
  if (id === 'retry-step') {
    hideBanner();
    startRun({ from: 3 });
    return;
  }
  if (id === 'rerun-stale') {
    const from = S.staleFrom ?? 0;
    hideBanner();
    startRun({ from });
    return;
  }
  if (id === 'force') {
    hideBanner();
    startRun({ from: S.spec?.subjectType === 'beast' ? 2 : 1, forceHumanoid: true });
    return;
  }
  if (id === 'item') {
    hideBanner();
    post('gah:request-line', { suggestedLineId: 'item', prompt: $('#prompt').value.trim() });
    return;
  }
  if (id === 'overview') {
    hideBanner();
    post('gah:request-line', { suggestedLineId: 'character', prompt: '' });
    toast('打开外壳的「全链路总览」可查看规划线');
    return;
  }
  if (id === 'back') {
    hideBanner();
    toast('在描述框修改后重新运行');
    $('#prompt').focus();
    return;
  }
  if (id === 'show-qa') {
    hideBanner();
    openArtifact('qa');
    return;
  }
  if (id === 'rerun-export') {
    hideBanner();
    startRun({ from: 6 });
    return;
  }
  if (id === 'apply-concept') {
    const variant = S.concept?.selected || 'A';
    S.conceptApplied = variant;
    S.spec.silhouette = variant === 'B'
      ? { shoulder: 1.06, hip: 1.03 }
      : variant === 'C' ? { shoulder: 0.94, hip: 0.97 } : { shoulder: 1, hip: 1 };
    hideBanner();
    startRun({ from: 2 });
  }
}

/* ------------------------------ 运行 ------------------------------ */
function takeFault(key) {
  if (!S.dev || !S.faults.has(key)) return false;
  if (S.faultMode === 'persist') return true;
  S.faults.delete(key);
  return true;
}

function makeSleep() {
  return function sleep(ms) {
    const scaled = S.reduced ? Math.max(20, Math.min(140, ms * 0.06)) : ms;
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

function endStep(stepId) {
  clearInterval(progressTimer);
  const i = STEPS.findIndex((s) => s.id === stepId);
  updateProgress(((i + 1) / STEPS.length) * 100);
}

function finishStep(stepId, state) {
  endStep(stepId);
  setStepState(stepId, state);
  const step = STEPS.find((s) => s.id === stepId);
  const i = STEPS.findIndex((s) => s.id === stepId);
  post('gah:state', {
    status: 'running', stepIndex: i, stepId,
    progress: (i + 1) / STEPS.length, runId: S.runId
  });
  if (step) updateProgress(((i + 1) / STEPS.length) * 100, `${step.id} ${step.name} · ${state === 'warn' ? '有建议' : '完成'}`);
}

function failStep(stepId, err) {
  clearInterval(progressTimer);
  setStepState(stepId, 'error');
  const step = STEPS.find((s) => s.id === stepId);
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
  setStepState(stepId, info.code === 'TOPO_NON_MANIFOLD' ? 'error' : 'warn');
  updateProgress(((i + 0.4) / STEPS.length) * 100, `${stepId} · 已暂停`);
  $('#run').disabled = false;
  $('#run').dataset.state = 'idle';
  $('#run').querySelector('.runbtn__label').textContent = '重新运行';
  $('#cancel').hidden = true;
  showBanner({
    kind: info.code === 'BRIEF_NOT_CHARACTER' || info.code === 'TOPO_NON_MANIFOLD' ? 'error' : 'warn',
    code: info.code,
    message: info.message,
    actions: info.actions || []
  });
  post('gah:state', {
    status: 'blocked', stepIndex: i, stepId, progress: (i + 0.4) / STEPS.length, runId: S.runId
  });
  post('gah:error', { code: info.code, message: info.message, stepId, runId: S.runId });
}

async function startRun({ from = 0, forceHumanoid = false } = {}) {
  if (S.running) return;
  const prompt = $('#prompt').value.trim();
  if (!prompt) {
    toast('先写一句角色描述');
    $('#prompt').focus();
    return;
  }
  if (!S.inited) {
    toast('模块尚未收到外壳参数');
    return;
  }

  // 局部重跑要带回上游产物；缺了就退回到能覆盖缺口的起点，而不是让后面的步骤拿到 undefined
  let fallbackReason = '';
  if (from > 0) {
    const lack = [];
    if (from >= 2 && !S.spec) lack.push('SPEC');
    if (from >= 3 && !S.skeleton) lack.push('BIND');
    if (from >= 4 && !S.gameMesh) lack.push('MESH');
    if (from >= 6 && !S.textures) lack.push('TEX');
    if (from >= 6 && !S.rig) lack.push('RIG');
    if (lack.length) {
      fallbackReason = `缺少上游产物 ${lack.join('/')}`;
      from = 0;
    }
  }

  if (from === 0) {
    S.artifacts = [];
    S.concept = null;
    S.blockout = null;
    S.gameMesh = null;
    S.topology = null;
    S.skeleton = null;
    S.rig = null;
    S.textures = null;
    S.materials = null;
    S.qa = null;
    S.summary = null;
    S.manifest = null;
    S.spec = null;
    S.conceptApplied = 'A';
    S.logs = [];
    S.artifacts = [];
    renderArtifacts();
    renderLogsEmpty();
    resetSteps(0);
    $('#resultbar').hidden = true;
    $('#concept').hidden = true;
    $('#conceptPager').innerHTML = '';
    $('#hud').hidden = true;
    showEmpty(true);
    viewer?.clear?.();
    setModeButtons('');
    updateProgress(0, '准备中');
  } else {
    S.artifacts = S.artifacts.filter((a) => {
      const idx = STEPS.findIndex((s) => s.id === a.step);
      return idx < from;
    });
    renderArtifacts();
    resetSteps(from);
    $('#resultbar').hidden = true;
    if (from <= 2) {
      S.gameMesh = null;
      S.rig = null;
      S.textures = null;
      S.qa = null;
      S.summary = null;
    }
  }

  hideBanner();
  S.running = true;
  S.cancelled = false;
  S.prompt = prompt;
  S.runId = 'run_' + Date.now().toString(36) + Math.floor(Math.random() * 999).toString(36);
  S.startedAt = performance.now();
  S.lastRunParams = { ...S.params };
  S.forceHumanoid = forceHumanoid;
  S.staleFrom = null;

  const seed = (Number(S.params.G07) > 0 ? Number(S.params.G07) : seedFrom(prompt + JSON.stringify(S.params))) >>> 0;
  S.seed = seed;

  $('#run').disabled = true;
  $('#run').dataset.state = 'running';
  $('#run').querySelector('.runbtn__label').textContent = '流水线运行中';
  $('#cancel').hidden = false;
  $('#railhint').hidden = true;
  if (from === 0) {
    $('#empty p').textContent = '流水线运行中…';
    $('#empty span').textContent = 'S1 完成后先出现概念候选，随后自动切换到白模与材质。';
    showEmpty(true);
  } else {
    showEmpty(false);
  }

  if (from === 0) {
    pushLog('SYS', `种子 ${seed} · 参数签名 ${sha256Hex(JSON.stringify(S.params)).slice(0, 8)}`);
    if (fallbackReason) pushLog('WARN', `${fallbackReason}，已改为从 S1 重跑`);
    $('#m-seed').textContent = String(seed);
    $('#m-qa').textContent = '—';
    $('#m-name').textContent = '生成中…';
    $('#m-tris').textContent = '—';
    $('#m-bones').textContent = '—';
    $('#m-tex').textContent = '—';
  } else {
    pushLog('SYS', `从 ${STEPS[from].id} 重跑 · 复用上游产物`);
  }

  const ctx = {
    runId: S.runId,
    prompt,
    params: { ...S.params },
    explicit: [...S.explicit],
    seed,
    rng: createRng(seed, prompt),
    artifacts: S.artifacts,
    provider: getProvider('character'),
    get cancelled() { return S.cancelled; },
    forceHumanoid,
    faultMode: S.faultMode,
    spec: S.spec,
    // 局部重跑时把上游产物带进上下文，步骤之间只认 ctx
    skeleton: S.skeleton,
    gameMesh: S.gameMesh,
    topology: S.topology,
    rig: S.rig,
    textures: S.textures,
    materials: S.materials,
    summary: S.summary,
    ui: {
      setConcept: (data) => {
        S.concept = data;
        renderConceptView();
        setPreviewMode('concept');
        setModeButtons('concept');
        $('#empty').hidden = true;
      },
      setBlockout: ({ mesh, skeleton, proportions }) => {
        S.blockout = { mesh, skeleton, proportions };
        viewer?.setMesh(mesh);
        viewer?.setSkeleton?.(skeleton);
        S.skeleton = skeleton;
        S.concept = S.concept || null;
        setPreviewMode('blockout');
        setModeButtons('blockout');
        setHud([`${proportions.heightCm} cm`, `${fmt(mesh.tris)} tris`, proportions.headRatio + ' 头身']);
        $('#m-name').textContent = '白模体块';
        $('#m-tris').textContent = fmt(mesh.tris);
        $('#m-bones').textContent = String(skeleton.bones.length);
        $('#vpmeta').textContent = `${proportions.heightCm}cm · ${fmt(mesh.tris)}tris`;
      },
      setTopo: ({ mesh, stats }) => {
        S.gameMesh = mesh;
        S.topology = stats;
        viewer?.setMesh(mesh);
        viewer?.setSkeleton?.(S.skeleton);
        setPreviewMode('material');
        setModeButtons('material');
        setHud([`${fmt(stats.tris)} / ${fmt(mesh.budget)} tris`, `${stats.islands} UV 岛`, `${stats.texelDensityPxPerCm} px/cm`]);
        $('#m-tris').textContent = fmt(stats.tris);
        $('#m-name').textContent = '拓扑完成';
        $('#vpmeta').textContent = `${fmt(stats.tris)}tris · UV ${stats.islands}`;
      },
      setRig: ({ skeleton, rig }) => {
        S.skeleton = skeleton;
        S.rig = rig;
        viewer?.setSkeleton(skeleton);
        setPreviewMode('rig');
        setModeButtons('rig');
        setHud([`${skeleton.bones.length} 骨骼`, `${rig.maxInfluences} 影响/顶点`, skeleton.standard.toUpperCase()]);
        $('#m-bones').textContent = String(skeleton.bones.length);
        $('#m-name').textContent = '绑定完成';
      },
      setTextures: ({ textures, materials }) => {
        S.textures = textures;
        S.materials = materials;
        viewer?.setTexture(textures.albedo);
        setPreviewMode('material');
        setModeButtons('material');
        setHud([`${materials.texSize} px`, `${materials.slots.length} 材质槽`, `${materials.channels.length} 通道`]);
        $('#m-tex').textContent = `${materials.texSize}px`;
        $('#m-name').textContent = '材质完成';
      },
      setResult: (result) => {
        S.qa = result.qa;
        S.summary = result.summary;
        S.manifest = result.manifest;
        renderResultBar(result);
        const pass = result.qa.checks.filter((c) => c.status === 'pass').length;
        $('#m-qa').textContent = `${pass}/${result.qa.checks.length}`;
        $('#m-name').textContent = result.summary.name;
        $('#m-tris').textContent = fmt(result.summary.tris);
        $('#m-bones').textContent = String(result.summary.bones);
        $('#m-seed').textContent = String(result.summary.seed);
        setPreviewMode('anim');
        setModeButtons('anim');
        setHud([`${result.summary.qaPass}/${result.summary.qaTotal} QA`, `${result.summary.heightCm} cm`, result.summary.name]);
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
    takeFault,
    elapsed: () => performance.now() - S.startedAt,
    force: false
  };

  try {
    const result = await runPipeline(ctx, { fromIndex: from });
    S.running = false;
    clearInterval(progressTimer);
    $('#cancel').hidden = true;
    $('#run').dataset.state = 'idle';
    $('#run').disabled = false;
    S.spec = ctx.spec;
    if (result.blocked) {
      return;
    }
    $('#run').querySelector('.runbtn__label').textContent = S.qa ? '再生成一次' : '一键生成';
    if (S.qa) {
      updateProgress(100, '完成 · 本地代理');
      post('gah:done', {
        runId: S.runId,
        summary: S.summary,
        manifest: { schema: S.manifest.schema, assetId: S.manifest.assetId, artifacts: S.manifest.artifacts.length },
        qa: { status: S.qa.status, blockers: S.qa.blockers, warns: S.qa.warns },
        // 下游动画线只依赖这份冻结契约：规格、骨架命名/绑定姿态、尺度与摘要
        upstream: {
          from: 'character',
          assetId: S.manifest.assetId,
          name: S.summary?.name,
          spec: S.spec,
          rig: S.rig ? {
            standard: S.rig.standard,
            bones: S.rig.bones,
            bindPose: S.rig.bindPose,
            maxInfluences: S.rig.maxInfluences
          } : null,
          summary: S.summary,
          seed: S.seed,
          params: S.lastRunParams,
          at: Date.now()
        }
      });
      announce('流水线完成，产物已生成');
    }
  } catch (err) {
    S.running = false;
    clearInterval(progressTimer);
    $('#cancel').hidden = true;
    $('#run').disabled = false;
    $('#run').dataset.state = 'idle';
    $('#run').querySelector('.runbtn__label').textContent = '再生成一次';
    if (err.name === 'CancelledError' || S.cancelled) {
      S.cancelled = false;
      pushLog('WARN', 'CANCELLED · 已取消，保留已完成步骤的产物');
      const current = STEPS[S.stepIndex];
      if (current) setStepState(current.id, 'warn');
      updateProgress(undefined, '已取消');
      $('#cancel').hidden = true;
      post('gah:state', { status: 'cancelled', stepIndex: S.stepIndex, progress: 0, runId: S.runId });
      toast('已取消运行');
      return;
    }
    pushLog('ERR', err.message || '运行失败');
    if (err.code === 'EXPORT_FAILED') {
      showBanner({
        kind: 'error',
        code: err.code,
        message: '导出连续失败，预览与 QA 已保留。可重跑 S7，或下载角色卡与 manifest。',
        actions: [
          { id: 'rerun-export', label: '重跑 S7' },
          { id: 'dismiss', label: '稍后' }
        ]
      });
    }
    toast('运行失败，请重试');
    console.error('[character] run failed', err);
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
  $('#resultnote').textContent = `${summary.name} · ${fmt(summary.tris)} tris · ${summary.bones} 骨 · QA ${pass}/${qa.checks.length}${exportEnabled ? '' : ' · 导出已停用'}`;
  $('#btn-card').disabled = false;
  $('#btn-manifest').disabled = false;
  announce(`生成完成：${summary.name}`);
  if (qa.status === 'blocker') {
    showBanner({
      kind: 'error',
      code: 'QA_BLOCKER',
      message: 'QA 存在阻断项，导出按钮已停用。可查看 QA 列表定位问题，或调整参数后重跑。',
      actions: [
        { id: 'show-qa', label: '查看 QA' },
        { id: 'dismiss', label: '忽略' }
      ]
    });
  } else if (qa.status === 'warn') {
    pushLog('WARN', 'QA_WARN · 存在建议修正项，导出仍可用');
  }
}

/* ------------------------------ 产物抽屉 ------------------------------ */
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
    content = `<p class="drawer__empty">逻辑产物：演示模式不生成真实二进制文件，仅保留路径、体积与哈希。接入真实服务后可下载。</p>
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

function renderQaList(qa) {
  if (!qa || !qa.checks) return '';
  return `<div class="qa-list">${qa.checks.map((c) => `
    <div class="qa-row" data-status="${c.status}">
      <b>${c.id}</b><span>${c.label}${c.hint ? ' · ' + c.hint : ''}</span><i>${c.value ?? ''}</i>
    </div>`).join('')}</div>`;
}

function closeDrawer() {
  $('#drawer').hidden = true;
  $('#drawerBody').innerHTML = '';
}

function downloadArtifact(id) {
  const a = S.artifacts.find((x) => x.id === id);
  if (!a || !a.downloadable) return;
  let url = '';
  let filename = a.path.split('/').pop();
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

  $$('.modes button').forEach((btn) => {
    btn.addEventListener('click', () => setPreviewMode(btn.dataset.mode, { manual: true }));
  });

  $('#tool-turntable').addEventListener('click', (e) => {
    if (!viewer) return;
    const next = !viewer.overlay.turntable;
    viewer.setOverlay({ turntable: next });
    e.currentTarget.setAttribute('aria-pressed', String(next));
  });
  $('#tool-wire').addEventListener('click', (e) => {
    if (!viewer?.mesh) return;
    const next = !viewer.overlay.wire;
    viewer.setOverlay({ wire: next });
    e.currentTarget.setAttribute('aria-pressed', String(next));
  });
  $('#tool-bones').addEventListener('click', (e) => {
    if (!S.skeleton || !viewer) {
      toast('骨骼尚未生成');
      return;
    }
    const next = !viewer.overlay.bones;
    viewer.setOverlay({ bones: next });
    e.currentTarget.setAttribute('aria-pressed', String(next));
    if (next) setPreviewMode('rig', { manual: true });
  });
  $('#tool-weights').addEventListener('click', (e) => {
    if (!S.rig || !viewer?.mesh?.skinIdx) {
      toast('蒙皮尚未生成');
      return;
    }
    const next = !viewer.overlay.weights;
    viewer.setOverlay({ weights: next });
    e.currentTarget.setAttribute('aria-pressed', String(next));
    $('#weightlegend').hidden = !next;
    if (next) setPreviewMode('rig', { manual: true });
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

  $$('.posebar [data-pose]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!viewer) return;
      viewer.applyTestPose(btn.dataset.pose);
      $$('.posebar [data-pose]').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      if (viewer.mode !== 'rig') setPreviewMode('rig');
    });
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

  $('#btn-card').addEventListener('click', () => downloadArtifact('character-card'));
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
        if (msg.payload?.prompt) {
          $('#prompt').value = msg.payload.prompt;
          updateCount();
        }
        break;
      case 'gah:params':
        applyParams(msg.payload);
        break;
      case 'gah:visibility':
        if (viewer) viewer.setVisible(!!msg.payload?.visible && S.previewMode !== 'concept');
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
  S.artifacts = [];
  S.concept = null;
  S.blockout = null;
  S.gameMesh = null;
  S.topology = null;
  S.skeleton = null;
  S.rig = null;
  S.textures = null;
  S.qa = null;
  S.summary = null;
  S.manifest = null;
  S.spec = null;
  S.logs = [];
  S.startedAt = 0;
  S.stepIndex = -1;
  renderArtifacts();
  renderLogsEmpty();
  resetSteps(0);
  updateProgress(0, 'Idle · 待机');
  $('#logcount').textContent = '0';
  $('#resultbar').hidden = true;
  $('#concept').hidden = true;
  $('#conceptPager').innerHTML = '';
  $('#hud').hidden = true;
  $('#weightlegend').hidden = true;
  $('#posebar').hidden = true;
  $('#empty').hidden = false;
  $('#empty p').textContent = '输入描述后开始生成';
  $('#empty span').textContent = '概念图 · 白模 · 拓扑 · 绑定 · 贴图 · 导出，全部本地程序化';
  $('#gl').hidden = false;
  $('#m-name').textContent = '—';
  $('#m-tris').textContent = '—';
  $('#m-bones').textContent = '—';
  $('#m-tex').textContent = '—';
  $('#m-seed').textContent = '—';
  $('#m-qa').textContent = '—';
  $('#vpmeta').textContent = '';
  hideBanner();
  closeDrawer();
  viewer?.clear?.();
  viewer?.setVisible(true);
  setModeButtons('');
  setPreviewMode('idle');
  $('#run').disabled = !S.inited;
  $('#run').dataset.state = 'idle';
  $('#run').querySelector('.runbtn__label').textContent = '一键生成';
  $('#railhint').hidden = false;
  toast('已重置');
}

/* ------------------------------ 启动 ------------------------------ */
function parseFaults() {
  const params = new URLSearchParams(location.search);
  S.dev = params.get('dev') === '1';
  const fault = params.get('fault');
  if (S.dev && fault) {
    fault.split(',').forEach((f) => S.faults.add(f.trim()));
    S.faultMode = params.get('persist') === '1' ? 'persist' : 'once';
  }
}

function init() {
  parseFaults();
  buildChips();
  buildRail();
  renderLogsEmpty();
  renderArtifacts();
  initViewer();
  bindEvents();
  updateCount();
  updateProgress(0, 'Idle · 待机');
  $('#prompt').value = EXAMPLES[0];
  updateCount();
  applyBackground();

  const hasParent = window.parent !== window;
  if (!hasParent) {
    S.inited = true;
    $('#run').disabled = false;
    $('#runhint').textContent = '独立运行 · 7 步 · 本地模拟';
  } else {
    $('#runhint').textContent = '等待外壳初始化…';
    setTimeout(() => {
      if (!S.inited) {
        S.inited = true;
        $('#run').disabled = false;
        $('#runhint').textContent = '7 步 · 约 9 秒 · 本地模拟';
      }
    }, 3200);
  }

  if (S.dev) {
    pushLog('SYS', `DEV 模式 · 故障注入 ${[...S.faults].join(', ') || '无'} · ${S.faultMode}`);
  }

  const mod = $('#mod');
  if ('ResizeObserver' in window) {
    let rafId = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(reportHeight);
    });
    ro.observe(mod);
  }
  window.addEventListener('load', reportHeight);
  reportHeight();

  post('gah:ready', { lineId: 'character', version: '0.1.0', modes: ['concept', 'blockout', 'material', 'rig', 'anim'] });
}

init();
