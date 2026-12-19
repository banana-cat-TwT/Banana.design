/* ------------------------------------------------------------------
   场景 / 环境模块控制器
   只通过 postMessage 与外壳通信；角色 / 装备 / 动画 / 物品 / 特效由
   gah:init 与 gah:upstream 下发，缺上游时按「只出环境」运行。
------------------------------------------------------------------ */
import { EXAMPLES, STEPS, QA_ITEMS, LIGHT_LABEL, SHOT_LABEL, TYPE_LABEL, DENSITY_LABEL } from './data/copy.js';
import { SHOT_META } from './data/palette.js';
import { createRng, seedFrom, sha256Hex, formatBytes } from '../../shared/mock/deterministic.js';
import { buildSkeleton, buildMesh } from '../character/render/humanoid.js';
import { computeWeights } from '../character/render/skinning.js';
import { buildClip } from '../animation/render/clips.js';
import { buildGear, mergeMeshes } from '../equipment/render/gear.js';
import { SceneStage, shotCamera, lightRig } from './render/stage.js';
import { renderPlan } from './render/shots.js';
import { getProvider } from '../../shared/providers/registry.js';
import { runPipeline } from './pipeline/step-runner.js';
import { deriveSceneSpec } from './pipeline/steps/s1-scene-spec.js';
import { CancelledError } from './pipeline/errors.js';
import { STEP_DURATION } from './pipeline/plan.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const DEFAULT_PARAMS = {
  G06: 'dark', G07: 0, G08: 'glb',
  S01: 'outdoor', S02: 16, S03: 3.2, S04: 'standard',
  S05: 'daylight', S06: 5200, S07: 0.25, S08: 'eye', S09: 'bundle'
};

const ICONS = {
  parse: '<path d="M3.5 4h9M3.5 7.5h9M3.5 11h5.5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>',
  sketch: '<path d="M2.6 11.4 8 2.8l5.4 8.6H2.6zM2.6 11.4h10.8" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>',
  mesh: '<path d="M8 2.2 13.5 5.3v5.4L8 13.8 2.5 10.7V5.3zM2.5 5.3 8 8.4l5.5-3.1M8 8.4v5.4" fill="none" stroke="currentColor" stroke-width="1.05"/>',
  topo: '<path d="M2.5 10.4c2.6-3 4.6-3 6.2 0 1.6 3 3.4 3 6.8 0M2.5 6.2c2.6-3 4.6-3 6.2 0 1.6 3 3.4 3 6.8 0" fill="none" stroke="currentColor" stroke-width="1.05" stroke-linecap="round"/>',
  light: '<circle cx="8" cy="8" r="2.6" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1" stroke="currentColor" stroke-width="1.05" stroke-linecap="round"/>',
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
  upstream: { character: null, equipment: null, animation: null, item: null, fx: null },
  outfits: [],
  outfitId: null,
  upstreamKey: '',
  character: null,
  clips: [],
  clipName: 'idle',
  preparing: 0,
  prepareToken: 0,
  running: false,
  cancelled: false,
  runId: null,
  startedAt: 0,
  stepIndex: -1,
  artifacts: [],
  sceneSpec: null,
  env: null,
  rig: null,
  camera: null,
  shot: 'eye',
  qa: null,
  summary: null,
  manifest: null,
  plan: null,
  staleFrom: null,
  pendingStale: null,
  seed: 0,
  specSig: '',
  previewVisible: true,
  reduced: window.matchMedia('(prefers-reduced-motion: reduce)').matches
};

const sleepers = new Set();
let progressTimer = 0;
let stage = null;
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
  node.style.cssText = 'position:absolute;left:50%;bottom:44px;transform:translateX(-50%);z-index:9;'
    + 'padding:6px 12px;border-radius:20px;font-size:10.5px;letter-spacing:.04em;'
    + 'background:rgba(20,16,11,.86);color:#f2e9d8;border:1px solid rgba(242,231,211,.16);'
    + 'transition:opacity .24s ease,transform .24s ease;pointer-events:none;';
  node.textContent = message;
  host.appendChild(node);
  setTimeout(() => {
    node.style.opacity = '0';
    node.style.transform = 'translate(-50%, 6px)';
    setTimeout(() => node.remove(), 260);
  }, 1800);
}

function fmt(n) {
  return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/* ------------------------------ 上游 ------------------------------ */
function upstreamSignature(up) {
  const c = up?.character;
  if (!c?.spec) return 'env-only';
  return JSON.stringify([
    c.assetId, c.spec.heightCm, c.spec.headRatio, c.spec.bodyType, c.spec.pose, c.spec.hair?.style,
    c.rig?.bones?.length,
    up.equipment?.spec
      ? [up.equipment.spec.style, up.equipment.spec.material, up.equipment.spec.weapon, up.equipment.spec.fit, up.equipment.spec.coverage,
        (up.equipment.outfits || []).map((o) => o.id + ':' + (o.spec?.style || '') + ':' + (o.spec?.coverage || '')).join(',')]
      : null,
    up.animation?.spec ? [up.animation.spec.clips, up.animation.spec.fps, up.animation.spec.speedScale] : null
  ]);
}

function applyUpstream(upstream) {
  const character = upstream?.character?.spec ? upstream.character : null;
  const next = {
    character,
    equipment: upstream?.equipment?.spec ? upstream.equipment : null,
    animation: upstream?.animation?.spec ? upstream.animation : null,
    item: upstream?.item || null,
    fx: upstream?.fx?.spec ? upstream.fx : null
  };
  const prevKey = S.upstreamKey;
  const nextKey = upstreamSignature(next);
  S.upstream = next;
  S.upstreamKey = nextKey;
  S.outfits = normalizeOutfits(next);
  if (!S.outfits.some((o) => o.id === S.outfitId)) S.outfitId = S.outfits[0]?.id || null;
  renderOutfitRow();
  renderUpstream();

  if (!character) {
    S.character = null;
    S.clips = [];
    stage?.setCharacter(null);
    enableClips();
    $('#transport').hidden = true;
    if (!S.env) showEmpty(true, 'envOnly');
    else setHud();
    setRunEnabled();
    return;
  }
  if (prevKey === nextKey && S.character) {
    setRunEnabled();
    return;
  }
  if (S.env && prevKey && prevKey !== nextKey) {
    showBanner({
      kind: 'info',
      code: 'UPSTREAM_UPDATED',
      message: '上游角色 / 装备 / 动画已更新，当前场景仍摆放的是旧角色。建议从 S1 重跑以对齐新体型。',
      actions: [
        { id: 'rerun-upstream', label: '重跑全流程' },
        { id: 'dismiss', label: '保留当前' }
      ]
    });
  }
  prepareCharacter();
}

/* 把装备线的 EquipSpec 折回 buildGear 需要的参数，保证装备在场景里与装备线同源 */
function equipParamsFromSpec(spec) {
  return {
    E01: spec.coverage || 'all',
    E02: spec.style || 'plate',
    E03: spec.material || 'steel',
    E04: Number(spec.fit) || 1,
    E05: spec.socketStrategy || 'socket',
    E06: spec.weapon || 'sword'
  };
}

/* 套装：装备线可以带多套，场景按当前选中的那套穿；老产物按单套处理 */
function normalizeOutfits(up) {
  const list = Array.isArray(up?.equipment?.outfits) ? up.equipment.outfits : [];
  if (list.length) {
    return list.map((o) => ({
      id: o.id, name: o.name, spec: o.spec, qa: o.qa || null, summary: o.summary || null
    }));
  }
  if (up?.equipment?.spec) {
    return [{
      id: 'default',
      name: up.equipment.outfit?.name || up.equipment.name || '默认套装',
      spec: up.equipment.spec,
      qa: null,
      summary: up.equipment.summary || null
    }];
  }
  return [];
}

function currentOutfit() {
  return S.outfits.find((o) => o.id === S.outfitId) || S.outfits[0] || null;
}

function renderOutfitRow() {
  const row = $('#outfitrow');
  const host = $('#outfitlist');
  if (!row || !host) return;
  row.hidden = S.outfits.length < 2 || !S.character;
  host.innerHTML = S.outfits.map((o) => `
    <button type="button" data-outfit="${o.id}" aria-pressed="${o.id === S.outfitId}"
      title="${o.qa ? `QA ${o.qa.pass}/${o.qa.total}` : o.name}">${o.name}</button>`).join('');
  host.querySelectorAll('[data-outfit]').forEach((btn) => {
    btn.addEventListener('click', () => switchOutfit(btn.dataset.outfit));
  });
  const hint = $('#outfitHint');
  const o = currentOutfit();
  if (hint && o) {
    hint.textContent = o.qa
      ? `${o.name} · 间隙 ${o.summary?.clearanceCm ?? '—'} cm · QA ${o.qa.pass}/${o.qa.total} · 换套不改骨架与动作`
      : `${o.name} · 换套只换装配，角色与动作不变`;
  }
}

// 上报场景产物：换套后也用它把新的套装引用同步给宣传图线
function postSceneDone() {
  if (!S.qa || !S.manifest) return;
  post('gah:done', {
    runId: S.runId,
    label: '本地场景代理',
    summary: S.summary,
    manifest: { schema: S.manifest.schema, assetId: S.manifest.assetId, artifacts: S.manifest.artifacts.length },
    qa: { status: S.qa.status, blockers: S.qa.blockers, warns: S.qa.warns },
    upstream: {
      from: 'scene',
      assetId: S.manifest.assetId,
      name: S.summary?.name,
      spec: { ...S.sceneSpec, outfit: currentOutfit() ? { id: currentOutfit().id, name: currentOutfit().name } : null },
      outfits: S.outfits.map((o) => ({
        id: o.id, name: o.name, qa: o.qa || null, clearanceCm: o.summary?.clearanceCm ?? null
      })),
      layout: S.manifest.layout,
      light: S.manifest.light,
      camera: S.manifest.camera,
      summary: S.summary,
      seed: S.seed,
      at: Date.now()
    }
  });
}

function switchOutfit(id) {
  if (id === S.outfitId || !S.character) return;
  if (S.running) {
    toast('运行中不能换套装');
    return;
  }
  S.outfitId = id;
  const o = currentOutfit();
  const skeleton = S.character.skeleton;
  const gear = o?.spec ? buildGear({ skeleton, params: equipParamsFromSpec(o.spec) }) : null;
  const merged = gear ? mergeMeshes(S.character.body, gear.mesh) : S.character.body;
  S.character.gear = gear;
  S.character.mesh = merged;
  stage?.setCharacter({
    mesh: merged, skeleton, clips: S.clips, clip: currentClip()
  });
  renderOutfitRow();
  // 已生成场景时：结果条与下游引用跟着换，导出清单保留本次运行的套装直到重跑
  if (S.summary?.character) {
    S.summary = { ...S.summary, character: { ...S.summary.character, outfit: o ? { id: o.id, name: o.name } : null } };
    renderResultBar({ summary: S.summary, qa: S.qa });
    postSceneDone();
  }
  pushLog('OUTFIT', `切换到 ${o?.name || '默认套装'} · 复用同一副骨架与动作 · ${gear ? `${gear.parts.length} 部件` : '未穿装备'}${S.qa ? ' · 导出清单仍为本次运行的套装，重跑可更新' : ''}`);
  toast(`已换到 ${o?.name || '默认套装'}`);
}

function prepareCharacter() {
  const c = S.upstream.character;
  if (!c?.spec) return;
  const token = ++S.prepareToken;
  S.preparing += 1;
  setRunEnabled();
  const bar = $('#upstream');
  if (bar) bar.dataset.state = 'loading';
  const text = $('#upstream-text');
  if (text) text.textContent = '正在读取角色骨架、装备挂点与动作片段…';
  setTimeout(() => {
    S.preparing = Math.max(0, S.preparing - 1);
    if (token !== S.prepareToken) {
      setRunEnabled();
      return;
    }
    const spec = c.spec;
    const skeleton = buildSkeleton(spec);
    const body = buildMesh(spec, skeleton, 'game');
    computeWeights(body, skeleton);
    let merged = body;
    let gear = null;
    const outfit = currentOutfit();
    if (outfit?.id) S.outfitId = outfit.id;
    if (outfit?.spec) {
      gear = buildGear({ skeleton, params: equipParamsFromSpec(outfit.spec) });
      merged = mergeMeshes(body, gear.mesh);
    }
    const names = Array.isArray(S.upstream.animation?.spec?.clips) && S.upstream.animation.spec.clips.length
      ? S.upstream.animation.spec.clips.slice()
      : ['idle'];
    const opts = {
      speedScale: Number(S.upstream.animation?.spec?.speedScale) || 1,
      fps: Number(S.upstream.animation?.spec?.fps) || 30,
      attackType: S.upstream.animation?.spec?.attackType || 'slash',
      upperBody: S.upstream.animation?.spec?.upperBody || 'breath'
    };
    const clips = names.map((n) => buildClip(n, skeleton, opts)).filter(Boolean);
    S.clips = clips;
    if (!clips.some((cl) => cl.name === S.clipName)) S.clipName = clips[0]?.name || 'idle';
    S.character = { mesh: merged, skeleton, gear, body, clips };
    stage?.setCharacter({
      mesh: merged,
      skeleton,
      clips,
      clip: clips.find((cl) => cl.name === S.clipName) || clips[0] || null
    });
    // 角色就绪后才允许换套，套装行按当前套装重绘
    renderOutfitRow();
    enableClips();
    syncClipUI();
    renderUpstream();
    if (!S.env) {
      showEmpty(true, 'envOnly');
      setHud([]);
    } else {
      setHud();
    }
    setRunEnabled();
    announce(`角色已接入 · ${clips.length} 个动作片段${gear ? ' · 装备已穿上' : ''}`);
  }, 0);
}

function renderUpstream() {
  const bar = $('#upstream');
  if (!bar) return;
  const up = S.upstream;
  const btnCharacter = $('#btn-character');
  const btnEquipment = $('#btn-equipment');
  const btnFx = $('#btn-fx');
  const btnSpec = $('#btn-spec');
  const parts = [];
  if (up.character) {
    parts.push(`角色 ${up.character.spec?.subject || up.character.name || up.character.assetId || '已接入'} ${up.character.spec?.heightCm || '—'} cm`);
  }
  if (up.equipment) parts.push(`装备 ${up.equipment.name || up.equipment.spec?.style || '已接入'}`);
  if (up.animation) parts.push(`动画 ${(up.animation.spec?.clips || []).length} 片段`);
  if (up.item) parts.push(`主道具 ${up.item.name || up.item.summary?.name || '已接入'}`);
  if (up.fx) parts.push(`特效 ${up.fx.spec?.type || '已接入'}`);

  if (!parts.length) {
    bar.dataset.state = 'missing';
    $('#upstream-text').textContent = window.parent === window
      ? '独立打开时没有外壳缓存的上游产物：可以直接生成只有环境的空场景。'
      : '还没有上游产物：可以直接生成只有环境的空场景，接入角色 / 装备 / 特效后会一起摆进场景。';
    if (btnCharacter) btnCharacter.hidden = false;
    if (btnEquipment) btnEquipment.hidden = true;
    if (btnFx) btnFx.hidden = true;
    if (btnSpec) btnSpec.hidden = !S.sceneSpec;
    $('#railhint').textContent = '可以直接生成只有环境的空场景；已接入的上游产物会一并摆进场景。';
    return;
  }
  bar.dataset.state = up.character ? 'ready' : 'partial';
  const missing = [];
  if (!up.character) missing.push('角色');
  if (up.character && !up.equipment) missing.push('装备');
  if (up.character && !up.fx) missing.push('特效');
  $('#upstream-text').textContent = `已接入 · ${parts.join(' · ')}${missing.length ? ` · 未接入 ${missing.join(' / ')}` : ''}`;
  if (btnCharacter) btnCharacter.hidden = !!up.character;
  if (btnEquipment) btnEquipment.hidden = !up.character || !!up.equipment;
  if (btnFx) btnFx.hidden = !up.character || !!up.fx;
  if (btnSpec) btnSpec.hidden = !S.sceneSpec;
  $('#railhint').textContent = up.character
    ? '角色会按角色线的绑定姿态站在锚点上，装备按装备线规格重建，动作片段可在视口切换。'
    : '当前只有环境：主道具 / 特效需要角色或物品产物才能摆入。';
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
  $('#logs').innerHTML = '<li class="logs__empty">等待运行 · 每步会输出场地解析、灰盒比例、模块摆放、散布密度、布光参数与导出清单。<br><b>SEED</b> 相同则场景布局一致。</li>';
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
    host.innerHTML = '<li class="artifacts__empty">产物会按步骤出现，点击可查看布局平面、模块清单、布光表与校验报告。</li>';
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
  if (base.id === 'layout-plan' && base.canvas) S.plan = base.canvas;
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
function initStage() {
  const canvas = $('#scene');
  stage = new SceneStage(canvas);
  stage.onChange((e) => {
    if (e.kind === 'reset-camera') {
      applyShot(S.shot, { toastIt: true });
    }
  });
}

function paramsSig() {
  return [S.params.S01, S.params.S02, S.params.S03, S.params.S04, S.params.S05,
    S.params.S06, S.params.S07, S.params.S08, S.params.G02].join('|');
}

function previewSpec() {
  // 产物与当前参数一致时直接用场景规格（保留提示词推断出的类型 / 布光），
  // 参数改动后回落到「规格 + 面板覆盖」，让预览立即反映新布光
  if (S.sceneSpec && S.specSig === paramsSig()) return S.sceneSpec;
  if (S.sceneSpec) {
    return {
      ...S.sceneSpec,
      type: S.params.S01,
      scaleM: Number(S.params.S02),
      heightM: Number(S.params.S03),
      density: S.params.S04,
      light: S.params.S05,
      kelvin: Number(S.params.S06),
      fog: Number(S.params.S07),
      shot: S.params.S08,
      palette: S.params.G02
    };
  }
  return {
    type: S.params.S01,
    scaleM: Number(S.params.S02),
    heightM: Number(S.params.S03),
    density: S.params.S04,
    light: S.params.S05,
    kelvin: Number(S.params.S06),
    fog: Number(S.params.S07),
    shot: S.params.S08,
    palette: S.params.G02,
    seed: S.seed || 0
  };
}

function applyPreviewLighting() {
  if (!stage) return;
  const spec = previewSpec();
  stage.setSpec(spec);
  S.rig = lightRig(spec);
  $('#m-light').textContent = `${LIGHT_LABEL[spec.light] || spec.light} · ${spec.kelvin}K`;
}

function applyShot(shotId, { toastIt = false } = {}) {
  const meta = SHOT_META[shotId] || SHOT_META.eye;
  S.shot = shotId;
  $$('.shots [data-shot]').forEach((btn) => {
    const on = btn.dataset.shot === shotId;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-pressed', String(on));
  });
  if (!stage) return;
  const camera = shotCamera(previewSpec(), shotId, {
    aspect: stage.canvas.width / Math.max(1, stage.canvas.height)
  });
  stage.setCamera(camera);
  S.camera = camera;
  if (toastIt) toast(`镜头：${meta.label}`);
  announce(`镜头切换到${meta.label}`);
}

function setHud(extra) {
  const hud = $('#hud');
  const spec = previewSpec();
  const list = [...(extra || [])];
  if (S.env) {
    list.unshift(`${TYPE_LABEL[S.env.meta?.type] || TYPE_LABEL[spec.type]} · ${S.env.metrics.footprintM} m`);
    list.push(`${S.env.metrics.propCount} 件道具`);
    if (!S.character) list.push('仅环境 · 无角色');
    else if (S.upstream.equipment) list.push('角色 + 装备');
  } else {
    list.push('待生成');
  }
  list.push(`${LIGHT_LABEL[spec.light] || spec.light} ${spec.kelvin}K`);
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
  if (mode === 'envOnly') {
    title.textContent = S.character ? '角色已就绪 · 待生成场景' : '只生成环境';
    desc.textContent = S.character
      ? '点击「生成场景」，会依次完成解析、灰盒、模块化资产、地形散布、布光与导出。'
      : '还没有角色产物：这次会生成一个只有环境的空场景，预览里不会出现角色，产物里也会标明「仅环境」。';
    cta.hidden = !!S.character;
    cta.textContent = '去跑单人角色线';
  } else {
    title.textContent = '还没有场景';
    desc.textContent = '点击「生成场景」会依次完成解析、灰盒、模块化资产、地形散布、布光与导出；没有上游产物时只生成环境。';
    cta.hidden = false;
    cta.textContent = '只生成环境';
  }
}

/* ------------------------------ 片段与播放 ------------------------------ */
function currentClip() {
  return S.clips.find((c) => c.name === S.clipName) || null;
}

function enableClips() {
  const names = new Set(S.clips.map((c) => c.name));
  $$('.clips [data-clip]').forEach((btn) => {
    btn.disabled = !names.has(btn.dataset.clip);
  });
  const hint = $('#clipsHint');
  if (hint) {
    hint.textContent = S.clips.length
      ? '切换片段只改动作，不改场景布局与布光'
      : '未接入角色：场景里不会出现角色';
  }
}

function syncClipUI() {
  const clip = currentClip();
  if (!clip) {
    $('#transport').hidden = true;
    return;
  }
  $$('.clips [data-clip]').forEach((btn) => {
    const on = btn.dataset.clip === S.clipName;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-pressed', String(on));
  });
  stage?.setCharacter({
    mesh: S.character.mesh,
    skeleton: S.character.skeleton,
    clips: S.clips,
    clip
  });
  stage?.seek(0);
  const scrub = $('#scrub');
  $('#transport').hidden = false;
  scrub.max = String(clip.duration);
  scrub.value = '0';
  $('#t-time').textContent = `0.00 / ${clip.duration.toFixed(2)}s`;
  $('#t-clip').textContent = clip.name.toUpperCase();
  $('#btn-play').textContent = 'Ⅱ';
  $('#btn-play').setAttribute('aria-pressed', 'true');
  $('#vpmeta').textContent = `${SHOT_LABEL[S.shot]} · ${clip.label || clip.name} ${clip.duration.toFixed(2)}s`;
  stage?.play(true);
}

function selectClip(name, { autoPlay = true } = {}) {
  const clip = S.clips.find((c) => c.name === name);
  if (!clip) {
    toast('该片段未接入');
    return;
  }
  S.clipName = name;
  syncClipUI();
  stage?.play(autoPlay);
  stage?.seek(0);
  $('#btn-play').textContent = autoPlay ? 'Ⅱ' : '▶';
  $('#btn-play').setAttribute('aria-pressed', String(autoPlay));
  announce(`动作切换到${clip.label || clip.name}`);
}

function togglePlay() {
  const clip = currentClip();
  if (!clip) return;
  const next = !stage?.playing;
  stage?.play(next);
  $('#btn-play').textContent = next ? 'Ⅱ' : '▶';
  $('#btn-play').setAttribute('aria-pressed', String(next));
  toast(next ? '播放动作' : '暂停动作');
}

function bindTransport() {
  $('#btn-play').addEventListener('click', togglePlay);
  $('#scrub').addEventListener('input', (e) => {
    const clip = currentClip();
    if (!clip) return;
    const t = Number(e.target.value);
    stage?.play(false);
    stage?.seek(t);
    $('#btn-play').textContent = '▶';
    $('#btn-play').setAttribute('aria-pressed', 'false');
    $('#t-time').textContent = `${t.toFixed(2)} / ${clip.duration.toFixed(2)}s`;
  });
  transportTimer = setInterval(() => {
    const clip = currentClip();
    if (!clip || !stage) return;
    let t = stage.time;
    if (clip.loop) t %= clip.duration;
    else if (t > clip.duration) {
      t = clip.duration;
      if (stage.playing) {
        stage.play(false);
        $('#btn-play').textContent = '▶';
        $('#btn-play').setAttribute('aria-pressed', 'false');
      }
    }
    $('#t-time').textContent = `${t.toFixed(2)} / ${clip.duration.toFixed(2)}s`;
    const scrub = $('#scrub');
    if (document.activeElement !== scrub) scrub.value = String(t);
  }, 140);
}

/* ------------------------------ 参数 ------------------------------ */
function applyParams(payload, { initial = false } = {}) {
  if (!payload) return;
  if (payload.params) S.params = { ...S.params, ...payload.params };
  if (Array.isArray(payload.explicit)) S.explicit = payload.explicit;
  if (initial) {
    S.inited = true;
    applyPreviewLighting();
    applyShot(S.params.S08 || 'eye');
    setRunEnabled();
  }
  if (!initial && payload.apply === 'next' && Number.isInteger(payload.staleFrom)) {
    const from = payload.staleFrom;
    applyPreviewLighting();
    if (from >= 0 && from < STEPS.length) {
      if (S.running) {
        S.pendingStale = S.pendingStale == null ? from : Math.min(S.pendingStale, from);
        return;
      }
      if (S.env) markParamsStale(from);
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
    message: `参数已变更：${STEPS[start].id}–S6 需要重跑；预览已按新布光 / 镜头刷新，几何保持上一次产物。`,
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
  const can = S.inited && !S.running && S.preparing === 0;
  run.disabled = !can;
  if (S.running) {
    $('#runhint').textContent = '流水线运行中…';
  } else if (!S.inited) {
    $('#runhint').textContent = '等待外壳初始化…';
  } else if (S.preparing > 0) {
    $('#runhint').textContent = '正在读取角色与装备…';
  } else if (!S.upstream.character) {
    $('#runhint').textContent = '6 步 · 约 7 秒 · 无上游时只生成环境';
  } else {
    $('#runhint').textContent = '6 步 · 约 7 秒 · 角色与装备一起摆入';
  }
}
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
    kind: info.code === 'PARAMS_MISSING' ? 'error' : 'warn',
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
  const prompt = $('#prompt').value.trim();
  if (!prompt) {
    toast('先写一句场景描述');
    $('#prompt').focus();
    return;
  }

  let fallbackReason = '';
  if (from > 0) {
    const lack = [];
    if (from >= 1 && !S.sceneSpec) lack.push('SCENE_SPEC');
    if (from >= 2 && !S.env) lack.push('LAYOUT');
    if (from >= 3 && !S.env?.props?.length) lack.push('KITBASH');
    if (from >= 4 && !S.env) lack.push('SCATTER');
    if (from >= 5 && !S.rig) lack.push('LIGHT');
    if (lack.length) {
      fallbackReason = `缺少上游产物 ${lack.join('/')}`;
      from = 0;
    }
  }

  if (from === 0) {
    S.artifacts = [];
    S.sceneSpec = null;
    S.env = null;
    S.rig = null;
    S.qa = null;
    S.summary = null;
    S.manifest = null;
    S.plan = null;
    stage?.setEnv(null);
    renderArtifacts();
    renderLogsEmpty();
    resetSteps(0);
    $('#resultbar').hidden = true;
    $('#m-area').textContent = '—';
    $('#m-props').textContent = '—';
    $('#m-modules').textContent = '—';
    $('#m-tris').textContent = '—';
    $('#m-qa').textContent = '—';
    $('#hud').hidden = true;
    showEmpty(false);
    closePlanView();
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
  if (from > 0 && S.sceneSpec) {
    S.sceneSpec = deriveSceneSpec({
      upstream: S.upstream, params: S.params, explicit: S.explicit, prompt, seed
    });
  }

  setRunEnabled();
  $('#run').dataset.state = 'running';
  $('#run').querySelector('.runbtn__label').textContent = '流水线运行中';
  $('#cancel').hidden = false;
  $('#railhint').hidden = true;
  $('#m-seed').textContent = String(seed);
  if (from === 0) {
    pushLog('SYS', `种子 ${seed} · 上游 ${S.upstream.character ? (S.upstream.character.assetId || '角色产物') : '无（仅环境）'} · 参数签名 ${sha256Hex(JSON.stringify(S.params)).slice(0, 8)}`);
    if (fallbackReason) pushLog('WARN', `${fallbackReason}，已改为从 S1 重跑`);
  } else {
    pushLog('SYS', `从 ${STEPS[from].id} 重跑 · 复用已生成的场景产物`);
  }

  const ctx = {
    runId: S.runId,
    prompt,
    params: { ...S.params },
    explicit: [...S.explicit],
    seed,
    rng: createRng(seed, prompt),
    artifacts: S.artifacts,
    provider: getProvider('scene'),
    upstream: S.upstream,
    get cancelled() { return S.cancelled; },
    character: S.character ? { ...S.character, clipName: S.clipName } : null,
    outfit: currentOutfit() ? { id: currentOutfit().id, name: currentOutfit().name } : null,
    sceneSpec: S.sceneSpec,
    env: S.env,
    rig: S.rig,
    camera: S.camera,
    lightRigDoc: null,
    qa: S.qa,
    summary: S.summary,
    manifest: S.manifest,
    ui: {
      setSpec: (spec) => {
        S.sceneSpec = spec;
        S.specSig = paramsSig();
        applyPreviewLighting();
        applyShot(spec.shot);
        $('#m-light').textContent = `${LIGHT_LABEL[spec.light] || spec.light} · ${spec.kelvin}K`;
        btnSpecRefresh();
      },
      setEnv: (env, info = {}) => {
        S.env = env;
        stage?.setEnv(env);
        stage?.setCharacter(S.character ? {
          mesh: S.character.mesh,
          skeleton: S.character.skeleton,
          clips: S.clips,
          clip: currentClip()
        } : null);
        showEmpty(false);
        $('#m-area').textContent = `${env.metrics.areaM2} m²`;
        $('#m-props').textContent = String(env.metrics.propCount);
        $('#m-modules').textContent = String(env.metrics.moduleCount);
        $('#m-tris').textContent = fmt(env.mesh.tris + (S.character?.mesh?.tris || 0));
        setHud();
        $('#vpmeta').textContent = `${TYPE_LABEL[env.meta.type]} · ${env.metrics.footprintM} m · ${info.stage || ''}`;
      },
      setCamera: (camera, shot) => {
        S.camera = camera;
        S.shot = shot;
        stage?.setCamera(camera);
        $$('.shots [data-shot]').forEach((btn) => {
          const on = btn.dataset.shot === shot;
          btn.classList.toggle('is-active', on);
          btn.setAttribute('aria-pressed', String(on));
        });
      },
      setLight: (rig, spec) => {
        S.rig = rig;
        stage?.setSpec(spec);
        $('#m-light').textContent = `${LIGHT_LABEL[spec.light] || spec.light} · ${spec.kelvin}K`;
        setHud();
      },
      setResult: ({ summary, qa }) => {
        S.qa = qa;
        S.summary = summary;
        renderResultBar({ summary, qa });
        $('#m-qa').textContent = `${summary.qaPass}/${summary.qaTotal}`;
        setHud([`QA ${summary.qaPass}/${summary.qaTotal}`]);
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
    S.sceneSpec = ctx.sceneSpec;
    S.specSig = paramsSig();
    S.env = ctx.env;
    S.rig = ctx.rig;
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
    $('#run').querySelector('.runbtn__label').textContent = S.qa ? '再生成一次' : '生成场景';
    if (S.qa) {
      updateProgress(100, '完成 · 本地代理');
      postSceneDone();
      announce('场景生成完成，可切换镜头与动作查看组合效果');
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
    console.error('[scene] run failed', err);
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
  const c = summary.character;
  const gearText = c?.equipment
    ? (c.outfit?.name ? ` · ${c.outfit.name}` : ' · 已穿装备')
    : '';
  const envText = summary.environmentOnly
    ? '仅环境 · 无角色'
    : `${c?.name || '角色'} ${c?.heightCm || ''} cm${gearText}`;
  $('#resultnote').textContent = `${summary.name} · ${envText} · ${summary.props} 道具 · 占用 ${summary.occupancy}% · ${summary.light} ${summary.kelvin}K · QA ${summary.qaPass}/${summary.qaTotal}${summary.exportEnabled ? '' : ' · 导出已停用'}`;
  announce(`场景生成完成：${summary.name}`);
  if (qa.status === 'blocker') {
    showBanner({
      kind: 'error',
      code: 'QA_BLOCKER',
      message: '场景校验存在阻断项（通行避让或雾浓度），导出按钮已停用。调整密度 / 雾后重跑。',
      actions: [{ id: 'dismiss', label: '忽略' }]
    });
  } else if (qa.status === 'warn') {
    pushLog('WARN', 'QA_WARN · 存在建议修正项，导出仍可用');
  }
  renderUpstream();
}

/* ------------------------------ 平面图浮层 ------------------------------ */
function openPlanView() {
  if (!S.env) {
    toast('先生成场景');
    return;
  }
  const canvas = S.plan || renderPlan(S.env, S.sceneSpec || previewSpec());
  let host = $('#planview');
  if (!host) {
    host = document.createElement('div');
    host.id = 'planview';
    host.className = 'planview';
    host.innerHTML = '<button class="planview__close" type="button" aria-label="关闭平面图">×</button><img alt="场景布局平面图">';
    $('#stage').appendChild(host);
    host.querySelector('.planview__close').addEventListener('click', closePlanView);
    host.addEventListener('click', (e) => { if (e.target === host) closePlanView(); });
  }
  host.hidden = false;
  host.querySelector('img').src = canvas.toDataURL('image/png');
  $('#tool-plan').setAttribute('aria-pressed', 'true');
  announce('已打开布局平面图');
}

function closePlanView() {
  const host = $('#planview');
  if (host) host.hidden = true;
  $('#tool-plan')?.setAttribute('aria-pressed', 'false');
}

/* ------------------------------ 产物抽屉 ------------------------------ */
function openArtifact(id) {
  const a = S.artifacts.find((x) => x.id === id);
  if (!a) return;
  const body = $('#drawerBody');
  $('#drawer-kicker').textContent = `${a.step} · ${a.type.toUpperCase()}`;
  $('#drawer-title').textContent = a.label || a.path.split('/').pop();

  let content = '';
  if (a.canvas) {
    const url = a.canvas.toDataURL('image/png');
    content = `<img class="drawer__img" src="${url}" alt="${a.label || a.path}" />
      <div class="drawer__meta">
        <span class="tag">${a.canvas.width} × ${a.canvas.height}</span>
        <span class="tag">${formatBytes(a.bytes)}</span>
        <span class="tag">${a.hash.slice(0, 16)}…</span>
      </div>`;
  } else if (a.id === 'kitbash-list' && a.data) {
    content = renderKitList(a.data);
  } else if (a.id === 'light-rig' && a.data) {
    content = renderLightTable(a.data);
  } else if (a.id === 'check-report' && a.data) {
    content = renderCheckDetail(a.data);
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

function renderKitList(list) {
  if (!list?.modules) return '';
  const rows = list.modules.map((m) => `
    <div class="slotrow">
      <b>${m.label || m.module}</b>
      <span><code>${m.module}</code></span>
      <i>${m.count}× · ${m.tris} tris</i>
    </div>`).join('');
  return `<p class="drawer__empty">模块化资产按类型复用：同一模块多次实例化，只调整位置 / 旋转 / 尺寸。</p>
    <div class="slotlist">${rows}</div>
    <div class="drawer__meta">
      <span class="tag">${list.metrics?.propCount ?? 0} 件</span>
      <span class="tag">占用 ${list.metrics?.occupancy ?? 0}%</span>
      <span class="tag">避让 ${list.metrics?.minClearanceCm ?? '—'} cm</span>
    </div>`;
}

function renderLightTable(rig) {
  if (!rig) return '';
  const row = (k, v) => `<div class="slotrow"><b>${k}</b><span>${v}</span><i></i></div>`;
  const key = rig.key?.color || '—';
  const fill = rig.fill?.color || '—';
  return `<div class="slotlist">
    ${row('预设', `${rig.presetLabel || rig.preset} · ${rig.kelvin} K`)}
    ${row('主光', `${key} · dir ${(rig.key?.dir || []).join(', ')}`)}
    ${row('补光', `${fill}`)}
    ${row('环境', `${rig.ambient?.color || '—'} · ${Math.round((rig.ambient?.strength || 0) * 100)}%`)}
    ${row('轮廓', `${Math.round((rig.rim?.strength || 0) * 100)}%`)}
    ${row('雾', `${Math.round((rig.fog?.amount || 0) * 100)}% · ${rig.fog?.color || '—'}`)}
    ${row('灯位', `${(rig.lamps || []).length} 个`)}
    ${row('镜头', `${rig.camera?.label || '—'} · ${rig.camera?.distanceM || '—'} m · ${rig.camera?.fov || '—'}°`)}
  </div>`;
}

function renderCheckDetail(check) {
  if (!check) return '';
  const rows = (check.coverage || []).map((c) => `
    <div class="qa-row" data-status="${c.inFrame ? 'pass' : 'warn'}">
      <b>${c.label}</b><span>${c.inFrame ? '角色入画' : '未入画'}</span><i>${(c.fillRatio * 100).toFixed(0)}%</i>
    </div>`).join('');
  return `<div class="qa-list">${rows}</div>
    <p class="drawer__empty">${check.environmentOnly ? '本次没有任何角色产物：校验只覆盖环境部分（QA-S01 / S07 标记为建议）。' : '镜头覆盖用相机矩阵实测角色头脚与腰部是否都在安全区内。'}</p>
    <div class="drawer__meta">
      <span class="tag">雾 ${Math.round(check.fog * 100)}%</span>
      <span class="tag">灯位 ${check.lamps}</span>
      <span class="tag">避让 ${check.metrics?.minClearanceCm ?? '—'} cm</span>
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

function openSpecDrawer() {
  if (!S.sceneSpec) return;
  $('#drawer-kicker').textContent = 'SPEC · SCENE';
  $('#drawer-title').textContent = '场景规格与上游映射';
  $('#drawerBody').innerHTML = `
    <pre>${escapeHtml(JSON.stringify(S.sceneSpec, null, 2))}</pre>
    <div class="drawer__meta">
      <span class="tag">${TYPE_LABEL[S.sceneSpec.type] || S.sceneSpec.type}</span>
      <span class="tag">${S.sceneSpec.scaleM} m</span>
      <span class="tag">${LIGHT_LABEL[S.sceneSpec.light] || S.sceneSpec.light} ${S.sceneSpec.kelvin}K</span>
      <span class="tag">${DENSITY_LABEL[S.sceneSpec.density] || S.sceneSpec.density}</span>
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

function btnSpecRefresh() {
  const btn = $('#btn-spec');
  if (btn) btn.hidden = !S.sceneSpec;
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
  $('#btn-equipment').addEventListener('click', () => {
    post('gah:request-line', { suggestedLineId: 'equipment', prompt: '' });
  });
  $('#btn-fx').addEventListener('click', () => {
    post('gah:request-line', { suggestedLineId: 'fx', prompt: '' });
  });
  $('#btn-spec').addEventListener('click', openSpecDrawer);
  $('#empty-cta').addEventListener('click', () => {
    if (S.character) {
      toast('角色站在场地中心的锚点上');
      return;
    }
    post('gah:request-line', { suggestedLineId: 'character', prompt: '' });
  });

  $$('.shots [data-shot]').forEach((btn) => {
    btn.addEventListener('click', () => applyShot(btn.dataset.shot, { toastIt: true }));
  });
  $$('.clips [data-clip]').forEach((btn) => {
    btn.addEventListener('click', () => selectClip(btn.dataset.clip, { autoPlay: true }));
  });

  $('#tool-turntable').addEventListener('click', (e) => {
    const next = !(stage?.turntable);
    stage?.setTurntable(next);
    e.currentTarget.setAttribute('aria-pressed', String(next));
  });
  $('#tool-grid').addEventListener('click', (e) => {
    const next = !(stage?.grid);
    stage?.setGrid(next);
    e.currentTarget.setAttribute('aria-pressed', String(next));
  });
  $('#tool-plan').addEventListener('click', () => {
    const host = $('#planview');
    if (host && !host.hidden) closePlanView();
    else openPlanView();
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

  $('#btn-plan').addEventListener('click', () => downloadArtifact('layout-plan'));
  $('#btn-sheet').addEventListener('click', () => downloadArtifact('greybox-sheet'));
  $('#btn-light').addEventListener('click', () => downloadArtifact('light-rig'));
  $('#btn-kit').addEventListener('click', () => downloadArtifact('kitbash-list'));
  $('#btn-manifest').addEventListener('click', () => downloadArtifact('manifest'));
  $('#btn-rerun').addEventListener('click', () => startRun({ from: 0 }));

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!$('#drawer').hidden) {
      closeDrawer();
      e.stopPropagation();
      return;
    }
    const host = $('#planview');
    if (host && !host.hidden) {
      closePlanView();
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
        if (stage) stage.setVisible(S.previewVisible);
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
  S.sceneSpec = null;
  S.env = null;
  S.rig = null;
  S.qa = null;
  S.summary = null;
  S.manifest = null;
  S.plan = null;
  S.startedAt = 0;
  S.stepIndex = -1;
  S.staleFrom = null;
  S.pendingStale = null;
  stage?.setEnv(null);
  closePlanView();
  renderArtifacts();
  renderLogsEmpty();
  resetSteps(0);
  updateProgress(0, 'Idle · 待机');
  $('#logcount').textContent = '0';
  $('#resultbar').hidden = true;
  $('#m-area').textContent = '—';
  $('#m-props').textContent = '—';
  $('#m-modules').textContent = '—';
  $('#m-tris').textContent = '—';
  $('#m-qa').textContent = '—';
  $('#m-seed').textContent = '—';
  $('#hud').hidden = true;
  $('#vpmeta').textContent = '';
  hideBanner();
  closeDrawer();
  applyPreviewLighting();
  applyShot(S.params.S08 || 'eye');
  showEmpty(true, 'envOnly');
  setRunEnabled();
  toast('已重置');
}

/* ------------------------------ 启动 ------------------------------ */
function init() {
  buildChips();
  buildRail();
  renderLogsEmpty();
  renderArtifacts();
  initStage();
  bindEvents();
  updateCount();
  updateProgress(0, 'Idle · 待机');
  $('#prompt').value = EXAMPLES[0];
  updateCount();
  applyPreviewLighting();
  applyShot(DEFAULT_PARAMS.S08);
  showEmpty(true, 'envOnly');
  $('#transport').hidden = true;
  setRunEnabled();

  const hasParent = window.parent !== window;
  if (!hasParent) {
    S.inited = true;
    setRunEnabled();
    $('#runhint').textContent = '独立运行 · 只有环境，无上游角色';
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
    lineId: 'scene',
    version: '0.1.0',
    modes: ['greybox', 'kitbash', 'scatter', 'lighting', 'export'],
    needsUpstream: ['character', 'equipment', 'animation', 'item', 'fx']
  });
}

init();
