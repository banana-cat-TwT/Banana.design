/* ------------------------------------------------------------------
   宣传图 / PV 模块控制器
   只通过 postMessage 与外壳通信；角色 / 动作 / 装备 / 特效 / 场景
   由 gah:init 与 gah:upstream 下发。缺哪段素材就明说，不用别的素材替代。
------------------------------------------------------------------ */
import { EXAMPLES, STEPS, STEP_DURATION } from './data/copy.js';
import {
  TEMPLATES, PACING, ASPECTS, GRADES, SUBTITLE_MODES, MATERIAL_LABEL, GUIDE, QA_DEFS
} from './data/templates.js';
import { planFilm, coreMissing, describeMissing, deriveTitle, fmtTime, materialState } from './data/plan.js';
import { applyOutfitPlan as applyPlanOutfits } from './data/outfits.js';
import { seedFrom, sha256Hex, formatBytes } from '../../shared/mock/deterministic.js';
import { prepareCast } from './render/cast.js';
import { FilmPlayer, frameSize } from './render/film.js';
import { getProvider } from '../../shared/providers/registry.js';
import { runPipeline } from './pipeline/run.js';
import { CancelledError } from './pipeline/errors.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

// 内联 HTML 转义：套装名与产物的用户可见文本都可能带尖括号
function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

const DEFAULT_PARAMS = {
  G07: 0,
  K01: 'showcase', K02: 18, K03: 'standard', K04: '16:9',
  K05: 'lower', K06: true, K07: true, K08: 'warm', K09: 3
};

const ICONS = {
  manifest: '<path d="M3 3.5h7l3 3v6H3zM10 3.5v3h3M5 9h6M5 11h4" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>',
  board: '<rect x="2.5" y="4" width="11" height="8" rx="1" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M5 4v8M8 4v8M11 4v8" stroke="currentColor" stroke-width=".8" opacity=".55"/>',
  camera: '<path d="M2.5 6.5h7v5h-7zM9.5 8l4-2v6l-4-2z" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>',
  frame: '<rect x="2.5" y="3.5" width="11" height="9" rx="1" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M5 10l2-2.5 1.6 2 1.4-1.8 1.5 2.3" fill="none" stroke="currentColor" stroke-width="1"/>',
  edit: '<path d="M4 11.5 3 13l.4-2.2 6.4-6.4 1.8 1.8z" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/><path d="M9.4 4.4l1.8 1.8" stroke="currentColor" stroke-width="1.1"/>',
  export: '<path d="M8 2.6v7M5 6.6l3 3 3-3M3 12.5h10" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>'
};

const STATE_TEXT = {
  pending: '等待', running: '运行中', done: '完成', warn: '建议',
  error: '阻断', stale: '待更新', skipped: '跳过'
};

const S = {
  inited: false,
  runId: '',
  running: false,
  cancelled: false,
  stepIndex: 0,
  params: { ...DEFAULT_PARAMS },
  explicit: [],
  upstream: { character: null, animation: null, equipment: null, fx: null, scene: null, item: null },
  upstreamKey: '',
  upstreamLabel: '',
  cast: null,
  castToken: 0,
  castPreparing: false,
  plan: null,
  runPlan: null,
  frames: [],
  artifacts: [],
  logs: 0,
  qa: null,
  summary: null,
  manifest: null,
  timeline: null,
  filmHtml: '',
  seed: 0,
  prompt: '',
  staleFrom: null,
  pendingStale: null,
  startedAt: 0,
  previewVisible: true,
  currentStep: 0,
  activeShot: -1,
  outfits: [],
  outfitBySegment: {}
};

let player = null;
let progressTimer = 0;
let msgSeq = 0;

/* ------------------------------ 通信 ------------------------------ */
function post(type, payload = {}) {
  if (window.parent === window) return;
  try {
    window.parent.postMessage({ v: 1, id: 'm' + (++msgSeq), type, payload }, location.origin);
  } catch {
    /* 独立打开时忽略 */
  }
}

function announce(text) {
  const node = $('#sr');
  if (node) node.textContent = text;
}

function mtoast(message, kind = 'ok') {
  const host = $('#filmstage') || $('#stage');
  if (!host) return;
  const node = document.createElement('div');
  node.className = 'mtoast';
  node.dataset.kind = kind;
  node.textContent = message;
  host.appendChild(node);
  setTimeout(() => node.remove(), 2000);
}

function reportHeight() {
  const mod = $('#mod');
  if (!mod) return;
  post('gah:resize', { height: Math.ceil(mod.getBoundingClientRect().height + 2) });
}

function applyTheme(theme) {
  if (!theme) return;
  Object.entries(theme).forEach(([k, v]) => {
    if (k.startsWith('--')) document.documentElement.style.setProperty(k, v);
  });
}

/* ------------------------------ 参数 ------------------------------ */
function applyParams(payload = {}, { initial = false } = {}) {
  const incoming = payload.params || {};
  S.params = { ...DEFAULT_PARAMS, ...incoming };
  S.explicit = Array.isArray(payload.explicit) ? payload.explicit : [];
  S.seed = Number(S.params.G07) || seedFrom(S.prompt + '|' + S.params.K01);

  rebuildPlan();
  player?.setAspect(S.params.K04);
  if (S.plan?.ok) {
    if (S.cast) setPlayerPlan(S.plan);
    renderSegments();
    renderFilmstrip();
    updateMeta();
    updateHud();
  }
  renderUpstream();
  refreshEmpty();
  setRunEnabled();

  if (!initial && S.running) {
    S.pendingStale = payload.staleFrom;
    return;
  }
  if (!initial && payload.apply === 'next' && payload.staleFrom != null) {
    markParamsStale(payload.staleFrom);
  }
}

function markParamsStale(from) {
  S.staleFrom = from;
  const step = STEPS[from] || STEPS[0];
  STEPS.forEach((s, i) => {
    if (i >= from) setStepState(s.id, 'stale');
  });
  const host = $('#banner');
  host.hidden = false;
  host.dataset.tone = 'warn';
  host.innerHTML = `
    <span class="banner__icon" aria-hidden="true">!</span>
    <div class="banner__body">
      <b>参数已变更，${step.id}–S6 需要重跑</b>
      <p>预览已按新参数更新；产物仍来自上一次运行，点右侧从 ${step.id} 重跑。</p>
    </div>
    <div class="banner__actions">
      <button class="btn btn--sm" type="button" data-stale-rerun="${from}">从 ${step.id} 重跑</button>
      <button class="btn btn--sm btn--ghost" type="button" data-stale-dismiss>忽略</button>
    </div>`;
  host.querySelector('[data-stale-rerun]').addEventListener('click', (e) => {
    startRun({ from: Number(e.currentTarget.dataset.staleRerun) });
  });
  host.querySelector('[data-stale-dismiss]').addEventListener('click', hideBanner);
}

function hideBanner() {
  const host = $('#banner');
  if (!host) return;
  host.hidden = true;
  host.innerHTML = '';
  S.staleFrom = null;
}

/* ------------------------------ 上游 ------------------------------ */
function upstreamSignature(up = {}) {
  return ['character', 'animation', 'equipment', 'fx', 'scene', 'item']
    .map((k) => {
      const v = up[k];
      if (!v) return k + ':-';
      return k + ':' + (v.assetId || v.name || v.spec?.type || '1') + ':' + (v.at || 0);
    }).join('|');
}

function applyUpstream(upstream) {
  const next = {
    character: upstream?.character?.spec ? upstream.character : null,
    animation: upstream?.animation?.spec ? upstream.animation : null,
    equipment: upstream?.equipment?.spec ? upstream.equipment : null,
    fx: upstream?.fx?.spec ? upstream.fx : null,
    scene: upstream?.scene?.spec ? upstream.scene : null,
    item: upstream?.item || null
  };
  const key = upstreamSignature(next);
  const changed = key !== S.upstreamKey;
  S.upstream = next;
  S.upstreamKey = key;
  S.seed = Number(S.params.G07) || seedFrom(S.prompt + '|' + S.params.K01);

  const mats = materialState(next);
  S.upstreamLabel = Object.keys(mats).filter((k) => mats[k]).map((k) => MATERIAL_LABEL[k]).join(' / ');
  renderUpstream();

  if (!changed && S.cast) {
    rebuildPlan();
    refreshEmpty();
    setRunEnabled();
    return;
  }
  prepareCastAsync();
}

function prepareCastAsync() {
  const token = ++S.castToken;
  S.castPreparing = true;
  setRunEnabled();
  const bar = $('#upstream');
  if (bar) bar.dataset.state = 'loading';
  $('#upstream-text').textContent = '正在读取上游产物，重建角色、装备与场景…';
  setTimeout(() => {
    if (token !== S.castToken) return;
    S.castPreparing = false;
    const cast = prepareCast({ upstream: S.upstream, seed: S.seed });
    S.cast = cast;
    S.outfits = (cast.outfits || []).map((o) => ({ id: o.id, name: o.name, qa: o.qa || null }));
    const valid = new Set(S.outfits.map((o) => o.id));
    Object.keys(S.outfitBySegment).forEach((seg) => {
      if (!valid.has(S.outfitBySegment[seg])) delete S.outfitBySegment[seg];
    });
    player?.setScene({
      env: cast.env, spec: cast.spec, light: cast.light, character: cast.character
    });
    renderUpstream();
    rebuildPlan();
    player?.setAspect(S.params.K04);
    if (S.plan?.ok) {
      setPlayerPlan(S.plan);
      renderSegments();
      renderFilmstrip();
      updateMeta();
      updateHud();
    }
    refreshEmpty();
    setRunEnabled();
    const mats = materialState(S.upstream);
    announce(`素材已接入 · ${Object.keys(mats).filter((k) => mats[k]).length} 类`);
  }, 0);
}

function renderUpstream() {
  const bar = $('#upstream');
  if (!bar) return;
  const up = S.upstream;
  const mats = materialState(up);
  const parts = [];
  if (mats.character) parts.push(`角色 ${up.character?.spec?.subject || up.character?.name || '已接入'} ${up.character?.spec?.heightCm || '—'} cm`);
  if (mats.animation) parts.push(`动作 ${(up.animation?.spec?.clips || []).length || 1} 片段`);
  if (mats.equipment) parts.push(`装备 ${up.equipment?.name || up.equipment?.spec?.style || '已接入'}`);
  if (mats.fx) parts.push(`特效 ${up.fx?.spec?.type || '已接入'}`);
  if (mats.scene) {
    const typeLabel = { indoor: '室内', outdoor: '户外', night: '夜景' }[up.scene?.spec?.type] || '场景';
    parts.push(`场景 ${typeLabel} ${up.scene?.spec?.scaleM || ''} m`.trim());
  }

  const template = TEMPLATES[S.params.K01] || TEMPLATES.showcase;
  const missingCore = coreMissing(template.id, up);
  const btn = {
    character: $('#btn-character'), animation: $('#btn-animation'), equipment: $('#btn-equipment'),
    fx: $('#btn-fx'), scene: $('#btn-scene')
  };
  ['character', 'animation', 'equipment', 'fx', 'scene'].forEach((k) => {
    if (!btn[k]) return;
    const used = template.core.includes(k) || template.body.some((b) => (b.needs || []).includes(k) || b.sources.includes(k));
    btn[k].hidden = mats[k] || !used;
  });

  if (!parts.length) {
    bar.dataset.state = 'missing';
    $('#upstream-text').textContent = window.parent === window
      ? '独立打开时没有外壳缓存的上游产物：宣传片至少要角色或场景素材才能成片。'
      : '还没有上游产物：角色展示要角色素材，战斗片段要角色 + 动作，氛围先导要场景。';
    $('#railhint').textContent = '先把素材接进来：角色展示要角色，战斗片段要角色 + 动作，氛围先导要场景。';
    if (btn.character) btn.character.hidden = false;
    renderSegments();
    return;
  }

  const optionalGaps = [];
  if (!mats.equipment) optionalGaps.push('装备');
  if (!mats.fx) optionalGaps.push('特效');
  bar.dataset.state = missingCore.length ? 'partial' : 'ready';
  $('#upstream-text').textContent = `已接入 · ${parts.join(' · ')}${optionalGaps.length ? ` · 未接入 ${optionalGaps.join(' / ')}` : ''}`;

  const gaps = [];
  template.body.forEach((def) => {
    const need = (def.needs || []).filter((k) => !mats[k]);
    if (need.length) gaps.push(`镜头「${def.label}」缺${need.map((k) => MATERIAL_LABEL[k]).join('/')}`);
  });
  $('#railhint').textContent = missingCore.length
    ? `${template.label}需要${missingCore.map((m) => MATERIAL_LABEL[m.id]).join(' / ')}素材：${missingCore.map((m) => `去跑${m.label}`).join(' / ')}`
    : gaps.length
      ? `${gaps.join('；')} · 已从分镜移除，不会用其它素材顶替`
      : `${template.label}素材齐全 · 6 步流水线会按模板排出分镜`;
}

/* ------------------------------ 分镜预览 ------------------------------ */
function currentTitle(template) {
  return deriveTitle(S.prompt, S.upstream, template);
}

function rebuildPlan() {
  const template = TEMPLATES[S.params.K01] || TEMPLATES.showcase;
  const title = currentTitle(template);
  const plan = planFilm({
    templateId: template.id,
    duration: Number(S.params.K02) || 18,
    pacingId: S.params.K03 || 'standard',
    params: S.params,
    seed: S.seed,
    upstream: S.upstream,
    title,
    prompt: S.prompt
  });
  applyOutfitPlan(plan);
  S.plan = plan;
  renderOutfitAssign();
  return true;
}

/* ---------------- 套装：每个段落可以指定一套，缺哪套就明说 ---------------- */
function applyOutfitPlan(plan) {
  if (!plan) return;
  const { explicitMissing } = applyPlanOutfits(plan, {
    outfits: S.outfits || [],
    outfitBySegment: S.outfitBySegment || {},
    characters: S.cast?.characters || {},
    fallbackCharacter: S.cast?.character || null,
    scene: S.upstream?.scene || null,
    k10: S.params.K10
  });

  // 明确指定却不存在的套装：阻断并给补的指引，不退回默认套
  if (explicitMissing) {
    plan.ok = false;
    plan.missing = plan.missing || [];
    if (!plan.missing.some((m) => m.id === 'equipment')) {
      plan.missing.push({ id: 'equipment', label: '装备 / 换装', line: 'equipment' });
    }
    plan.outfitMissing = explicitMissing;
  }
}

function renderOutfitAssign() {
  const host = $('#outfitassign');
  const body = $('#outfitassign-body');
  if (!host || !body) return;
  host.hidden = (S.outfits || []).length < 2 || !S.plan?.segments?.length || !S.plan?.ok;
  if (host.hidden) {
    body.innerHTML = '';
    return;
  }
  const options = S.outfits.map((o) => `<option value="${o.id}">${escapeHtml(o.name)}</option>`).join('');
  body.innerHTML = (S.plan.segments || []).map((seg) => {
    const picked = S.plan.outfitBySegment?.[seg.id] || '';
    return `<label class="ofassign">${seg.label}
      <select data-ofseg="${seg.id}">${options.replace(`value="${picked}"`, `value="${picked}" selected`)}</select>
    </label>`;
  }).join('');
  body.querySelectorAll('[data-ofseg]').forEach((sel) => {
    sel.addEventListener('change', (e) => {
      S.outfitBySegment[sel.dataset.ofseg] = e.target.value;
      rebuildPlan();
      if (S.plan?.ok) {
        setPlayerPlan(S.plan);
        renderSegments();
        updateHud();
        updateMeta();
      }
      player?.seek(player.time);
      refreshEmpty();
      setRunEnabled();
    });
  });
}

function refreshEmpty() {
  const plan = S.plan;
  const host = $('#empty');
  if (plan?.ok) {
    host.hidden = true;
    $('#transport').hidden = false;
    $('#hud').hidden = false;
    return;
  }
  host.hidden = false;
  $('#transport').hidden = true;
  $('#hud').hidden = true;
  const missing = plan?.missing || [];
  const outfitMissing = !!plan?.outfitMissing;
  $('#empty-title').textContent = outfitMissing ? '指定的套装不可用' : missing.length ? '缺素材，先补上游' : '先接入素材';
  $('#empty-desc').textContent = outfitMissing
    ? '分段指定的套装不在装备线产物里，可能已被删除；去装备线补这套，或把「默认套装」改回自动。'
    : missing.length
      ? '宣传片只用真实存在的产物组合；缺哪一段就明说，不会拿别的素材顶替。'
      : '宣传片由前六条线的产物组合而成：角色、动作、装备、特效、场景。';
  const list = $('#empty-list');
  list.innerHTML = missing.map((m) =>
    `<li>缺 <b>${MATERIAL_LABEL[m.id] || m.id}</b> 素材 · 去跑${m.label}补齐「${templateLabelFor(m.id)}」镜头</li>`).join('');
  const cta = $('#empty-cta');
  const first = missing[0];
  cta.textContent = first ? `去跑${first.label}` : '去跑单人角色线';
  cta.dataset.line = first?.line || 'character';
  cta.hidden = !missing.length && !!S.upstream.scene;
}

function templateLabelFor(materialId) {
  const t = TEMPLATES[S.params.K01] || TEMPLATES.showcase;
  const def = t.body.find((b) => (b.needs || []).includes(materialId) || b.sources.includes(materialId));
  return def?.label || t.label;
}

function updateHud() {
  const hud = $('#hud');
  if (!S.plan?.ok) {
    hud.hidden = true;
    return;
  }
  hud.hidden = false;
  const p = S.plan;
  const missing = p.missing.length;
  hud.innerHTML = [
    `<span>${p.template.label}</span>`,
    `<span>${p.duration.toFixed(1)}s</span>`,
    `<span>${p.shots.length} 镜</span>`,
    `<span>${p.segments.length} 段</span>`,
    `<span>${p.aspect.label}</span>`,
    `<span>${p.grade.label}</span>`,
    new Set(Object.values(p.outfitBySegment || {})).size > 1
      ? `<span>套装 ${new Set(Object.values(p.outfitBySegment)).size} 套</span>` : '',
    missing ? `<span data-tone="warn">缺 ${missing} 镜素材</span>` : ''
  ].filter(Boolean).join('');
}

function updateMeta() {
  const p = S.plan;
  const planOk = !!p?.ok;
  $('#m-template').textContent = planOk ? `${p.template.no} · ${p.template.label}` : '—';
  $('#m-duration').textContent = planOk ? `${p.duration.toFixed(1)}s` : '—';
  $('#m-shots').textContent = planOk ? String(p.shots.length) : '—';
  $('#m-segments').textContent = planOk ? String(p.segments.length) : '—';
  $('#m-frames').textContent = S.frames.length ? String(S.frames.length) : planOk ? `${p.shots.length * p.density}` : '—';
  $('#m-subs').textContent = planOk ? String(p.shots.filter((s) => s.subtitle).length) : '—';
  $('#m-qa').textContent = S.qa ? `${S.qa.passes}/${S.qa.total}` : '—';
}

function renderSegments() {
  const plan = S.plan;
  const build = (host) => {
    if (!host) return;
    host.innerHTML = (plan?.ok ? plan.segments : []).map((seg) =>
      `<button type="button" data-seg="${seg.id}" data-start="${seg.start}" aria-pressed="false">${seg.label}</button>`).join('');
    host.querySelectorAll('[data-seg]').forEach((btn) => {
      btn.addEventListener('click', () => {
        player?.seek(Number(btn.dataset.start) + 0.02);
        announce(`跳到段落 ${btn.textContent}`);
      });
    });
  };
  build($('#segs'));
  build($('#segbar'));
}

function renderFilmstrip() {
  const host = $('#filmstrip');
  if (!host) return;
  const plan = S.plan;
  if (!plan?.ok) {
    host.innerHTML = '';
    return;
  }
  host.innerHTML = plan.shots.map((shot) => {
    const frame = S.frames.find((f) => f.shotId === shot.id);
    const thumb = frame
      ? `<img src="${frame.data}" alt="">`
      : `<div class="strip__ph">${shot.role === 'body' ? 'K' : 'CARD'}</div>`;
    return `<button class="strip" type="button" data-seek="${shot.start}" data-shot="${shot.id}" aria-current="false" title="${shot.label} · ${fmtTime(shot.start)}">
      ${thumb}<b>${shot.id} ${shot.label}</b><span>${shot.duration.toFixed(1)}s</span>
    </button>`;
  }).join('');
  host.querySelectorAll('[data-seek]').forEach((btn) => {
    btn.addEventListener('click', () => {
      player?.seek(Number(btn.dataset.seek) + 0.02);
      player?.play(false);
    });
  });
}

function markActive(shot, index) {
  S.activeShot = index;
  $$('#filmstrip .strip').forEach((btn) => {
    btn.setAttribute('aria-current', btn.dataset.shot === shot?.id ? 'true' : 'false');
  });
  const seg = player?.tickInfo().segment;
  $$('#segs [data-seg], #segbar [data-seg]').forEach((btn) => {
    btn.setAttribute('aria-pressed', btn.dataset.seg === seg?.id ? 'true' : 'false');
  });
}

/* 设置分镜时同步进度条上限，避免首次拖动被 max=1 截断 */
function setPlayerPlan(plan) {
  player?.setPlan(plan);
  const scrub = $('#scrub');
  if (scrub) scrub.max = String(plan?.duration || 1);
}

/* ------------------------------ 播放器 ------------------------------ */
function initPlayer() {
  player = new FilmPlayer($('#film'));  player.onTick((info) => {
    if (!info) return;
    const dur = info.duration || 0;
    $('#t-time').textContent = `${fmtTime(info.time)} / ${fmtTime(dur)}`;
    $('#t-shot').textContent = info.shot ? `${info.shot.id} ${info.shot.label}` : '—';
    const scrub = $('#scrub');
    if (scrub.max !== String(dur)) scrub.max = String(dur);
    if (document.activeElement !== scrub) scrub.value = String(info.time);
    $('#btn-play').textContent = player.playing ? 'Ⅱ' : '▶';
    $('#btn-play').setAttribute('aria-pressed', player.playing ? 'true' : 'false');
    markActive(info.shot, info.index);
    if (info.ended) announce('成片播放结束');
  });
  const stage = $('#filmstage');
  stage.addEventListener('click', (e) => {
    if (e.target.closest('button') || e.target.closest('input')) return;
    player.play(!player.playing);
  });
}

function bindTransport() {
  $('#btn-play').addEventListener('click', () => player?.play(!player.playing));
  $('#scrub').addEventListener('input', (e) => {
    // 先取值再暂停：暂停会触发一次 onTick 把进度条写回旧值
    const target = Number(e.target.value);
    player?.play(false);
    player?.seek(target);
  });
  $('#tool-safe').addEventListener('click', (e) => {
    const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
    e.currentTarget.setAttribute('aria-pressed', String(on));
    $('#safe').hidden = !on;
  });
  $('#tool-full').addEventListener('click', () => {
    const host = $('#viewport');
    if (!document.fullscreenElement) host.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#drawer').hidden) {
      closeDrawer();
      e.stopPropagation();
      return;
    }
    if (e.code === 'Space' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
      if (!S.plan?.ok) return;
      e.preventDefault();
      player?.play(!player.playing);
    }
  });
}

/* ------------------------------ 步骤 / 日志 ------------------------------ */
function buildRail() {
  $('#rail').innerHTML = STEPS.map((s, i) => `
    <li class="step" data-step="${s.id}" data-state="pending">
      <div class="step__top">
        <span class="step__no">${String(i + 1).padStart(2, '0')}</span>
        <span class="step__icon" aria-hidden="true"><svg viewBox="0 0 16 16" width="15" height="15">${ICONS[s.icon] || ''}</svg></span>
      </div>
      <h3>${s.name}</h3>
      <p>${s.sub}</p>
      <span class="step__state">等待</span>
    </li>`).join('');
}

function setStepState(stepId, state) {
  const el = $(`.step[data-step="${stepId}"]`);
  if (!el) return;
  el.dataset.state = state;
  const label = el.querySelector('.step__state');
  if (label) label.textContent = STATE_TEXT[state] || state;
}

function resetSteps(from = 0) {
  STEPS.forEach((s, i) => setStepState(s.id, i < from ? 'done' : 'pending'));
}

function pushLog(tag, message) {
  const list = $('#logs');
  if (list.querySelector('.logs__empty')) list.innerHTML = '';
  const t = S.startedAt ? (performance.now() - S.startedAt) / 1000 : 0;
  const li = document.createElement('li');
  li.className = 'log';
  li.dataset.tag = tag;
  li.innerHTML = `<span class="log__t">+${t.toFixed(1)}s</span><span class="log__tag">${tag}</span><span class="log__m"></span>`;
  li.querySelector('.log__m').textContent = message;
  const pane = $('#logpane');
  const near = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 60;
  list.appendChild(li);
  if (list.children.length > 240) list.removeChild(list.firstElementChild);
  if (near) pane.scrollTop = pane.scrollHeight;
  S.logs += 1;
  $('#logcount').textContent = String(S.logs);
}

function renderLogsEmpty() {
  const list = $('#logs');
  list.innerHTML = `<li class="logs__empty">日志会在运行后出现：素材清点、分镜编排、关键帧与成片导出都会逐步记录。</li>`;
  $('#logcount').textContent = '0';
}

function updateProgress(value, phase) {
  const pct = value == null ? null : Math.max(0, Math.min(100, value));
  if (pct != null) {
    $('#bar').style.width = `${pct}%`;
    $('#pct').textContent = `${Math.round(pct)}%`;
    $('#progress').setAttribute('aria-valuenow', String(Math.round(pct)));
  }
  if (phase) $('#phase').textContent = phase;
}

/* ------------------------------ 运行 ------------------------------ */
function setRunEnabled() {
  const can = S.inited && !S.running && !S.castPreparing && !!S.plan?.ok;
  $('#run').disabled = !can;
  $('#run').dataset.state = S.running ? 'running' : 'idle';
}

function makeSleep() {
  return (ms) => new Promise((resolve, reject) => {
    if (S.cancelled) return reject(new CancelledError());
    const total = Math.max(0, ms);
    const started = performance.now();
    let timer = 0;
    const tick = () => {
      if (S.cancelled) {
        clearTimeout(timer);
        clearInterval(check);
        return reject(new CancelledError());
      }
      if (performance.now() - started >= total) {
        clearTimeout(timer);
        clearInterval(check);
        resolve();
      }
    };
    const check = setInterval(tick, 60);
    timer = setTimeout(() => {
      clearInterval(check);
      resolve();
    }, total);
  });
}

function markBlocked(info) {
  S.running = false;
  clearInterval(progressTimer);
  $('#cancel').hidden = true;
  $('#run').dataset.state = 'idle';
  setRunEnabled();
  updateProgress(0, '素材不足 · 已阻断');
  const host = $('#banner');
  host.hidden = false;
  host.dataset.tone = 'warn';
  const list = (info.missing || []).map((m) => `<li>缺 <b>${m.label}</b> · 去跑${m.guide}</li>`).join('');
  host.innerHTML = `
    <span class="banner__icon" aria-hidden="true">!</span>
    <div class="banner__body">
      <b>${info.text || '素材不足'}</b>
      <p>${info.hint || '补齐素材后再生成成片'}</p>
      ${list ? `<ul class="banner__list">${list}</ul>` : ''}
    </div>
    <div class="banner__actions">
      <button class="btn btn--sm" type="button" data-go-line="${info.goLine || 'character'}">去跑对应线条</button>
      <button class="btn btn--sm btn--ghost" type="button" data-stale-dismiss>知道了</button>
    </div>`;
  host.querySelector('[data-go-line]').addEventListener('click', (e) => {
    post('gah:request-line', { suggestedLineId: e.currentTarget.dataset.goLine, prompt: S.prompt });
  });
  host.querySelector('[data-stale-dismiss]').addEventListener('click', hideBanner);
  pushLog('WARN', `${info.code || 'UPSTREAM_MISSING'} · ${info.text}；${info.hint}`);
  post('gah:error', { code: info.code || 'UPSTREAM_MISSING', message: info.text, stepId: 'S1', runId: S.runId });
  post('gah:state', { status: 'blocked', stepIndex: 0, progress: 0, runId: S.runId });
  announce('素材不足，已阻断运行');
}

async function startRun({ from = 0 } = {}) {
  if (S.running || S.castPreparing) return;
  if (S.cancelled) S.cancelled = false;

  const planNow = S.plan;
  if (!planNow?.ok && from === 0) {
    if (planNow?.outfitMissing) {
      markBlocked({
        code: 'OUTFIT_MISSING',
        text: '分段指定的套装不在装备线产物里，可能已被删除',
        hint: '去装备线补这套，或把「默认套装」改回自动',
        goLine: 'equipment',
        missing: [{ id: 'equipment', label: '装备 / 换装', guide: '装备 / 换装线' }]
      });
      return;
    }
    const template = TEMPLATES[S.params.K01] || TEMPLATES.showcase;
    const missing = coreMissing(template.id, S.upstream);
    markBlocked({
      text: `${template.label}需要${missing.map((m) => MATERIAL_LABEL[m.id]).join(' / ')}素材才能成片`,
      hint: missing.map((m) => `去跑${m.label}`).join(' / '),
      goLine: missing[0]?.line || 'character',
      missing: missing.map((m) => ({ id: m.id, label: MATERIAL_LABEL[m.id], guide: m.label }))
    });
    return;
  }
  if (from > 0 && !S.runPlan) {
    mtoast('还没有上一次的产物，先完整跑一遍');
    return;
  }

  S.running = true;
  S.cancelled = false;
  S.runId = 'run_' + Date.now().toString(36);
  S.startedAt = performance.now();
  S.currentStep = from;
  S.pendingStale = null;
  hideBanner();
  if (from === 0) {
    S.artifacts = [];
    S.frames = [];
    S.qa = null;
    S.summary = null;
    S.manifest = null;
    S.timeline = null;
    S.filmHtml = '';
    S.logs = 0;
    renderLogsEmpty();
    renderArtifacts();
    renderFilmstrip();
    updateMeta();
    $('#resultbar').hidden = true;
  } else {
    S.artifacts = S.artifacts.filter((a) => (a.stepIndex ?? 0) < from);
    renderArtifacts();
    S.frames = from >= 4 ? S.frames : [];
  }
  resetSteps(from);
  setRunEnabled();
  $('#cancel').hidden = false;
  $('#run').querySelector('.runbtn__label').textContent = from > 0 ? `从 S${from + 1} 重跑中` : '流水线运行中';
  updateProgress(0, from > 0 ? `Resume · 从 ${STEPS[from]?.en || ''} 重跑` : 'Running · 运行中');
  post('gah:state', { status: 'running', stepIndex: from, progress: 0, runId: S.runId });

  const total = Object.values(STEP_DURATION).reduce((a, b) => a + b, 0);
  const startAt = performance.now();
  clearInterval(progressTimer);
  progressTimer = setInterval(() => {
    const t = (performance.now() - startAt) / total;
    updateProgress(Math.min(95, t * 100));
  }, 160);

  const ctx = {
    runId: S.runId,
    params: S.params,
    prompt: S.prompt,
    seed: S.seed,
    upstream: S.upstream,
    provider: getProvider('keyart'),
    cast: S.cast,
    outfitBySegment: S.outfitBySegment || {},
    plan: from > 0 ? S.runPlan : null,
    frames: from >= 4 ? S.frames : [],
    artifacts: S.artifacts,
    timeline: null,
    filmHtml: '',
    qa: null,
    summary: null,
    manifest: null,
    cancelled: false,
    elapsed: () => performance.now() - S.startedAt,
    sleep: makeSleep(),
    log: (tag, msg) => pushLog(tag, msg),
    beginStep: (i, step) => {
      S.currentStep = i;
      S.stepIndex = i;
      setStepState(step.id, 'running');
      const done = Object.values(STEP_DURATION).slice(0, i).reduce((a, b) => a + b, 0);
      updateProgress((done / total) * 100, `${step.en} · ${step.name}`);
      post('gah:state', { status: 'running', stepIndex: i, progress: Math.round((done / total) * 100), runId: S.runId });
    },
    finishStep: (i) => {
      setStepState(STEPS[i].id, 'done');
    },
    addArtifact: (meta) => addArtifact(meta, S.currentStep),
    block: (info) => markBlocked(info)
  };
  Object.defineProperty(ctx, 'cancelled', { get: () => S.cancelled });

  try {
    await runPipeline(ctx, { fromIndex: from });
    S.running = false;
    clearInterval(progressTimer);
    S.frames = ctx.frames || [];
    S.runPlan = ctx.plan;
    S.plan = ctx.plan;
    S.timeline = ctx.timeline;
    S.filmHtml = ctx.filmHtml || '';
    S.qa = ctx.qa;
    S.summary = ctx.summary;
    S.manifest = ctx.manifest;
    $('#cancel').hidden = true;
    updateProgress(100, '完成 · 本地代理');
    $('#run').querySelector('.runbtn__label').textContent = '再生成一次';
    setRunEnabled();
    updateMeta();
    setPlayerPlan(S.plan);
    player?.setAspect(S.params.K04);
    renderSegments();
    renderFilmstrip();
    updateHud();
    renderResultBar();
    if (S.pendingStale) {
      const pending = S.pendingStale;
      S.pendingStale = null;
      markParamsStale(pending);
    }
    post('gah:done', {
      runId: S.runId,
      label: '本地 PV 代理',
      summary: S.summary,
      manifest: { schema: S.manifest.schema, assetId: S.manifest.assetId, artifacts: S.manifest.files.length },
      qa: { status: S.qa.status, blockers: S.qa.blockers, warns: S.qa.warns },
      upstream: {
        from: 'keyart',
        assetId: S.manifest.assetId,
        name: S.summary?.name,
        template: S.summary?.template,
        duration: S.summary?.duration,
        shots: S.summary?.shots,
        segments: S.summary?.segments,
        outfits: (S.outfits || []).map((o) => ({ id: o.id, name: o.name })),
        outfitBySegment: S.plan?.outfitBySegment || {},
        at: Date.now()
      }
    });
    announce('宣传片生成完成，可在成片预览里连续播放');
    if (S.params.K02) player?.seek(0);
  } catch (err) {
    S.running = false;
    clearInterval(progressTimer);
    $('#cancel').hidden = true;
    $('#run').dataset.state = 'idle';
    setRunEnabled();
    $('#run').querySelector('.runbtn__label').textContent = S.qa ? '再生成一次' : '生成成片';
    if (err.name === 'CancelledError' || S.cancelled) {
      S.cancelled = false;
      pushLog('WARN', 'CANCELLED · 已取消，保留已完成步骤的产物');
      const current = STEPS[S.stepIndex];
      if (current) setStepState(current.id, 'warn');
      updateProgress(undefined, '已取消');
      post('gah:state', { status: 'cancelled', stepIndex: S.stepIndex, progress: 0, runId: S.runId });
      mtoast('已取消，保留已完成产物', 'warn');
      return;
    }
    if (err.name === 'BlockedError') {
      // 阻断提示已由 markBlocked 展示，这里不再重复报错
      return;
    }
    pushLog('ERR', `运行失败 · ${err.message}`);
    updateProgress(undefined, '失败');
    post('gah:error', { code: err.code || 'RUN_FAILED', message: err.message, stepId: STEPS[S.stepIndex]?.id || 'S1', runId: S.runId });
    post('gah:state', { status: 'failed', stepIndex: S.stepIndex, progress: 0, runId: S.runId });
    console.error('[keyart] run failed', err);
  }
}

/* ------------------------------ 产物 ------------------------------ */
function addArtifact(meta, stepIndex) {
  const payloadText = meta.text != null ? meta.text : meta.data != null ? JSON.stringify(meta.data) : '';
  const hash = payloadText ? sha256Hex(payloadText).slice(0, 24) : sha256Hex(meta.id + ':' + S.seed).slice(0, 24);
  const bytes = meta.bytes != null
    ? meta.bytes
    : meta.canvas
      ? Math.round(meta.canvas.width * meta.canvas.height * 0.42)
      : payloadText.length;
  const artifact = { ...meta, bytes, hash, stepIndex };
  S.artifacts.push(artifact);
  if (meta.id === 'timeline') S.timeline = meta.data;
  renderArtifacts();
  post('gah:artifact', {
    id: artifact.id, name: artifact.name, kind: artifact.kind, bytes, hash,
    filename: artifact.filename, note: artifact.note
  });
  return artifact;
}

function artifactById(id) {
  return S.artifacts.find((a) => a.id === id);
}

function renderArtifacts() {
  const host = $('#artifacts');
  $('#artcount').textContent = String(S.artifacts.length);
  if (!S.artifacts.length) {
    host.innerHTML = `<li class="artifacts__empty">产物会在运行后出现：分镜脚本、分镜表、关键帧图集、时间轴、成片包与海报。</li>`;
    return;
  }
  host.innerHTML = S.artifacts.map((a) => `
    <li class="artifact" data-artifact="${a.id}">
      <button class="artifact__btn" type="button" data-open="${a.id}">
        <span class="artifact__icon" data-kind="${a.kind}" aria-hidden="true"></span>
        <span class="artifact__main">
          <span class="artifact__name">${a.name}</span>
          <span class="artifact__meta">${a.filename || ''} · ${formatBytes(a.bytes)}${a.note ? ' · ' + a.note : ''}</span>
        </span>
        <span class="artifact__hash mono">${a.hash.slice(0, 8)}</span>
      </button>
    </li>`).join('');
  host.querySelectorAll('[data-open]').forEach((btn) => {
    btn.addEventListener('click', () => openArtifact(btn.dataset.open));
  });
}

function openArtifact(id) {
  const a = artifactById(id);
  if (!a) return;
  const body = $('#drawerBody');
  $('#drawer-title').textContent = a.name;
  $('#drawer-kicker').textContent = `${a.kind.toUpperCase()} · ${a.filename || ''}`;
  let content = '';
  if (a.canvas) {
    content = `<img src="${a.canvas.toDataURL('image/png')}" alt="${a.name}" style="width:100%;border-radius:8px;border:1px solid var(--line)">
      <div class="drawer__meta"><span class="tag">${a.canvas.width} × ${a.canvas.height}</span><span class="tag">${formatBytes(a.bytes)}</span><span class="tag">${a.hash.slice(0, 16)}…</span></div>`;
  } else if (a.kind === 'html') {
    content = `<p class="drawer__empty">成片回放包：把关键帧、时间轴、字幕与片头片尾打进一个自包含 HTML，双击即可播放，也可交给别人看。</p>
      <div class="drawer__meta"><span class="tag">${formatBytes(a.bytes)}</span><span class="tag">关键帧回放</span><span class="tag">${a.hash.slice(0, 16)}…</span></div>`;
  } else if (a.id === 'storyboard' && a.data) {
    content = renderStoryboardTable(a.data);
  } else if (a.id === 'timeline' && a.data) {
    content = renderTimelineTable(a.data);
  } else if (a.data) {
    content = `<pre>${escapeHtml(JSON.stringify(a.data, null, 2))}</pre>
      <div class="drawer__meta"><span class="tag">${formatBytes(a.bytes)}</span><span class="tag">${a.hash.slice(0, 18)}…</span></div>`;
  } else {
    content = `<p class="drawer__empty">逻辑产物：演示模式不生成真实二进制文件，仅保留路径、体积与哈希。</p>`;
  }
  content += `<div class="drawer__section"><h3>操作</h3><div style="display:flex;gap:6px;flex-wrap:wrap">
    ${a.kind === 'html' ? `<button class="btn btn--sm" data-play="${a.id}">打开成片</button>` : ''}
    <button class="btn btn--sm" data-download="${a.id}">下载</button>
    <button class="btn btn--sm btn--ghost" data-close-drawer>关闭</button>
  </div></div>`;
  body.innerHTML = content;
  body.querySelectorAll('[data-download]').forEach((btn) => btn.addEventListener('click', () => downloadArtifact(btn.dataset.download)));
  body.querySelectorAll('[data-play]').forEach((btn) => btn.addEventListener('click', () => playFilmHtml(btn.dataset.play)));
  body.querySelectorAll('[data-close-drawer]').forEach((btn) => btn.addEventListener('click', closeDrawer));
  $('#drawer').hidden = false;
  $('#drawer-close').focus();
}

function renderStoryboardTable(data) {
  const rows = data.shots.map((s) => `
    <div class="slotrow">
      <b>${s.id} · ${s.label}</b>
      <span>${s.start.toFixed(1)}–${s.end.toFixed(1)}s · ${s.camera} · ${s.clip}</span>
      <i>${s.subtitle || '—'}${s.outfit ? ` · ${escapeHtml(s.outfit.name)}` : ''}${s.missing?.length ? ` · 缺 ${s.missing.join('/')}` : ''}</i>
    </div>`).join('');
  const used = [...new Set(data.shots.map((s) => s.outfit?.name).filter(Boolean))];
  return `<div class="slotlist">${rows}</div>
    <div class="drawer__meta"><span class="tag">${data.shots.length} 镜</span><span class="tag">${data.segments.length} 段</span><span class="tag">${data.duration.toFixed(1)}s</span><span class="tag">${data.aspect}</span>${used.length ? `<span class="tag">套装 ${used.map((n) => escapeHtml(n)).join(' / ')}</span>` : ''}</div>
    ${data.missing?.length ? `<div class="drawer__section"><h3>缺素材</h3>${data.missing.map((m) => `<p class="drawer__empty">${m.message}</p>`).join('')}</div>` : ''}`;
}

function renderTimelineTable(data) {
  const rows = data.segments.map((seg) => `
    <div class="slotrow"><b>${seg.id} ${seg.label}</b><span>${seg.start.toFixed(1)}–${seg.end.toFixed(1)}s</span><i>${seg.shots.join(' / ')}</i></div>`).join('');
  return `<div class="slotlist">${rows}</div>
    <div class="drawer__meta"><span class="tag">${data.fps} fps</span><span class="tag">${data.duration.toFixed(2)}s</span><span class="tag">${data.shots.length} 镜</span><span class="tag">${data.subtitles.length} 字幕</span></div>`;
}

function closeDrawer() {
  $('#drawer').hidden = true;
 }

/* ------------------------------ 下载 ------------------------------ */
function downloadText(name, text, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

function downloadArtifact(id) {
  const a = artifactById(id);
  if (!a) return;
  if (a.kind === 'html') {
    downloadText(a.filename || 'pv-film.html', a.text, 'text/html;charset=utf-8');
    mtoast(`已导出 ${a.filename || 'pv-film.html'}`);
    return;
  }
  if (a.data) {
    downloadText(a.filename || `${id}.json`, JSON.stringify(a.data, null, 2), 'application/json');
    mtoast(`已导出 ${a.filename || id + '.json'}`);
    return;
  }
  if (a.canvas) {
    a.canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = a.filename || `${id}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1200);
      mtoast(`已导出 ${a.filename || id + '.png'}`);
    }, 'image/png');
    return;
  }
  mtoast('逻辑产物：演示模式不生成真实文件', 'warn');
}

function playFilmHtml(id) {
  const a = artifactById(id);
  if (!a?.text) return;
  const blob = new Blob([a.text], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  const win = window.open(url, '_blank');
  if (!win) mtoast('浏览器拦截了新窗口，请用「下载成片包」', 'warn');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/* ------------------------------ 结果区 ------------------------------ */
function renderResultBar() {
  const bar = $('#resultbar');
  if (!S.summary || !S.qa) {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  const s = S.summary;
  $('#resultnote').textContent =
    `${s.template} · ${s.duration.toFixed(1)}s · ${s.shots} 镜 / ${s.segments} 段 · 关键帧 ${s.frames} · 字幕 ${s.subtitles} · QA ${S.qa.passes}/${S.qa.total}${s.missing ? ` · 缺 ${s.missing} 镜素材` : ''}`;
}

/* ------------------------------ 重置 / 绑定 ------------------------------ */
function resetAll() {
  S.running = false;
  S.cancelled = false;
  clearInterval(progressTimer);
  S.runId = '';
  S.stepIndex = 0;
  S.currentStep = 0;
  S.frames = [];
  S.artifacts = [];
  S.qa = null;
  S.summary = null;
  S.manifest = null;
  S.timeline = null;
  S.filmHtml = '';
  S.runPlan = null;
  S.logs = 0;
  S.startedAt = 0;
  hideBanner();
  resetSteps(0);
  renderLogsEmpty();
  renderArtifacts();
  updateProgress(0, 'Idle · 待机');
  $('#run').querySelector('.runbtn__label').textContent = '生成成片';
  $('#cancel').hidden = true;
  $('#resultbar').hidden = true;
  rebuildPlan();
  refreshEmpty();
  updateMeta();
  updateHud();
  renderSegments();
  renderFilmstrip();
  player?.seek(0);
  player?.play(false);
  setRunEnabled();
}

function bindEvents() {
  const prompt = $('#prompt');
  prompt.addEventListener('input', () => {
    S.prompt = prompt.value.trim();
    updateCount();
    S.seed = Number(S.params.G07) || seedFrom(S.prompt + '|' + S.params.K01);
    if (!S.running) {
      rebuildPlan();
      if (S.plan?.ok) {
        setPlayerPlan(S.plan);
        renderSegments();
        renderFilmstrip();
        updateMeta();
        updateHud();
      }
      refreshEmpty();
      const template = TEMPLATES[S.params.K01] || TEMPLATES.showcase;
      if (!S.qa) $('#run').querySelector('.runbtn__label').textContent = '生成成片';
    }
  });
  $('#clear').addEventListener('click', () => {
    prompt.value = '';
    prompt.dispatchEvent(new Event('input'));
    prompt.focus();
    $('#clear').hidden = true;
  });
  $('#run').addEventListener('click', () => {
    if (S.running) {
      S.cancelled = true;
      return;
    }
    startRun({ from: 0 });
  });
  $('#cancel').addEventListener('click', () => { S.cancelled = true; });
  $('#btn-rerun').addEventListener('click', () => startRun({ from: 0 }));

  const goLine = (line) => post('gah:request-line', { suggestedLineId: line, prompt: S.prompt });
  $('#btn-character').addEventListener('click', () => goLine('character'));
  $('#btn-animation')?.addEventListener('click', () => goLine('animation'));
  $('#btn-equipment')?.addEventListener('click', () => goLine('equipment'));
  $('#btn-fx')?.addEventListener('click', () => goLine('fx'));
  $('#btn-scene')?.addEventListener('click', () => goLine('scene'));
  $('#empty-cta').addEventListener('click', (e) => goLine(e.currentTarget.dataset.line || 'character'));

  $('#chips').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-example]');
    if (!btn) return;
    prompt.value = EXAMPLES[Number(btn.dataset.example)];
    prompt.dispatchEvent(new Event('input'));
    if (S.plan?.ok && !S.running) startRun({ from: 0 });
  });

  $('#tab-log').addEventListener('click', () => switchTab('log'));
  $('#tab-art').addEventListener('click', () => switchTab('art'));
  $('#tobottom').addEventListener('click', () => {
    const pane = $('#logpane');
    pane.scrollTop = pane.scrollHeight;
    $('#tobottom').hidden = true;
  });
  $('#logs').parentElement.addEventListener('scroll', () => {
    const pane = $('#logpane');
    const near = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 40;
    $('#tobottom').hidden = near;
  });

  $('#storyboard')?.addEventListener('click', () => downloadArtifact('storyboard'));
  $('#btn-storyboard').addEventListener('click', () => downloadArtifact('storyboard'));
  $('#btn-sheet').addEventListener('click', () => downloadArtifact('storyboard-sheet'));
  $('#btn-frames').addEventListener('click', () => downloadArtifact('keyframes'));
  $('#btn-timeline').addEventListener('click', () => downloadArtifact('timeline'));
  $('#btn-film').addEventListener('click', () => downloadArtifact('film'));
  $('#btn-poster').addEventListener('click', () => downloadArtifact('poster'));
  $('#btn-manifest').addEventListener('click', () => downloadArtifact('manifest'));

  $('#drawer-close').addEventListener('click', closeDrawer);
  $('#drawer').addEventListener('click', (e) => {
    if (e.target.matches('[data-close-drawer]')) closeDrawer();
  });

  bindTransport();
}

function switchTab(tab) {
  const logOn = tab === 'log';
  $('#tab-log').classList.toggle('is-active', logOn);
  $('#tab-art').classList.toggle('is-active', !logOn);
  $('#tab-log').setAttribute('aria-selected', String(logOn));
  $('#tab-art').setAttribute('aria-selected', String(!logOn));
  $('#logpane').hidden = !logOn;
  $('#artpane').hidden = logOn;
}

function buildChips() {
  $('#chips').innerHTML = EXAMPLES.map((ex, i) => `<button type="button" data-example="${i}">${ex}</button>`).join('');
}

function updateCount() {
  const v = $('#prompt').value;
  $('#count').textContent = `${v.length} / 120`;
  $('#clear').hidden = !v;
}

/* ------------------------------ 启动 ------------------------------ */
function init() {
  buildChips();
  buildRail();
  renderLogsEmpty();
  renderArtifacts();
  initPlayer();
  bindEvents();
  updateCount();
  updateProgress(0, 'Idle · 待机');
  S.prompt = EXAMPLES[0];
  $('#prompt').value = S.prompt;
  updateCount();
  S.seed = seedFrom(S.prompt);
  rebuildPlan();
  refreshEmpty();
  updateMeta();
  renderSegments();
  renderFilmstrip();
  setRunEnabled();
  $('#film').setAttribute('aria-label', '成片预览，等待素材与运行');

  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin) return;
    const msg = event.data;
    if (!msg || msg.v !== 1 || typeof msg.type !== 'string') return;
    if (!msg.type.startsWith('gah:')) return;
    switch (msg.type) {
      case 'gah:init':
        applyTheme(msg.payload?.theme);
        S.inited = true;
        if (msg.payload?.prompt) {
          S.prompt = msg.payload.prompt;
          $('#prompt').value = S.prompt;
          updateCount();
        }
        applyParams({ params: msg.payload?.params, explicit: msg.payload?.explicit }, { initial: true });
        applyUpstream(msg.payload?.upstream);
        setRunEnabled();
        break;
      case 'gah:upstream':
        applyUpstream(msg.payload?.upstream);
        break;
      case 'gah:params':
        applyParams(msg.payload);
        break;
      case 'gah:visibility':
        S.previewVisible = !!msg.payload?.visible;
        if (!S.previewVisible) player?.play(false);
        break;
      case 'gah:reset':
        resetAll();
        break;
      case 'gah:run':
        if (msg.payload?.prompt) {
          S.prompt = msg.payload.prompt;
          $('#prompt').value = S.prompt;
          updateCount();
        }
        startRun({ from: 0 });
        break;
      default:
        break;
    }
  });

  const hasParent = window.parent !== window;
  if (!hasParent) {
    S.inited = true;
    setRunEnabled();
    $('#runhint').textContent = '独立运行 · 没有上游时只能看空分镜';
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
    lineId: 'keyart',
    version: '0.1.0',
    modes: ['plan', 'storyboard', 'camera', 'keyframes', 'edit', 'export'],
    needsUpstream: ['character', 'animation', 'equipment', 'fx', 'scene']
  });
}

init();
