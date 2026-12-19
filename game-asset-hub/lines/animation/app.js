/* ------------------------------------------------------------------
   角色动画模块控制器
   只通过 postMessage 与外壳通信；上游角色产物由 gah:init / gah:upstream 下发
------------------------------------------------------------------ */
import { EXAMPLES, STEPS, QA_ITEMS } from './data/copy.js';
import { createRng, seedFrom, sha256Hex, formatBytes } from '../../shared/mock/deterministic.js';
import { Viewer } from '../character/render/viewer.js';
import { buildSkeleton, buildMesh } from '../character/render/humanoid.js';
import { computeWeights } from '../character/render/skinning.js';
import { renderStill } from '../character/render/soft.js';
import { sampleClip } from './render/clips.js';
import { getProvider } from '../../shared/providers/registry.js';
import { runPipeline } from './pipeline/step-runner.js';
import { deriveClipSpec } from './pipeline/steps/s1-clip-spec.js';
import { CancelledError } from './pipeline/errors.js';
import { STEP_DURATION } from './pipeline/plan.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const DEFAULT_PARAMS = {
  G06: 'paper', G07: 0, G08: 'glb',
  A01: 'all', A02: 1, A03: '30', A04: 'slash', A05: 'standard', A06: 'breath'
};

const ICONS = {
  parse: '<path d="M3.5 4h9M3.5 7.5h9M3.5 11h5.5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>',
  sketch: '<path d="M3 13l.9-3.4 6.7-6.7 2.5 2.5-6.7 6.7L3 13zM9.4 4l2.5 2.5" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>',
  rig: '<circle cx="8" cy="3.4" r="1.5" fill="none" stroke="currentColor" stroke-width="1.1"/><circle cx="8" cy="12.6" r="1.5" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M8 4.9v6.2M5.6 8h4.8" stroke="currentColor" stroke-width="1.1"/>',
  mesh: '<path d="M8 2.2 13.5 5.3v5.4L8 13.8 2.5 10.7V5.3zM2.5 5.3 8 8.4l5.5-3.1M8 8.4v5.4" fill="none" stroke="currentColor" stroke-width="1.05"/>',
  topo: '<path d="M2.5 6h11M2.5 10h11M6 2.5v11M10 2.5v11" fill="none" stroke="currentColor" stroke-width="1"/>',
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
  upstreamKey: null,
  rigReady: false,
  cameraReady: false,
  prepareToken: 0,
  running: false,
  cancelled: false,
  runId: null,
  startedAt: 0,
  stepIndex: -1,
  artifacts: [],
  skeleton: null,
  mesh: null,
  weights: null,
  clips: null,
  clipName: null,
  clipSpec: null,
  motionPlan: null,
  footLock: null,
  qa: null,
  summary: null,
  manifest: null,
  staleFrom: null,
  pendingStale: null,
  seed: 0,
  previewVisible: true,
  reduced: window.matchMedia('(prefers-reduced-motion: reduce)').matches
};

const sleepers = new Set();
let progressTimer = 0;
let viewer = null;
let transportTimer = 0;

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

/* ------------------------------ 上游 ------------------------------ */
function upstreamSignature(upstream) {
  if (!upstream?.spec) return '';
  const spec = upstream.spec;
  return JSON.stringify([
    upstream.assetId, spec.heightCm, spec.headRatio, spec.bodyType,
    spec.budgetTris, spec.hair?.style, spec.pose,
    upstream.rig?.standard || spec.rigStandard, upstream.rig?.bones?.length
  ]);
}

function applyUpstream(upstream) {
  // 只有角色线完整跑完（含 gah:done 的 rig / summary）才算可用上游；S1 的局部 SPEC 不足以空跑
  const next = upstream && upstream.spec && (upstream.rig || upstream.summary) ? upstream : null;
  const prevKey = S.upstreamKey;
  const nextKey = upstreamSignature(next);
  S.upstream = next;
  S.upstreamKey = nextKey;
  renderUpstream();
  if (!next) {
    S.rigReady = false;
    setRunEnabled();
    if (!S.clips) showEmpty(true, 'missing');
    return;
  }
  if (S.rigReady && prevKey === nextKey) {
    setRunEnabled();
    return;
  }
  if (S.clips && prevKey && prevKey !== nextKey) {
    showBanner({
      kind: 'info',
      code: 'UPSTREAM_UPDATED',
      message: '上游角色已更新，当前动作仍基于旧骨架。建议从 S1 重跑以对齐新契约。',
      actions: [
        { id: 'rerun-upstream', label: '重跑全流程' },
        { id: 'dismiss', label: '保留当前' }
      ]
    });
  }
  prepareRig();
}

function prepareRig() {
  if (!S.upstream?.spec) return;
  const token = ++S.prepareToken;
  S.rigReady = false;
  setRunEnabled();
  const bar = $('#upstream');
  if (bar) bar.dataset.state = 'loading';
  const text = $('#upstream-text');
  if (text) text.textContent = '正在读取角色骨架、绑定姿态与蒙皮…';
  setTimeout(() => {
    if (token !== S.prepareToken) return;
    const spec = S.upstream.spec;
    S.skeleton = buildSkeleton(spec);
    S.mesh = buildMesh(spec, S.skeleton, 'game');
    S.weights = computeWeights(S.mesh, S.skeleton);
    S.rigReady = true;
    if (viewer) {
      viewer.setMesh(S.mesh);
      viewer.setSkeleton(S.skeleton);
      viewer.setMode('blockout');
      viewer.setOverlay({ bones: false, wire: false, weights: false });
      viewer.setVisible(S.previewVisible);
      if (!S.cameraReady) {
        // 动画比静态资产更依赖侧向可读性，默认给一个偏侧的 3/4 机位
        viewer.camera.yaw = 0.9;
        viewer.camera.pitch = 0.07;
        viewer.camera.zoom = 1.12;
        viewer.dirty = true;
        S.cameraReady = true;
      }
    }
    setRunEnabled();
    renderUpstream();
    $('#m-bones').textContent = String(S.skeleton.bones.length);
    if (!S.clips) {
      showEmpty(true, 'ready');
      setHud([`${fmt(S.mesh.tris)} tris`, `${S.skeleton.bones.length} 骨骼`, (S.upstream.rig?.standard || spec.rigStandard || '').toUpperCase()]);
      if (!viewer?.available) renderStatic('bind');
    }
  }, 0);
}

function renderUpstream() {
  const bar = $('#upstream');
  if (!bar) return;
  const btnCharacter = $('#btn-character');
  const btnRig = $('#btn-rig');
  if (!S.upstream) {
    bar.dataset.state = 'missing';
    $('#upstream-text').textContent = window.parent === window
      ? '独立打开时没有外壳缓存的上游角色产物；请从工作台进入，或在角色线完成后回到动画线。'
      : '等待单人角色线的骨架与蒙皮产物。动画线不会空跑，先完成角色线再回来。';
    if (btnCharacter) btnCharacter.hidden = false;
    if (btnRig) btnRig.hidden = true;
    $('#railhint').textContent = '先完成单人角色线，再生成动作。';
    return;
  }
  bar.dataset.state = 'ready';
  const summary = S.upstream.summary || {};
  const spec = S.upstream.spec || {};
  const bones = S.upstream.rig?.bones?.length || S.skeleton?.bones?.length;
  const standard = (S.upstream.rig?.standard || spec.rigStandard || 'humanoid24').toUpperCase();
  const parts = [
    S.upstream.assetId || '角色产物',
    S.upstream.name || summary.name || spec.subject || '角色',
    standard,
    bones ? `${bones} 骨` : '',
    summary.tris ? `${fmt(summary.tris)} tris` : '',
    summary.heightCm ? `${summary.heightCm} cm` : ''
  ].filter(Boolean);
  $('#upstream-text').textContent = `已接入 · ${parts.join(' · ')}`;
  if (btnCharacter) btnCharacter.hidden = true;
  if (btnRig) btnRig.hidden = false;
  $('#railhint').textContent = '角色骨架已就绪，选择示例或输入动作描述后运行。';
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
  $('#logs').innerHTML = '<li class="logs__empty">等待运行 · 每步会输出骨架映射、步态参数、脚部锁定与循环校验结果。<br><b>SEED</b> 相同则动作一致。</li>';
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
    host.innerHTML = '<li class="artifacts__empty">产物会按步骤出现，点击可查看动作清单、QA 与接触表。</li>';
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

/* ------------------------------ 视口 ------------------------------ */
function initViewer() {
  const canvas = $('#gl');
  viewer = new Viewer(canvas);
  if (!viewer.available) {
    canvas.hidden = true;
    $('#staticview').hidden = false;
    setHud([]);
    $$('.tools button').forEach((b) => { b.disabled = true; });
    return;
  }
  viewer.onAction = (action) => {
    if (action === 'toggle-play') {
      const playing = viewer.playing;
      $('#btn-play').textContent = playing ? 'Ⅱ' : '▶';
      $('#btn-play').setAttribute('aria-pressed', String(playing));
      toast(playing ? '播放动作' : '暂停动作');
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
  // WebGL 不可用时这条说明必须一直可见
  if (viewer && !viewer.available) list.unshift('WebGL 不可用 · 已启用静态预览');
  if (!list.length) {
    hud.hidden = true;
    return;
  }
  hud.hidden = false;
  hud.innerHTML = list.map((i) => `<span>${i}</span>`).join('');
}

function showEmpty(show, mode = 'missing') {
  const empty = $('#empty');
  empty.hidden = !show;
  if (!show) return;
  const title = $('#empty-title');
  const desc = $('#empty-desc');
  const cta = $('#empty-cta');
  if (mode === 'missing') {
    title.textContent = '先接入角色骨架';
    desc.textContent = '动画线承接角色线的骨架、绑定姿态与尺度；没有角色产物时不会空跑。';
    cta.hidden = false;
  } else {
    title.textContent = '骨架已接入 · 待生成动作';
    desc.textContent = '点击“生成动作”，会依次完成解析、匹配、重定向、脚部锁定、循环校验与导出。';
    cta.hidden = true;
  }
}

function renderStatic(kind) {
  if (!S.mesh || !S.skeleton) return;
  const clip = kind !== 'bind' ? S.clips?.find((c) => c.name === kind) : null;
  const phase = { idle: 0.28, walk: 0.3, run: 0.28, attack: 0.5 }[kind] || 0.3;
  const pose = clip ? sampleClip(clip, clip.duration * phase) : null;
  const canvas = $('#staticCanvas');
  renderStill(canvas, S.mesh, {
    pose, skeleton: S.skeleton, yaw: 0.86, pitch: 0.07, zoom: 1.1, background: true
  });
  $('#staticview').hidden = false;
  $('#gl').hidden = true;
  $('#staticnote').textContent = clip
    ? `WebGL 不可用 · 静态关键帧 · ${clip.label}`
    : 'WebGL 不可用 · 静态绑定姿态';
  setHud(clip
    ? [`${clip.label} · ${clip.duration.toFixed(2)}s`, `${clip.frames.length} 帧`]
    : [`${fmt(S.mesh.tris)} tris`, `${S.skeleton.bones.length} 骨骼`]);
}

/* ------------------------------ 片段与播放 ------------------------------ */
function currentClip() {
  return S.clips?.find((c) => c.name === S.clipName) || null;
}

function enableClipButtons(clips) {
  const names = new Set((clips || []).map((c) => c.name));
  $$('.clips [data-clip]').forEach((btn) => {
    btn.disabled = !names.has(btn.dataset.clip);
  });
}

function selectClip(name, { autoPlay = true } = {}) {
  const clip = S.clips?.find((c) => c.name === name);
  if (!clip) {
    toast('该片段尚未生成');
    return;
  }
  S.clipName = name;
  $$('.clips [data-clip]').forEach((btn) => {
    const on = btn.dataset.clip === name;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-pressed', String(on));
  });
  if (viewer?.available) {
    viewer.poseProvider = (t) => sampleClip(clip, t);
    viewer.setMode('anim');
    viewer.idleTime = 0;
    viewer.playIdle(autoPlay);
    viewer.setVisible(S.previewVisible);
  } else {
    renderStatic(name);
  }
  $('#transport').hidden = false;
  const scrub = $('#scrub');
  scrub.max = String(clip.duration);
  scrub.value = '0';
  scrub.disabled = !viewer?.available;
  $('#btn-play').disabled = !viewer?.available;
  $('#t-time').textContent = `0.00 / ${clip.duration.toFixed(2)}s`;
  $('#t-clip').textContent = clip.en || name.toUpperCase();
  $('#btn-play').textContent = autoPlay ? 'Ⅱ' : '▶';
  $('#btn-play').setAttribute('aria-pressed', String(autoPlay));
  $('#vpmeta').textContent = `${clip.label} · ${clip.duration.toFixed(2)}s · ${clip.frames.length} 帧`;
  announce(`预览切换到${clip.label}`);
}

function togglePlay() {
  const clip = currentClip();
  if (!clip) return;
  if (!viewer?.available) {
    toast('静态预览不可播放，接入 WebGL 后可播放');
    return;
  }
  const next = !viewer.playing;
  if (next && !clip.loop && viewer.idleTime >= clip.duration) viewer.idleTime = 0;
  viewer.playIdle(next);
  $('#btn-play').textContent = next ? 'Ⅱ' : '▶';
  $('#btn-play').setAttribute('aria-pressed', String(next));
  toast(next ? `播放${clip.label}` : `暂停${clip.label}`);
}

function updateTransport() {
  const clip = currentClip();
  if (!clip || !viewer?.available) return;
  let t = viewer.idleTime;
  if (clip.loop) t %= clip.duration;
  else if (t > clip.duration) t = clip.duration;
  if (!clip.loop && viewer.playing && viewer.idleTime >= clip.duration) {
    viewer.playIdle(false);
    $('#btn-play').textContent = '▶';
    $('#btn-play').setAttribute('aria-pressed', 'false');
  }
  $('#t-time').textContent = `${t.toFixed(2)} / ${clip.duration.toFixed(2)}s`;
  const scrub = $('#scrub');
  if (document.activeElement !== scrub) scrub.value = String(t);
}

function bindTransport() {
  $('#btn-play').addEventListener('click', togglePlay);
  $('#scrub').addEventListener('input', (e) => {
    const clip = currentClip();
    if (!clip || !viewer?.available) return;
    const t = Number(e.target.value);
    viewer.playIdle(false);
    $('#btn-play').textContent = '▶';
    $('#btn-play').setAttribute('aria-pressed', 'false');
    viewer.idleTime = t;
    const pose = sampleClip(clip, t);
    if (pose) viewer.setPose(pose);
    $('#t-time').textContent = `${t.toFixed(2)} / ${clip.duration.toFixed(2)}s`;
  });
  transportTimer = setInterval(updateTransport, 120);
}

/* ------------------------------ 参数 ------------------------------ */
function applyParams(payload, { initial = false } = {}) {
  if (!payload) return;
  const prevBg = S.params.G06;
  if (payload.params) S.params = { ...S.params, ...payload.params };
  if (Array.isArray(payload.explicit)) S.explicit = payload.explicit;
  if (S.params.G06 !== prevBg) applyBackground();
  if (initial) {
    S.inited = true;
    setRunEnabled();
  }
  if (!initial && payload.apply === 'next' && S.clips && Number.isInteger(payload.staleFrom)) {
    const from = payload.staleFrom;
    if (from >= 0 && from < STEPS.length) {
      if (S.running) {
        // 运行中改参只记录，等本次产物落地后再提示，避免提示被运行态覆盖
        S.pendingStale = S.pendingStale == null ? from : Math.min(S.pendingStale, from);
        return;
      }
      markParamsStale(from);
    }
  }
}

function markParamsStale(from) {
  // 多次改参时保留最早的受影响步骤，避免漏跑上游
  S.staleFrom = S.staleFrom == null ? from : Math.min(S.staleFrom, from);
  const start = S.staleFrom;
  STEPS.forEach((s, i) => {
    if (i >= start) setStepState(s.id, 'stale');
  });
  showBanner({
    kind: 'warn',
    code: 'PARAMS_CHANGED',
    message: `参数已变更，${STEPS[start].id}–S6 需要重跑；上游角色契约与已有产物保留。`,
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
  const can = S.inited && S.rigReady && !S.running;
  run.disabled = !can;
  if (S.running) {
    $('#runhint').textContent = '流水线运行中…';
  } else if (!S.inited) {
    $('#runhint').textContent = '等待外壳初始化…';
  } else if (!S.upstream) {
    $('#runhint').textContent = '需要先完成单人角色线';
  } else if (!S.rigReady) {
    $('#runhint').textContent = '正在读取角色骨架…';
  } else {
    $('#runhint').textContent = '6 步 · 约 7 秒 · 本地模拟';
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

async function startRun({ from = 0 } = {}) {
  if (S.running) return;
  if (!S.inited) {
    toast('模块尚未收到外壳参数');
    return;
  }
  if (!S.upstream?.spec) {
    showBanner({
      kind: 'warn',
      code: 'UPSTREAM_MISSING',
      message: '动画线需要角色线的骨架与蒙皮。先完成一次单人角色线运行，再回来生成动作。',
      actions: [
        { id: 'go-character', label: '去跑单人角色线' },
        { id: 'dismiss', label: '稍后' }
      ]
    });
    toast('先完成单人角色线');
    return;
  }
  if (!S.rigReady) {
    toast('正在读取角色骨架，请稍候');
    return;
  }
  const prompt = $('#prompt').value.trim();
  if (!prompt) {
    toast('先写一句动作描述');
    $('#prompt').focus();
    return;
  }

  // 局部重跑要带回上游产物；缺了就退回到能覆盖缺口的起点
  let fallbackReason = '';
  if (from > 0) {
    const lack = [];
    if (from >= 2 && !S.clipSpec) lack.push('CLIP_SPEC');
    if (from >= 3 && (!S.skeleton || !S.mesh)) lack.push('RIG');
    if (from >= 4 && !S.clips?.length) lack.push('CLIPS');
    if (from >= 5 && !S.footLock) lack.push('FOOTLOCK');
    if (lack.length) {
      fallbackReason = `缺少上游产物 ${lack.join('/')}`;
      from = 0;
    }
  }

  if (from === 0) {
    S.artifacts = [];
    S.clips = null;
    S.clipName = null;
    S.clipSpec = null;
    S.motionPlan = null;
    S.footLock = null;
    S.qa = null;
    S.summary = null;
    S.manifest = null;
    renderArtifacts();
    renderLogsEmpty();
    resetSteps(0);
    $('#resultbar').hidden = true;
    $('#transport').hidden = true;
    enableClipButtons(null);
    $$('.clips [data-clip]').forEach((b) => b.classList.remove('is-active'));
    if (viewer?.available) {
      viewer.poseProvider = null;
      viewer.playIdle(false);
      viewer.setMode('blockout');
      viewer.setSkeleton(S.skeleton);
      viewer.setOverlay({ bones: false, wire: false, weights: false });
    }
    showEmpty(false);
    $('#m-clips').textContent = '—';
    $('#m-duration').textContent = '—';
    $('#m-frames').textContent = '—';
    $('#m-qa').textContent = '—';
    setHud([`${fmt(S.mesh.tris)} tris`, `${S.skeleton.bones.length} 骨骼`, '待生成动作']);
  } else {
    const startIdx = from;
    S.artifacts = S.artifacts.filter((a) => STEPS.findIndex((s) => s.id === a.step) < startIdx);
    renderArtifacts();
    resetSteps(from);
    $('#resultbar').hidden = true;
  }

  hideBanner();
  S.running = true;
  S.cancelled = false;
  S.prompt = prompt;
  S.runId = 'run_' + Date.now().toString(36) + Math.floor(Math.random() * 999).toString(36);
  S.startedAt = performance.now();
  S.staleFrom = null;
  S.pendingStale = null;
  const seed = (Number(S.params.G07) > 0 ? Number(S.params.G07) : seedFrom(prompt + JSON.stringify(S.params))) >>> 0;
  S.seed = seed;
  if (from > 0 && S.clipSpec) {
    // 局部重跑时按当前参数刷新 ClipSpec，否则会沿用旧攻击类型 / 帧率
    S.clipSpec = deriveClipSpec({
      upstream: S.upstream, params: S.params, explicit: S.explicit, prompt, seed
    });
  }

  setRunEnabled();
  $('#run').dataset.state = 'running';
  $('#run').querySelector('.runbtn__label').textContent = '流水线运行中';
  $('#cancel').hidden = false;
  $('#railhint').hidden = true;
  $('#m-seed').textContent = String(seed);
  $('#m-qa').textContent = '—';
  if (from === 0) {
    pushLog('SYS', `种子 ${seed} · 上游 ${S.upstream.assetId || '角色产物'} · 参数签名 ${sha256Hex(JSON.stringify(S.params)).slice(0, 8)}`);
    if (fallbackReason) pushLog('WARN', `${fallbackReason}，已改为从 S1 重跑`);
  } else {
    pushLog('SYS', `从 ${STEPS[from].id} 重跑 · 复用上游角色契约与已完成片段`);
  }

  const ctx = {
    runId: S.runId,
    prompt,
    params: { ...S.params },
    explicit: [...S.explicit],
    seed,
    rng: createRng(seed, prompt),
    artifacts: S.artifacts,
    provider: getProvider('animation'),
    upstream: S.upstream,
    get cancelled() { return S.cancelled; },
    // 局部重跑时把上游产物带进上下文，步骤之间只认 ctx
    skeleton: S.skeleton,
    mesh: S.mesh,
    weights: S.weights,
    clips: S.clips,
    clipSpec: S.clipSpec,
    motionPlan: S.motionPlan,
    footLock: S.footLock,
    mapping: S.mapping,
    qa: S.qa,
    summary: S.summary,
    manifest: S.manifest,
    ui: {
      setRig: ({ skeleton, mesh, weights }) => {
        S.skeleton = skeleton;
        S.mesh = mesh;
        S.weights = weights;
        viewer?.setMesh(mesh);
        viewer?.setSkeleton(skeleton);
        $('#m-bones').textContent = String(skeleton.bones.length);
        setHud([`${fmt(mesh.tris)} tris`, `${skeleton.bones.length} 骨骼`, '骨架已对齐']);
        if (!viewer?.available) renderStatic('bind');
      },
      setClips: (clips) => {
        S.clips = clips;
        enableClipButtons(clips);
        $('#m-clips').textContent = String(clips.length);
        $('#m-duration').textContent = `${clips.reduce((sum, c) => sum + c.duration, 0).toFixed(2)}s`;
        $('#m-frames').textContent = String(clips.reduce((sum, c) => sum + c.frames.length, 0));
      },
      setResult: (result) => {
        S.qa = result.qa;
        S.summary = result.summary;
        S.manifest = result.manifest;
        S.clips = result.clips;
        renderResultBar(result);
        const pass = result.qa.checks.filter((c) => c.status === 'pass').length;
        $('#m-qa').textContent = `${pass}/${result.qa.checks.length}`;
        $('#m-clips').textContent = String(result.clips.length);
        $('#m-duration').textContent = `${result.summary.duration.toFixed(2)}s`;
        $('#m-frames').textContent = String(result.summary.frames);
        $('#m-bones').textContent = String(result.summary.bones);
        $('#m-seed').textContent = String(result.summary.seed);
        selectClip('idle', { autoPlay: true });
        setHud([`${result.summary.clips} 片段`, `${result.summary.fps} fps`, `${pass}/${result.qa.checks.length} QA`]);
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
    S.running = false;
    clearInterval(progressTimer);
    $('#cancel').hidden = true;
    $('#run').dataset.state = 'idle';
    S.clipSpec = ctx.clipSpec;
    S.motionPlan = ctx.motionPlan;
    S.skeleton = ctx.skeleton || S.skeleton;
    S.mesh = ctx.mesh || S.mesh;
    S.weights = ctx.weights || S.weights;
    S.clips = ctx.clips || S.clips;
    S.footLock = ctx.footLock;
    S.mapping = ctx.mapping;
    S.qa = ctx.qa;
    S.summary = ctx.summary;
    S.manifest = ctx.manifest;
    setRunEnabled();
    if (result.blocked) return;
    if (S.pendingStale != null) {
      const pending = S.pendingStale;
      S.pendingStale = null;
      markParamsStale(pending);
    }
    $('#run').querySelector('.runbtn__label').textContent = S.qa ? '再生成一次' : '生成动作';
    if (S.qa) {
      updateProgress(100, '完成 · 本地代理');
      post('gah:done', {
        runId: S.runId,
        label: '本地动画代理',
        summary: S.summary,
        manifest: { schema: S.manifest.schema, assetId: S.manifest.assetId, artifacts: S.manifest.artifacts.length },
        qa: { status: S.qa.status, blockers: S.qa.blockers, warns: S.qa.warns },
        upstream: {
          from: 'animation',
          assetId: S.manifest.assetId,
          name: S.summary?.name,
          spec: S.clipSpec,
          summary: S.summary,
          seed: S.seed,
          at: Date.now()
        }
      });
      announce('动作生成完成，可在视口切换片段播放');
    }
  } catch (err) {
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
    console.error('[animation] run failed', err);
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
  $('#resultnote').textContent = `${summary.name} · ${summary.clips} 片段 · ${summary.fps} fps · ${summary.frames} 帧 · QA ${pass}/${qa.checks.length}${exportEnabled ? '' : ' · 导出已停用'}`;
  announce(`动作生成完成：${summary.name}`);
  if (qa.status === 'blocker') {
    showBanner({
      kind: 'error',
      code: 'QA_BLOCKER',
      message: 'QA 存在阻断项，导出按钮已停用。可查看 QA 列表定位问题，或调整参数后重跑。',
      actions: [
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

function openRigDrawer() {
  if (!S.upstream?.spec) return;
  const spec = S.upstream.spec;
  const rig = S.upstream.rig || {};
  const data = {
    schema: 'gah.character-rig/1',
    sourceAssetId: S.upstream.assetId || '',
    standard: rig.standard || spec.rigStandard,
    bindPose: rig.bindPose || spec.pose,
    bones: (rig.bones || []).map((b) => ({ name: b.name, parent: b.parent, length: b.length })),
    heightCm: spec.heightCm,
    headRatio: spec.headRatio,
    bodyType: spec.bodyType,
    unit: spec.unit || 'cm',
    forward: spec.forward || '+z',
    origin: spec.origin || 'foot'
  };
  $('#drawer-kicker').textContent = 'UPSTREAM · RIG';
  $('#drawer-title').textContent = '上游骨架契约';
  $('#drawerBody').innerHTML = `
    <pre>${escapeHtml(JSON.stringify(data, null, 2))}</pre>
    <div class="drawer__meta">
      <span class="tag">${data.standard || '—'}</span>
      <span class="tag">${data.bones.length || '—'} 骨</span>
      <span class="tag">${data.bindPose || '—'}</span>
    </div>
    <div class="drawer__section"><button class="btn btn--sm btn--ghost" data-close-drawer>关闭</button></div>`;
  $('#drawerBody').querySelectorAll('[data-close-drawer]').forEach((btn) => {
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
  $('#empty-cta').addEventListener('click', () => {
    post('gah:request-line', { suggestedLineId: 'character', prompt: '' });
  });
  $('#btn-rig').addEventListener('click', openRigDrawer);

  $$('.clips [data-clip]').forEach((btn) => {
    btn.addEventListener('click', () => selectClip(btn.dataset.clip, { autoPlay: true }));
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
      toast('骨架尚未接入');
      return;
    }
    const next = !viewer.overlay.bones;
    viewer.setOverlay({ bones: next });
    e.currentTarget.setAttribute('aria-pressed', String(next));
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

  $('#btn-clips').addEventListener('click', () => downloadArtifact('clips'));
  $('#btn-sheet').addEventListener('click', () => downloadArtifact('contact-sheet'));
  $('#btn-manifest').addEventListener('click', () => downloadArtifact('manifest'));
  $('#btn-rerun').addEventListener('click', () => startRun({ from: 0 }));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#drawer').hidden) {
      closeDrawer();
      e.stopPropagation();
    }
  });

  bindTransport();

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
        S.previewVisible = !!msg.payload?.visible;
        if (viewer) viewer.setVisible(S.previewVisible);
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
  S.clips = null;
  S.clipName = null;
  S.clipSpec = null;
  S.motionPlan = null;
  S.footLock = null;
  S.qa = null;
  S.summary = null;
  S.manifest = null;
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
  $('#transport').hidden = true;
  enableClipButtons(null);
  $$('.clips [data-clip]').forEach((b) => {
    b.classList.remove('is-active');
    b.setAttribute('aria-pressed', 'false');
  });
  $('#m-clips').textContent = '—';
  $('#m-duration').textContent = '—';
  $('#m-frames').textContent = '—';
  $('#m-qa').textContent = '—';
  $('#m-seed').textContent = '—';
  $('#vpmeta').textContent = '';
  hideBanner();
  closeDrawer();
  if (viewer) {
    viewer.poseProvider = null;
    viewer.playIdle(false);
    viewer.setMode('blockout');
    if (S.skeleton) viewer.setSkeleton(S.skeleton);
    viewer.setVisible(true);
    setHud(S.mesh ? [`${fmt(S.mesh.tris)} tris`, `${S.skeleton?.bones?.length || 0} 骨骼`] : []);
  }
  if (S.upstream) {
    showEmpty(true, 'ready');
    $('#gl').hidden = false;
    if (!viewer?.available) renderStatic('bind');
  } else {
    showEmpty(true, 'missing');
  }
  $('#m-bones').textContent = S.skeleton ? String(S.skeleton.bones.length) : '—';
  setRunEnabled();
  toast('已重置');
}

/* ------------------------------ 启动 ------------------------------ */
function init() {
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
  showEmpty(true, 'missing');
  $('#transport').hidden = true;
  setRunEnabled();

  const hasParent = window.parent !== window;
  if (!hasParent) {
    S.inited = true;
    setRunEnabled();
    $('#runhint').textContent = '独立运行 · 需从工作台接入角色产物';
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
    let rafId = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(reportHeight);
    });
    ro.observe(mod);
  }
  window.addEventListener('load', reportHeight);
  reportHeight();

  post('gah:ready', {
    lineId: 'animation',
    version: '0.1.0',
    modes: ['retarget', 'footlock', 'anim'],
    needsUpstream: ['character']
  });
}

init();
