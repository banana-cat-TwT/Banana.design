/* ------------------------------------------------------------------
   装备 / 换装模块控制器
   只通过 postMessage 与外壳通信；角色 / 物品 / 动画上游由 gah:init / gah:upstream 下发
------------------------------------------------------------------ */
import { EXAMPLES, STEPS, QA_ITEMS, CLIP_LABEL, SLOT_LABEL, COVER_LABEL, STYLE_LABEL, MATERIAL_LABEL, WEAPON_LABEL } from './data/copy.js';
import { createRng, seedFrom, sha256Hex, formatBytes } from '../../shared/mock/deterministic.js';
import { Viewer } from '../character/render/viewer.js';
import { buildSkeleton, buildMesh } from '../character/render/humanoid.js';
import { computeWeights } from '../character/render/skinning.js';
import { buildClip, sampleClip } from '../animation/render/clips.js';
import { buildGear, mergeMeshes, bindClearance, checkClips } from './render/gear.js';
import { renderTryOnStill } from './render/sheet.js';
import { getProvider } from '../../shared/providers/registry.js';
import { runPipeline } from './pipeline/step-runner.js';
import { deriveEquipSpec } from './pipeline/steps/s1-equip-spec.js';
import { CancelledError } from './pipeline/errors.js';
import { STEP_DURATION } from './pipeline/plan.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const DEFAULT_PARAMS = {
  G06: 'paper', G07: 0, G08: 'glb',
  E01: 'all', E02: 'plate', E03: 'steel', E04: 1,
  E05: 'socket', E06: 'sword', E07: 'auto', E08: 1.2, E09: 'bundle'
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
  bodyMesh: null,
  weights: null,
  merged: null,
  clips: [],
  clipName: null,
  gear: null,
  fit: null,
  sockets: null,
  materialSheet: null,
  equipSpec: null,
  check: null,
  qa: null,
  summary: null,
  manifest: null,
  staleFrom: null,
  pendingStale: null,
  seed: 0,
  previewVisible: true,
  // 套装：同一副骨架下的多套装配，每套只覆盖差异字段，未覆盖的沿用面板基线
  outfits: [],
  activeOutfit: null,
  outfitSeq: 0,
  allRunning: false,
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
  post('gah:resize', { height: Math.ceil(mod.getBoundingClientRect().height + 2) });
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
  if (!up?.character?.spec) return '';
  const c = up.character;
  const a = up.animation?.spec || null;
  return JSON.stringify([
    c.assetId, c.spec.heightCm, c.spec.headRatio, c.spec.bodyType,
    c.spec.budgetTris, c.spec.hair?.style, c.spec.pose,
    c.rig?.standard || c.spec.rigStandard, c.rig?.bones?.length,
    a?.set, a?.fps, a?.speedScale, a?.attackType, a?.upperBody,
    up.item?.assetId || ''
  ]);
}

function applyUpstream(upstream) {
  // 只有角色线完整跑完（含骨架 / 摘要）才算可用上游；缺角色时不空跑
  const character = upstream?.character?.spec && (upstream.character.rig || upstream.character.summary)
    ? upstream.character
    : null;
  const next = {
    character,
    item: upstream?.item || null,
    animation: upstream?.animation?.spec ? upstream.animation : null
  };
  const prevKey = S.upstreamKey;
  const nextKey = upstreamSignature(next);
  S.upstream = next;
  S.upstreamKey = nextKey;
  renderUpstream();

  if (!character) {
    S.rigReady = false;
    setRunEnabled();
    showEmpty(true, 'missing');
    return;
  }
  if (S.rigReady && prevKey === nextKey) {
    setRunEnabled();
    return;
  }
  if (S.gear && prevKey && prevKey !== nextKey) {
    showBanner({
      kind: 'info',
      code: 'UPSTREAM_UPDATED',
      message: '上游角色或动画片段已更新，当前装备仍绑在旧骨架上。建议从 S1 重跑以对齐新契约。',
      actions: [
        { id: 'rerun-upstream', label: '重跑全流程' },
        { id: 'dismiss', label: '保留当前' }
      ]
    });
  }
  prepareRig();
}

function buildClipsFor(skeleton) {
  if (!skeleton) return [];
  const anim = S.upstream?.animation?.spec;
  const names = Array.isArray(anim?.clips) && anim.clips.length ? anim.clips.slice() : ['idle'];
  const opts = {
    speedScale: Number(anim?.speedScale) || 1,
    fps: Number(anim?.fps) || 30,
    attackType: anim?.attackType || 'slash',
    upperBody: anim?.upperBody || 'breath'
  };
  return names.map((n) => buildClip(n, skeleton, opts)).filter(Boolean);
}

function prepareRig() {
  if (!S.upstream?.character?.spec) return;
  const token = ++S.prepareToken;
  S.rigReady = false;
  setRunEnabled();
  const bar = $('#upstream');
  if (bar) bar.dataset.state = 'loading';
  const text = $('#upstream-text');
  if (text) text.textContent = '正在读取角色骨架、体型档案与挂点命名…';
  setTimeout(() => {
    if (token !== S.prepareToken) return;
    const spec = S.upstream.character.spec;
    S.skeleton = buildSkeleton(spec);
    S.bodyMesh = buildMesh(spec, S.skeleton, 'game');
    S.weights = computeWeights(S.bodyMesh, S.skeleton);
    S.clips = buildClipsFor(S.skeleton);
    S.merged = S.bodyMesh;
    S.rigReady = true;
    if (viewer) {
      viewer.setMesh(S.merged);
      viewer.setSkeleton(S.skeleton);
      viewer.setMode('blockout');
      viewer.setOverlay({ bones: false, wire: false, weights: false });
      viewer.setVisible(S.previewVisible);
      if (!S.cameraReady) {
        viewer.camera.yaw = 0.9;
        viewer.camera.pitch = 0.06;
        viewer.camera.zoom = 1.1;
        viewer.dirty = true;
        S.cameraReady = true;
      }
    }
    enableClipButtons(S.clips);
    if (!S.gear) {
      showEmpty(true, 'ready');
      setHud([`${fmt(S.bodyMesh.tris)} tris`, `${S.skeleton.bones.length} 骨骼`, '待生成装备']);
      if (S.clips.length) selectClip(S.clips[0].name, { autoPlay: true });
      if (!viewer?.available) renderStatic(S.clipName || 'idle');
    }
    setRunEnabled();
    renderUpstream();
    renderOutfits();
    if (S.inited) quickCheck({ log: false });
    $('#m-parts').textContent = '0';
    $('#m-sockets').textContent = '—';
    $('#m-tris').textContent = fmt(S.bodyMesh.tris);
    $('#m-clear').textContent = '—';
  }, 0);
}

function renderUpstream() {
  const bar = $('#upstream');
  if (!bar) return;
  const btnCharacter = $('#btn-character');
  const btnAnimation = $('#btn-animation');
  const btnRig = $('#btn-rig');
  const up = S.upstream;
  if (!up?.character) {
    bar.dataset.state = 'missing';
    $('#upstream-text').textContent = window.parent === window
      ? '独立打开时没有外壳缓存的上游角色产物；请从工作台进入，或在角色线完成后回到装备线。'
      : '等待单人角色线的骨架与体型契约。装备线不会空跑，先完成角色线再回来。';
    if (btnCharacter) btnCharacter.hidden = false;
    if (btnAnimation) btnAnimation.hidden = true;
    if (btnRig) btnRig.hidden = true;
    $('#railhint').textContent = '先完成单人角色线，再生成装备。';
    return;
  }
  const c = up.character;
  const spec = c.spec || {};
  const bones = c.rig?.bones?.length || S.skeleton?.bones?.length || 0;
  const standard = (c.rig?.standard || spec.rigStandard || 'humanoid24').toUpperCase();
  const parts = [
    c.assetId || '角色产物',
    c.name || spec.subject || '角色',
    standard,
    bones ? `${bones} 骨` : '',
    spec.heightCm ? `${spec.heightCm} cm` : ''
  ].filter(Boolean);
  const itemText = up.item
    ? `物品 ${up.item.name || up.item.assetId || '已接入'}`
    : '物品未接入（材质按参数派生）';
  const animText = up.animation
    ? `动画 ${(up.animation.spec.clips || []).length} 片段`
    : '动画未接入（仅待机校验）';
  bar.dataset.state = up.animation ? 'ready' : 'partial';
  $('#upstream-text').textContent = `已接入 · ${parts.join(' · ')} · ${itemText} · ${animText}`;
  if (btnCharacter) btnCharacter.hidden = true;
  if (btnAnimation) btnAnimation.hidden = !!up.animation;
  if (btnRig) btnRig.hidden = false;
  $('#railhint').textContent = up.animation
    ? '角色骨架已就绪，可叠加动画片段做穿模校验。'
    : '角色骨架已就绪；没有动画产物时将以待机姿态校验穿模。';
}

/* ------------------------------ 套装 ------------------------------ */
const OUTFIT_KEY = 'gah.equip.outfits.v1';
const OUTFIT_FIELDS = ['E01', 'E02', 'E03', 'E04', 'E06'];

function makeOutfit(name, overrides = {}) {
  S.outfitSeq += 1;
  return {
    id: 'of' + S.outfitSeq + '-' + Date.now().toString(36) + Math.floor(Math.random() * 99).toString(36),
    name,
    overrides: { ...overrides },
    result: null,
    preview: null
  };
}

function loadOutfits() {
  let list = null;
  try {
    const raw = localStorage.getItem(OUTFIT_KEY);
    list = raw ? JSON.parse(raw) : null;
  } catch {
    list = null;
  }
  if (Array.isArray(list) && list.length) {
    S.outfits = list.map((o, i) => makeOutfit(o.name || `套装 ${String.fromCharCode(65 + i)}`, o.overrides || {}));
    S.outfits.forEach((o, i) => {
      const saved = list[i];
      if (saved?.id) o.id = saved.id;
    });
    S.activeOutfit = S.outfits[0].id;
    return;
  }
  S.outfits = [makeOutfit('套装 A')];
  S.activeOutfit = S.outfits[0].id;
}

function activeOutfit() {
  return S.outfits.find((o) => o.id === S.activeOutfit) || S.outfits[0] || null;
}

/* 未覆盖的字段沿用面板基线：只做一套的人不需要额外操作 */
function outfitParams(o = activeOutfit()) {
  return { ...S.params, ...(o?.overrides || {}) };
}

function persistOutfits() {
  try {
    localStorage.setItem(OUTFIT_KEY, JSON.stringify(S.outfits.map((o) => ({
      id: o.id, name: o.name, overrides: o.overrides
    }))));
  } catch {
    /* 持久化失败时退回内存，套装仍可在本次会话使用 */
  }
}

function nextOutfitName() {
  const n = S.outfits.length;
  const letter = String.fromCharCode(65 + (n % 26));
  return `套装 ${letter}${n >= 26 ? Math.floor(n / 26) : ''}`;
}

function saveActiveResult() {
  const o = activeOutfit();
  if (!o) return;
  if (S.summary) {
    o.result = {
      spec: S.equipSpec, gear: S.gear, merged: S.merged, fit: S.fit, sockets: S.sockets,
      materialSheet: S.materialSheet, check: S.check, qa: S.qa, summary: S.summary,
      manifest: S.manifest, artifacts: S.artifacts
    };
  }
}

function loadResult(o) {
  const r = o?.result || null;
  S.equipSpec = r?.spec || null;
  S.gear = r?.gear || null;
  S.merged = r?.merged || S.bodyMesh;
  S.fit = r?.fit || null;
  S.sockets = r?.sockets || null;
  S.materialSheet = r?.materialSheet || null;
  S.check = r?.check || null;
  S.qa = r?.qa || null;
  S.summary = r?.summary || null;
  S.manifest = r?.manifest || null;
  S.artifacts = r?.artifacts || [];
}

/* 只把真正生成过的套装交给下游：没跑过的套不会冒充可用素材 */
function collectOutfits() {
  return S.outfits.map((o) => {
    const r = o.result;
    if (!r?.summary) return null;
    return {
      id: o.id,
      name: o.name,
      spec: r.spec,
      sockets: r.sockets,
      summary: r.summary,
      clearanceCm: r.summary.clearanceCm ?? fitMinClearance(r.fit),
      qa: { status: r.qa.status, pass: r.summary.qaPass, total: r.summary.qaTotal, checks: r.qa.checks },
      parts: r.summary.parts,
      artifacts: (r.artifacts || []).map((a) => ({ id: a.id, path: a.path, bytes: a.bytes, hash: a.hash })),
      at: Date.now()
    };
  }).filter(Boolean);
}

function fitMinClearance(fit) {
  const vals = (fit?.parts || []).map((p) => p.clearanceCm).filter((v) => Number.isFinite(v));
  return vals.length ? Math.min(...vals) : null;
}

function renderMeta() {
  const o = activeOutfit();
  $('#m-outfit').textContent = o?.name || '—';
  $('#m-parts').textContent = S.gear ? String(S.gear.parts.length) : '0';
  $('#m-sockets').textContent = S.sockets
    ? String(Array.isArray(S.sockets) ? S.sockets.length : (S.sockets.sockets?.length ?? 0))
    : '—';
  $('#m-tris').textContent = S.merged ? fmt(S.merged.tris) : (S.bodyMesh ? fmt(S.bodyMesh.tris) : '—');
  const clear = S.summary?.clearanceCm ?? fitMinClearance(S.fit);
  $('#m-clear').textContent = clear == null ? '—' : `${clear} cm`;
  $('#m-qa').textContent = S.summary ? `${S.summary.qaPass}/${S.summary.qaTotal}` : (o?.preview ? '预览' : '—');
}

function renderOutfits() {
  const host = $('#outfitlist');
  if (!host) return;
  host.innerHTML = S.outfits.map((o, i) => {
    const meta = o.result?.summary
      ? `QA ${o.result.summary.qaPass}/${o.result.summary.qaTotal}`
      : o.preview ? `间隙 ${o.preview.clearanceCm} cm` : '未生成';
    const state = o.result?.qa ? (o.result.qa.status === 'pass' ? 'done' : 'warn') : 'todo';
    return `<button class="outfit" type="button" role="tab" data-outfit="${o.id}"
      aria-pressed="${o.id === S.activeOutfit}" data-state="${state}"
      aria-label="${escapeHtml(o.name)}，${meta}">
      <span class="outfit__no">${String.fromCharCode(65 + (i % 26))}</span>
      <span class="outfit__name">${escapeHtml(o.name)}</span>
      <span class="outfit__meta">${meta}</span>
    </button>`;
  }).join('');
  host.querySelectorAll('[data-outfit]').forEach((btn) => {
    btn.addEventListener('click', () => setActiveOutfit(btn.dataset.outfit));
  });
  const locked = S.running;
  ['#outfit-add', '#outfit-copy', '#outfit-edit'].forEach((sel) => { $(sel).disabled = locked; });
  $('#outfit-del').disabled = locked || S.outfits.length <= 1;
  $('#outfit-all').disabled = locked || !S.rigReady;
  $('#outfit-note').textContent = S.outfits.length > 1
    ? `${S.outfits.length} 套共用同一副骨架与挂点契约，换套不影响动作与场景`
    : '同一副骨架可挂多套，换套不改角色与挂点';
  renderMeta();
}

/* 切换 / 新增 / 复制 / 删除时都重算间隙与逐帧穿模，结果按套装分开存 */
function quickCheck({ log = true } = {}) {
  const o = activeOutfit();
  if (!o || !S.skeleton || !S.bodyMesh || !S.inited) return;
  const params = outfitParams(o);
  const gear = buildGear({ skeleton: S.skeleton, params });
  const clearance = bindClearance(S.skeleton, gear);
  const vals = clearance.map((c) => c.clearanceCm).filter((v) => Number.isFinite(v));
  const minClear = vals.length ? Math.min(...vals) : 0;
  const threshold = Number(params.E08) || 1.2;
  const clipsForCheck = (S.clips || []).length ? S.clips : null;
  const check = clipsForCheck
    ? checkClips({ skeleton: S.skeleton, gear, clips: clipsForCheck, thresholdCm: threshold })
    : { penetrationCm: 0, frames: 0, samples: 0, perPart: [] };
  o.preview = {
    clearanceCm: Number(minClear.toFixed(2)),
    penetrationCm: check.penetrationCm,
    frames: check.frames,
    at: Date.now()
  };
  if (!o.result) {
    S.merged = mergeMeshes(S.bodyMesh, gear.mesh);
    S.gear = gear;
    S.fit = { parts: clearance.map((c) => ({ partId: c.partId, clearanceCm: c.clearanceCm })), preview: true };
    applyGearToView(S.merged, 'blockout');
  }
  renderMeta();
  if (!S.summary) $('#m-qa').textContent = check.penetrationCm > 0 ? '预览 · 穿透' : '预览 · 通过';
  renderOutfits();
  const pv = $('#of-preview');
  if (pv) pv.textContent = `间隙 ${o.preview.clearanceCm} cm · 穿透 ${check.penetrationCm} cm · ${check.frames} 帧`;
  if (log) pushLog('PREVIEW', `${o.name} · 间隙 ${o.preview.clearanceCm} cm · 穿透 ${check.penetrationCm} cm · 逐帧 ${check.frames}`);
}

function syncRunStateForActive() {
  const o = activeOutfit();
  renderMeta();
  renderArtifacts();
  if (S.summary) {
    renderResultBar({ summary: S.summary, qa: S.qa });
    updateProgress(100, `完成 · ${o.name} · 本地代理`);
    STEPS.forEach((s) => setStepState(s.id, 'done'));
    $('#m-seed').textContent = String(o.result?.spec?.seed ?? S.seed ?? '—');
  } else {
    $('#resultbar').hidden = true;
    updateProgress(0, 'Idle · 待机');
    resetSteps(0);
    $('#m-seed').textContent = '—';
  }
}

function setActiveOutfit(id, { silent = false } = {}) {
  if (id === S.activeOutfit) return;
  if (S.running) {
    toast('运行中不能切换套装');
    return;
  }
  saveActiveResult();
  S.activeOutfit = id;
  loadResult(activeOutfit());
  renderOutfits();
  syncRunStateForActive();
  refreshPreviewForActive();
  const o = activeOutfit();
  if (!silent) {
    toast(`已切换到 ${o.name}`);
    pushLog('SYS', `切换套装 ${o.name} · 复用同一副骨架与挂点契约${o.result ? ' · 读取该套的校验结果' : ' · 尚未生成'}`);
  }
  quickCheck();
}

function refreshPreviewForActive() {
  if (!viewer?.available) return;
  const mesh = S.merged || S.bodyMesh;
  if (!mesh) return;
  applyGearToView(mesh, S.summary ? 'anim' : 'blockout');
  if (S.summary && currentClip()) {
    viewer.poseProvider = (t) => sampleClip(currentClip(), t);
    viewer.playIdle(true);
  }
}

function addOutfit(mode = 'new') {
  if (S.running) return;
  if (!S.rigReady) {
    toast('先接入角色骨架再建套装');
    return;
  }
  saveActiveResult();
  const src = activeOutfit();
  const o = makeOutfit(mode === 'copy' ? `${src.name} 副本` : nextOutfitName(),
    mode === 'copy' ? { ...src.overrides } : {});
  S.outfits.push(o);
  persistOutfits();
  S.activeOutfit = o.id;
  loadResult(o);
  renderOutfits();
  syncRunStateForActive();
  refreshPreviewForActive();
  quickCheck();
  pushLog('SYS', `${mode === 'copy' ? '复制' : '新增'}套装 ${o.name} · 共用骨架与挂点契约 · ${mode === 'copy' ? '继承当前部件与材质' : '沿用面板参数'}`);
  toast(`${mode === 'copy' ? '已复制为' : '已新增'} ${o.name}`);
}

function deleteOutfit() {
  if (S.running || S.outfits.length <= 1) return;
  const o = activeOutfit();
  S.outfits = S.outfits.filter((x) => x.id !== o.id);
  persistOutfits();
  S.activeOutfit = S.outfits[0].id;
  loadResult(activeOutfit());
  renderOutfits();
  syncRunStateForActive();
  refreshPreviewForActive();
  quickCheck();
  pushLog('SYS', `删除套装 ${o.name} · 其余套装与角色骨架不受影响`);
  toast(`已删除 ${o.name}`);
}

function openOutfitEditor() {
  const o = activeOutfit();
  if (!o) return;
  const p = outfitParams(o);
  const seg = (field, table) => `<div class="seg">${Object.entries(table).map(([v, l]) =>
    `<button type="button" data-ofield="${field}" data-value="${v}" aria-pressed="${String(p[field]) === String(v)}">${l}</button>`).join('')}</div>`;
  $('#drawer-kicker').textContent = 'Outfit · 套装编辑';
  $('#drawer-title').textContent = `${o.name} · 部件与材质`;
  $('#drawerBody').innerHTML = `
    <div class="ofield"><span class="ofield__label">套装名称</span>
      <input type="text" id="of-name" value="${escapeHtml(o.name)}" maxlength="20"></div>
    <div class="ofield"><span class="ofield__label">覆盖部位</span>${seg('E01', COVER_LABEL)}</div>
    <div class="ofield"><span class="ofield__label">风格</span>${seg('E02', STYLE_LABEL)}</div>
    <div class="ofield"><span class="ofield__label">主材质</span>${seg('E03', MATERIAL_LABEL)}</div>
    <div class="ofield"><span class="ofield__label">武器</span>${seg('E06', WEAPON_LABEL)}</div>
    <div class="ofield"><span class="ofield__label">松紧（贴合倍率）</span>
      <div class="ofield__row">
        <input type="range" id="of-fit" min="0.94" max="1.12" step="0.01" value="${p.E04}">
        <span class="ofield__val" id="of-fit-val">${Number(p.E04).toFixed(2)}×</span>
      </div>
    </div>
    <p class="onote">每套只记录差异项：没改的字段继续跟随右侧参数面板。切套或改配置会立刻重算间隙与逐帧穿模，结果按套装分开记录，互不覆盖。</p>
    <div class="opreview" id="of-preview">${o.preview ? `间隙 ${o.preview.clearanceCm} cm · 穿透 ${o.preview.penetrationCm} cm` : '尚未校验'}</div>
    <div class="drawer__section"><h3>操作</h3><div style="display:flex;gap:6px;flex-wrap:wrap">
      <button class="btn btn--sm btn--primary" data-of-run type="button">生成这套</button>
      <button class="btn btn--sm btn--ghost" data-close-drawer type="button">关闭</button>
    </div></div>`;
  $('#drawer').hidden = false;
  $('#drawer').dataset.open = 'true';
  $('#drawerBody').querySelectorAll('[data-close-drawer]').forEach((btn) => {
    btn.addEventListener('click', closeDrawer);
  });
  reportHeight();
  $('#of-name').focus();
  $('#drawerBody').querySelectorAll('[data-ofield]').forEach((btn) => {
    btn.addEventListener('click', () => {
      o.overrides[btn.dataset.ofield] = btn.dataset.value;
      persistOutfits();
      quickCheck();
      openOutfitEditor();
    });
  });
  $('#of-fit').addEventListener('input', (e) => {
    $('#of-fit-val').textContent = `${Number(e.target.value).toFixed(2)}×`;
  });
  $('#of-fit').addEventListener('change', (e) => {
    o.overrides.E04 = Number(e.target.value);
    persistOutfits();
    quickCheck();
    openOutfitEditor();
  });
  $('#of-name').addEventListener('change', (e) => {
    const name = e.target.value.trim().slice(0, 20);
    if (!name) return;
    o.name = name;
    persistOutfits();
    renderOutfits();
    openOutfitEditor();
  });
  $('#drawerBody').querySelectorAll('[data-of-run]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeDrawer();
      startRun({ from: 0 });
    });
  });
}

/* 全部套装依次生成：每套独立跑完再切下一套，失败即停 */
async function runAllOutfits() {
  if (S.running || S.outfits.length <= 1) return;
  if (!S.upstream?.character || !S.rigReady) {
    toast('先接入角色骨架');
    return;
  }
  S.allRunning = true;
  renderOutfits();
  pushLog('SYS', `全部套装依次生成 · 共 ${S.outfits.length} 套 · 共用骨架与挂点契约`);
  const ids = S.outfits.map((o) => o.id);
  let ok = 0;
  for (const id of ids) {
    if (S.cancelled) break;
    if (id !== S.activeOutfit) setActiveOutfit(id, { silent: true });
    const done = await startRun({ from: 0 });
    if (!done) break;
    ok += 1;
  }
  S.allRunning = false;
  renderOutfits();
  pushLog(ok === ids.length ? 'OK' : 'WARN', `全部套装结束 · 完成 ${ok}/${ids.length} 套`);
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
  $('#logs').innerHTML = '<li class="logs__empty">等待运行 · 每步会输出槽位解析、体块、体型适配、挂点绑定、试穿与逐帧穿模校验。<br><b>SEED</b> 相同则装备一致。</li>';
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
    host.innerHTML = '<li class="artifacts__empty">产物会按步骤出现，点击可查看挂点契约、适配报告与穿模校验。</li>';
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
          <span class="artifact__meta">${a.outfitName ? `${escapeHtml(a.outfitName)} · ` : ''}${a.path} · ${formatBytes(a.bytes)}${a.downloadable ? ' · 可下载' : ''}</span>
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
    canvas: spec.canvas,
    outfit: S.activeOutfit,
    outfitName: activeOutfit()?.name || ''
  };
  if (spec.bytesOverride != null) base.bytes = spec.bytesOverride;
  else if (spec.bytes != null) base.bytes = spec.bytes;
  else if (spec.canvas) base.bytes = Math.round(spec.canvas.width * spec.canvas.height * 0.42 + 6400);
  else if (spec.data != null) base.bytes = new TextEncoder().encode(JSON.stringify(spec.data, null, 2)).length;
  else base.bytes = 0;

  if (spec.hashOverride) base.hash = spec.hashOverride;
  else if (spec.data != null) base.hash = 'sha256:' + sha256Hex(JSON.stringify(spec.data, null, 2));
  else if (spec.canvas) base.hash = 'sha256:' + sha256Hex(spec.path + ':' + canvasFingerprint(spec.canvas));
  else base.hash = 'sha256:' + sha256Hex(spec.path + ':' + base.bytes);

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
  $('#viewport').dataset.bg = bg;
  viewer?.setBackground(bg === 'paper' ? 'paper' : 'dark');
}

function setHud(items) {
  const hud = $('#hud');
  const list = [...(items || [])];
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
    desc.textContent = '装备要挂在角色骨架的挂点上，穿戴后跟着动作一起动；没有角色产物时不会空跑。';
    cta.hidden = false;
  } else {
    title.textContent = '骨架已接入 · 待生成装备';
    desc.textContent = '点击“生成装备”，会依次完成解析、白模、适配、挂点绑定、材质试穿与穿模校验。';
    cta.hidden = true;
  }
}

function renderStatic(kind) {
  if (!S.merged || !S.skeleton) return;
  const clip = kind && kind !== 'bind' ? S.clips.find((c) => c.name === kind) : null;
  const phase = { idle: 0.3, walk: 0.14, run: 0.12, attack: 0.42 }[kind] || 0.3;
  const canvas = renderTryOnStill(S.merged, S.skeleton, clip, phase);
  const target = $('#staticCanvas');
  target.width = canvas.width;
  target.height = canvas.height;
  target.getContext('2d').drawImage(canvas, 0, 0);
  $('#staticview').hidden = false;
  $('#gl').hidden = true;
  $('#staticnote').textContent = clip
    ? `WebGL 不可用 · 静态试穿帧 · ${clip.label}`
    : 'WebGL 不可用 · 静态绑定姿态';
  setHud(clip
    ? [`${clip.label} · ${clip.duration.toFixed(2)}s`, `${S.gear?.parts.length || 0} 部件`]
    : [`${fmt(S.merged.tris)} tris`, `${S.skeleton.bones.length} 骨骼`]);
}

/* ------------------------------ 片段与播放 ------------------------------ */
function currentClip() {
  return S.clips.find((c) => c.name === S.clipName) || null;
}

function enableClipButtons(clips) {
  const names = new Set((clips || []).map((c) => c.name));
  $$('.clips [data-clip]').forEach((btn) => {
    btn.disabled = !names.has(btn.dataset.clip);
  });
}

function selectClip(name, { autoPlay = true } = {}) {
  const clip = S.clips.find((c) => c.name === name);
  if (!clip) {
    toast('该片段尚未接入');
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
  $('#t-clip').textContent = name.toUpperCase();
  $('#btn-play').textContent = autoPlay ? 'Ⅱ' : '▶';
  $('#btn-play').setAttribute('aria-pressed', String(autoPlay));
  $('#vpmeta').textContent = `${clip.label} · ${clip.duration.toFixed(2)}s · ${clip.frames.length} 帧`;
  announce(`叠加动作切换到${clip.label}`);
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
  if (!initial && payload.apply === 'next' && S.gear && Number.isInteger(payload.staleFrom)) {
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
    message: `参数已变更，${STEPS[start].id}–S6 需要重跑；角色骨架与已有产物保留。`,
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
  } else if (!S.upstream?.character) {
    $('#runhint').textContent = '需要先完成单人角色线';
  } else if (!S.rigReady) {
    $('#runhint').textContent = '正在读取角色骨架…';
  } else {
    $('#runhint').textContent = '6 步 · 约 8 秒 · 本地模拟';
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
  if (id === 'go-animation') {
    hideBanner();
    post('gah:request-line', { suggestedLineId: 'animation', prompt: '' });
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

function applyGearToView(merged, mode = 'blockout') {
  S.merged = merged;
  if (viewer?.available) {
    viewer.setMesh(merged);
    viewer.setSkeleton(S.skeleton);
    viewer.setMode(mode);
    if (mode === 'anim' && currentClip()) {
      viewer.poseProvider = (t) => sampleClip(currentClip(), t);
      viewer.playIdle(true);
    }
    viewer.setVisible(S.previewVisible);
  } else if (S.clipName) {
    renderStatic(S.clipName);
  }
}

async function startRun({ from = 0 } = {}) {
  if (S.running) return false;
  if (!S.inited) {
    toast('模块尚未收到外壳参数');
    return false;
  }
  if (!S.upstream?.character) {
    showBanner({
      kind: 'warn',
      code: 'UPSTREAM_MISSING',
      message: '装备线需要角色线的骨架与体型契约。先完成一次单人角色线运行，再回来生成装备。',
      actions: [
        { id: 'go-character', label: '去跑单人角色线' },
        { id: 'dismiss', label: '稍后' }
      ]
    });
    toast('先完成单人角色线');
    return false;
  }
  if (!S.rigReady) {
    toast('正在读取角色骨架，请稍候');
    return false;
  }
  const prompt = $('#prompt').value.trim();
  if (!prompt) {
    toast('先写一句装备描述');
    $('#prompt').focus();
    return false;
  }
  // 当前套装的差异项覆盖到面板基线上，未改的字段照旧跟随面板
  const outfit = activeOutfit();
  const runParams = outfitParams(outfit);

  let fallbackReason = '';
  if (from > 0) {
    const lack = [];
    if (from >= 1 && !S.equipSpec) lack.push('EQUIP_SPEC');
    if (from >= 2 && !S.gear) lack.push('GEAR');
    if (from >= 3 && !S.fit) lack.push('FIT');
    if (from >= 4 && !S.sockets) lack.push('SOCKETS');
    if (from >= 5 && !S.materialSheet) lack.push('MATERIALS');
    if (lack.length) {
      fallbackReason = `缺少上游产物 ${lack.join('/')}`;
      from = 0;
    }
  }

  if (from === 0) {
    // 保留数组引用，产物始终挂到当前套装名下
    S.artifacts.length = 0;
    S.gear = null;
    S.fit = null;
    S.sockets = null;
    S.materialSheet = null;
    S.check = null;
    S.qa = null;
    S.summary = null;
    S.manifest = null;
    S.equipSpec = null;
    S.merged = S.bodyMesh;
    renderArtifacts();
    renderLogsEmpty();
    resetSteps(0);
    $('#resultbar').hidden = true;
    enableClipButtons(S.clips);
    $('#m-parts').textContent = '0';
    $('#m-sockets').textContent = '—';
    $('#m-clear').textContent = '—';
    $('#m-qa').textContent = '—';
    showEmpty(false);
    applyGearToView(S.bodyMesh, 'blockout');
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
  const seed = (Number(runParams.G07) > 0 ? Number(runParams.G07) : seedFrom(prompt + JSON.stringify(runParams))) >>> 0;
  S.seed = seed;
  if (from > 0 && S.equipSpec) {
    // 局部重跑按当前参数刷新规格，避免沿用旧的松紧 / 材质 / 片段
    S.equipSpec = deriveEquipSpec({
      upstream: S.upstream, params: runParams, explicit: S.explicit, prompt, seed
    });
    S.equipSpec.outfit = { id: outfit.id, name: outfit.name };
  }

  setRunEnabled();
  $('#run').dataset.state = 'running';
  $('#run').querySelector('.runbtn__label').textContent = '流水线运行中';
  $('#cancel').hidden = false;
  $('#railhint').hidden = true;
  $('#m-seed').textContent = String(seed);
  if (from === 0) {
    pushLog('SYS', `套装 ${outfit.name} · 种子 ${seed} · 上游 ${S.upstream.character.assetId || '角色产物'} · 参数签名 ${sha256Hex(JSON.stringify(runParams)).slice(0, 8)}`);
    if (fallbackReason) pushLog('WARN', `${fallbackReason}，已改为从 S1 重跑`);
  } else {
    pushLog('SYS', `从 ${STEPS[from].id} 重跑 · 复用角色骨架与已完成产物`);
  }

  const ctx = {
    runId: S.runId,
    prompt,
    outfit: { id: outfit.id, name: outfit.name },
    params: { ...runParams },
    explicit: [...S.explicit],
    seed,
    rng: createRng(seed, prompt),
    artifacts: S.artifacts,
    provider: getProvider('equipment'),
    upstream: S.upstream,
    get cancelled() { return S.cancelled; },
    skeleton: S.skeleton,
    bodyMesh: S.bodyMesh,
    weights: S.weights,
    clips: S.clips,
    equipSpec: S.equipSpec,
    gear: S.gear,
    merged: S.merged,
    fit: S.fit,
    sockets: S.sockets,
    materialSheet: S.materialSheet,
    check: S.check,
    qa: S.qa,
    summary: S.summary,
    manifest: S.manifest,
    ui: {
      setGear: ({ gear, merged, mode }) => {
        S.gear = gear;
        applyGearToView(merged, mode || 'blockout');
        enableClipButtons(S.clips);
        $('#m-parts').textContent = String(gear.parts.length);
        $('#m-sockets').textContent = String(gear.sockets.length);
        $('#m-tris').textContent = fmt(merged.tris);
        setHud([`${fmt(gear.mesh.tris)} tris 装备`, `${gear.parts.length} 部件`, '已绑定骨架']);
      },
      setFit: (report) => {
        S.fit = report;
        $('#m-clear').textContent = report.parts.length
          ? `${Math.min(...report.parts.map((p) => p.clearanceCm ?? 0)).toFixed(2)} cm`
          : '—';
      },
      setSockets: (contract) => {
        S.sockets = contract;
        $('#m-sockets').textContent = String(contract.sockets.length);
      },
      setTryOn: ({ merged, sheet }) => {
        S.merged = merged;
        S.materialSheet = sheet;
        applyGearToView(merged, 'anim');
        if (!viewer?.available) renderStatic(S.clipName || 'idle');
        const first = S.clips.find((c) => c.name === S.clipName) || S.clips[0];
        if (first) selectClip(first.name, { autoPlay: true });
      },
      setResult: ({ summary, qa, check }) => {
        S.qa = qa;
        S.check = check;
        S.summary = summary;
        renderResultBar({ summary, qa });
        $('#m-qa').textContent = `${summary.qaPass}/${summary.qaTotal}`;
        $('#m-clear').textContent = summary.clearanceCm == null ? '—' : `${summary.clearanceCm} cm`;
        if (S.clips[0]) selectClip(S.clips[0].name, { autoPlay: true });
        setHud([`${summary.parts} 部件`, `${summary.sockets} 挂点`, `QA ${summary.qaPass}/${summary.qaTotal}`]);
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
    S.equipSpec = ctx.equipSpec;
    S.gear = ctx.gear || S.gear;
    S.merged = ctx.merged || S.merged;
    S.fit = ctx.fit;
    S.sockets = ctx.sockets;
    S.materialSheet = ctx.materialSheet;
    S.check = ctx.check;
    S.qa = ctx.qa;
    S.summary = ctx.summary;
    S.manifest = ctx.manifest;
    setRunEnabled();
    if (result.blocked) return false;
    if (S.pendingStale != null) {
      const pending = S.pendingStale;
      S.pendingStale = null;
      markParamsStale(pending);
    }
    $('#run').querySelector('.runbtn__label').textContent = S.qa ? '再生成一次' : '生成装备';
    if (S.qa) {
      // 先把这套的结果存回套装，再向上游广播全部套装
      saveActiveResult();
      renderOutfits();
      updateProgress(100, `完成 · ${outfit.name} · 本地代理`);
      post('gah:done', {
        runId: S.runId,
        label: '本地装备代理',
        outfit: { id: outfit.id, name: outfit.name },
        summary: S.summary,
        manifest: { schema: S.manifest.schema, assetId: S.manifest.assetId, artifacts: S.manifest.artifacts.length },
        qa: { status: S.qa.status, blockers: S.qa.blockers, warns: S.qa.warns },
        upstream: {
          from: 'equipment',
          assetId: S.manifest.assetId,
          name: S.summary?.name,
          outfit: { id: outfit.id, name: outfit.name },
          spec: S.equipSpec,
          sockets: S.sockets,
          summary: S.summary,
          seed: S.seed,
          outfits: collectOutfits(),
          at: Date.now()
        }
      });
      announce(`装备生成完成：${outfit.name}，可在视口切换动作查看跟随`);
    }
    return true;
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
      return false;
    }
    pushLog('ERR', err.message || '运行失败');
    toast('运行失败，请重试');
    console.error('[equipment] run failed', err);
    return false;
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
function renderResultBar({ summary, qa }) {
  const bar = $('#resultbar');
  bar.hidden = false;
  const outfitName = activeOutfit()?.name || '套装';
  $('#resultnote').textContent = `${outfitName} · ${summary.name} · ${summary.parts} 部件 · ${summary.sockets} 挂点 · 间隙 ${summary.clearanceCm ?? '—'} cm · QA ${summary.qaPass}/${summary.qaTotal}${summary.exportEnabled ? '' : ' · 导出已停用'}`;
  announce(`装备生成完成：${summary.name}`);
  if (qa.status === 'blocker') {
    showBanner({
      kind: 'error',
      code: 'QA_BLOCKER',
      message: '穿模校验存在阻断项，导出按钮已停用。收紧或放宽松紧、调整阈值后重跑。',
      actions: [{ id: 'dismiss', label: '忽略' }]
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
  if (a.id === 'socket-contract') {
    content = renderSocketList(a.data);
  } else if (a.id === 'fit-report') {
    content = renderFitList(a.data);
  } else if (a.id === 'check-report') {
    content = renderCheckList(a.data);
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
    content += `<div class="drawer__section"><h3>QA ${a.data.qa.status.toUpperCase()}</h3>${renderCheckRows({ checks: a.data.qa.checks })}</div>`;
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

function renderSocketList(contract) {
  if (!contract?.sockets) return '';
  const rows = contract.sockets.map((s) => `
    <div class="slotrow">
      <b>${SLOT_LABEL[s.slot] || s.slot}</b>
      <span>${s.name} → <code>${s.bone}</code></span>
      <i>${contract.offsetsCm?.[s.name] ?? 0} cm</i>
    </div>`).join('');
  return `<div class="slotlist">${rows}</div>
    <div class="drawer__meta">
      <span class="tag">${String(contract.rigStandard).toUpperCase()}</span>
      <span class="tag">${contract.sockets.length} 挂点</span>
      <span class="tag">C-08 命名</span>
    </div>`;
}

function renderFitList(report) {
  if (!report?.parts) return '';
  const rows = report.parts.map((p) => `
    <div class="slotrow">
      <b>${p.id}</b>
      <span>${p.socket} · 间隙 ${p.clearanceCm ?? '—'} cm</span>
      <i>${p.scale[0].toFixed(2)}×</i>
    </div>`).join('');
  return `<p class="drawer__empty">${report.note}</p>
    <div class="slotlist">${rows}</div>
    <div class="drawer__meta">
      <span class="tag">${report.bodyType || '—'}</span>
      <span class="tag">${report.heightCm || '—'} cm</span>
      <span class="tag">最大偏移 ${report.maxOffsetCm} cm</span>
    </div>`;
}

function renderCheckList(check) {
  if (!check?.perPart) return '';
  const rows = check.perPart.map((p) => `
    <div class="qa-row" data-status="${p.status}">
      <b>${p.partId}</b><span>${p.socket} · ${CLIP_LABEL[p.clip] || p.clip}</span><i>${p.clearanceCm == null ? '—' : p.clearanceCm + ' cm'}</i>
    </div>`).join('');
  const worst = check.worst
    ? `<p class="drawer__empty">最小间隙 ${check.worst.clearanceCm} cm · ${check.worst.partId} @ ${CLIP_LABEL[check.worst.clip] || check.worst.clip} ${check.worst.time}s（对 ${check.worst.bone}）</p>`
    : '';
  return `${worst}<div class="qa-list">${rows}</div>
    <p class="drawer__empty">肩甲随锁骨与肩峰运动，不参与胶囊碰撞检测，由挂点覆盖（QA-E01 / E02）负责。</p>
    <div class="drawer__meta">
      <span class="tag">${check.frames} 帧</span>
      <span class="tag">阈值 ${check.thresholdCm} cm</span>
      <span class="tag">穿透 ${check.penetrationCm} cm</span>
      <span class="tag">武器位移 ${check.weaponTravelCm} cm</span>
    </div>`;
}

function renderCheckRows({ checks }) {
  if (!checks) return '';
  return `<table class="checktable">
    <thead><tr><th>ID</th><th>检查项</th><th>数值</th></tr></thead>
    <tbody>${checks.map((c) => `
      <tr data-status="${c.status}">
        <td>${c.id}</td><td>${c.label || QA_ITEMS.find((q) => q.id === c.id)?.label || ''}</td><td>${c.value ?? ''}</td>
      </tr>`).join('')}</tbody>
  </table>`;
}

function openRigDrawer() {
  if (!S.upstream?.character?.spec) return;
  const c = S.upstream.character;
  const spec = c.spec;
  const rig = c.rig || {};
  const data = {
    schema: 'gah.character-rig/1',
    sourceAssetId: c.assetId || '',
    standard: rig.standard || spec.rigStandard,
    bindPose: rig.bindPose || spec.pose,
    bones: (rig.bones || []).map((b) => ({ name: b.name, parent: b.parent, length: b.length })),
    heightCm: spec.heightCm,
    headRatio: spec.headRatio,
    bodyType: spec.bodyType,
    equipSockets: (S.sockets?.sockets || []).map((s) => s.name)
  };
  $('#drawer-kicker').textContent = 'UPSTREAM · RIG';
  $('#drawer-title').textContent = '上游骨架与挂点';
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
  $('#outfit-add').addEventListener('click', () => addOutfit('new'));
  $('#outfit-copy').addEventListener('click', () => addOutfit('copy'));
  $('#outfit-del').addEventListener('click', deleteOutfit);
  $('#outfit-edit').addEventListener('click', openOutfitEditor);
  $('#outfit-all').addEventListener('click', runAllOutfits);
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
  $('#btn-animation').addEventListener('click', () => {
    post('gah:request-line', { suggestedLineId: 'animation', prompt: '' });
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

  $('#btn-gearlist').addEventListener('click', () => downloadArtifact('gear-list'));
  $('#btn-sheet').addEventListener('click', () => downloadArtifact('try-on-sheet'));
  $('#btn-sockets').addEventListener('click', () => downloadArtifact('socket-contract'));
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
  S.outfits.forEach((o) => { o.result = null; o.preview = null; });
  renderOutfits();
  S.artifacts = [];
  S.gear = null;
  S.fit = null;
  S.sockets = null;
  S.materialSheet = null;
  S.equipSpec = null;
  S.check = null;
  S.qa = null;
  S.summary = null;
  S.manifest = null;
  S.merged = S.bodyMesh;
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
  $('#m-parts').textContent = '0';
  $('#m-sockets').textContent = '—';
  $('#m-clear').textContent = '—';
  $('#m-qa').textContent = '—';
  $('#m-seed').textContent = '—';
  $('#m-tris').textContent = S.bodyMesh ? fmt(S.bodyMesh.tris) : '—';
  $('#vpmeta').textContent = '';
  hideBanner();
  closeDrawer();
  enableClipButtons(S.clips);
  if (viewer?.available && S.bodyMesh) {
    viewer.setMesh(S.bodyMesh);
    viewer.setSkeleton(S.skeleton);
    viewer.setMode('blockout');
    viewer.playIdle(false);
    viewer.setVisible(true);
    setHud([`${fmt(S.bodyMesh.tris)} tris`, `${S.skeleton?.bones?.length || 0} 骨骼`]);
  }
  if (S.upstream?.character) {
    showEmpty(true, 'ready');
    $('#gl').hidden = false;
    if (!viewer?.available) renderStatic('idle');
    if (S.clips[0]) selectClip(S.clips[0].name, { autoPlay: true });
  } else {
    showEmpty(true, 'missing');
  }
  setRunEnabled();
  toast('已重置');
}

/* ------------------------------ 启动 ------------------------------ */
function init() {
  loadOutfits();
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
  renderOutfits();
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
    lineId: 'equipment',
    version: '0.1.0',
    modes: ['blockout', 'fit', 'socket', 'tryon'],
    needsUpstream: ['character', 'animation', 'item']
  });
}

init();
