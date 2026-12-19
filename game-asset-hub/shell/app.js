/* ------------------------------------------------------------------
   外壳启动：路由、导航、模块生命周期、参数联动、覆盖层
------------------------------------------------------------------ */
import { LINES, getLine, GLOBAL_PARAMS, CHARACTER_PARAMS, ANIMATION_PARAMS, FX_PARAMS, EQUIPMENT_PARAMS, SCENE_PARAMS, KEYART_PARAMS } from './registry.js';
import { Router, parseRoute } from './router.js';
import { LineBridge } from './bridge.js';
import { ParamPanel } from './params.js';
import { renderOverview, renderAbout, redrawChain } from './overview.js';
import { base64urlEncode, base64urlDecode } from '../shared/mock/deterministic.js';

const $ = (sel, root = document) => root.querySelector(sel);
const STATUS_TEXT = { available: '可用', building: '入口预留', planned: '规划中' };

const el = {
  navlist: $('#navlist'),
  navCount: $('#nav-count'),
  stage: $('#stage'),
  frame: $('#frame'),
  lineEyebrow: $('#line-eyebrow'),
  lineTitle: $('#line-title'),
  lineEn: $('#line-en'),
  lineBlurb: $('#line-blurb'),
  lineDeps: $('#line-deps'),
  crumb: $('#crumb'),
  params: $('#params'),
  paramsScroll: $('#params-scroll'),
  overlay: $('#overlay'),
  overlayPanel: $('#overlay-panel'),
  toasts: $('#toasts'),
  btnOverview: $('#btn-overview'),
  btnParams: $('#btn-params'),
  btnReset: $('#btn-reset'),
  paramsClose: $('#params-close'),
  btnCopy: $('#btn-copy-link'),
  btnResetLine: $('#btn-reset-line'),
  navOverview: $('#nav-overview'),
  navAbout: $('#nav-about')
};

const state = {
  lineId: 'item',
  // 每条可用线各自持有一个 iframe + bridge，切换时只隐藏不销毁，运行进度得以保留
  bridges: new Map(),
  // 跨线产物：角色线完成时缓存骨架/规格，动画线通过 init 或 gah:upstream 取用
  upstream: {},
  overlay: null,
  lastFocus: null,
  inferredShown: false,
  runs: {},
  lastParams: null
};

const AFFECT_MAP = new Map(
  [...GLOBAL_PARAMS, ...CHARACTER_PARAMS, ...ANIMATION_PARAMS, ...FX_PARAMS, ...EQUIPMENT_PARAMS, ...SCENE_PARAMS, ...KEYART_PARAMS].map((p) => [p.id, p.affects || []])
);

// 参数归属于哪条线：改某条线的参数时只让这条线标脏，其他线靠上游更新提示
const PARAM_LINE = new Map([
  ...CHARACTER_PARAMS.map((p) => [p.id, 'character']),
  ...ANIMATION_PARAMS.map((p) => [p.id, 'animation']),
  ...FX_PARAMS.map((p) => [p.id, 'fx']),
  ...EQUIPMENT_PARAMS.map((p) => [p.id, 'equipment']),
  ...SCENE_PARAMS.map((p) => [p.id, 'scene']),
  ...KEYART_PARAMS.map((p) => [p.id, 'keyart'])
]);

function computeStaleFrom(ids) {
  let min = Infinity;
  ids.forEach((id) => {
    (AFFECT_MAP.get(id) || []).forEach((stepId) => {
      const n = Number(String(stepId).slice(1)) - 1;
      if (Number.isFinite(n) && n < min) min = n;
    });
  });
  return Number.isFinite(min) ? min : null;
}

/* ------------------------------ 通用 ------------------------------ */
function toast(message, kind = 'info') {
  const node = document.createElement('div');
  node.className = 'toast';
  node.dataset.kind = kind;
  node.textContent = message;
  el.toasts.appendChild(node);
  setTimeout(() => {
    node.style.transition = 'opacity .3s var(--ease), transform .3s var(--ease)';
    node.style.opacity = '0';
    node.style.transform = 'translateY(6px)';
    setTimeout(() => node.remove(), 320);
  }, 2600);
}

function announce(text) {
  let node = document.getElementById('sr-status');
  if (!node) {
    node = document.createElement('p');
    node.id = 'sr-status';
    node.className = 'sr-only';
    node.setAttribute('aria-live', 'polite');
    document.body.appendChild(node);
  }
  node.textContent = text;
}

function readTheme() {
  const cs = getComputedStyle(document.documentElement);
  const keys = ['--paper', '--paper-1', '--paper-2', '--paper-3', '--ink', '--ink-1', '--ink-2', '--ink-3',
    '--line', '--line-2', '--terra', '--terra-1', '--terra-2', '--sage', '--gold', '--red', '--blue',
    '--stage', '--stage-1', '--stage-2', '--serif', '--sans', '--mono'];
  const out = {};
  keys.forEach((k) => { out[k] = cs.getPropertyValue(k).trim(); });
  return out;
}

function readPendingPrompt(lineId) {
  try {
    return localStorage.getItem('gah.pending.' + lineId) || '';
  } catch {
    return '';
  }
}

function writePendingPrompt(lineId, prompt) {
  try {
    if (prompt) localStorage.setItem('gah.pending.' + lineId, prompt);
  } catch {
    /* ignore */
  }
}

// 跨线提示词只生效一次：被 init 取走后即清除，避免下次刷新又带进来
function takePendingPrompt(lineId) {
  try {
    const v = localStorage.getItem('gah.pending.' + lineId) || '';
    if (v) localStorage.removeItem('gah.pending.' + lineId);
    return v;
  } catch {
    return '';
  }
}

/* ------------------------------ 跨线产物 ------------------------------ */
// 只缓存本次会话内存中的上游产物，不写 localStorage（与 spec §3.4 一致）
function upstreamFor(lineId) {
  if (lineId === 'animation') {
    const source = state.upstream.character;
    return source ? { ...source, from: 'character' } : null;
  }
  // 特效线可同时承接角色线（挂点 / 体型）与物品线（材质色彩）；两者都缺时返回 null
  if (lineId === 'fx') {
    const character = state.upstream.character || null;
    const item = state.upstream.item || null;
    if (!character && !item) return null;
    return { character, item, at: Math.max(character?.at || 0, item?.at || 0) };
  }
  // 装备线三条上游都可选：角色骨架必需，物品给材质来源，动画给叠加校验片段
  if (lineId === 'equipment') {
    const character = state.upstream.character || null;
    const item = state.upstream.item || null;
    const animation = state.upstream.animation || null;
    if (!character && !item && !animation) return null;
    return {
      character,
      item,
      animation,
      at: Math.max(character?.at || 0, item?.at || 0, animation?.at || 0)
    };
  }
  // 宣传图线把前六条线的产物合成一条成片：缺哪条由模块自己判定并给指引
  if (lineId === 'keyart') {
    const character = state.upstream.character || null;
    const animation = state.upstream.animation || null;
    const equipment = state.upstream.equipment || null;
    const fx = state.upstream.fx || null;
    const scene = state.upstream.scene || null;
    const item = state.upstream.item || null;
    if (!character && !scene) return null;
    return {
      character,
      animation,
      equipment,
      fx,
      scene,
      item,
      at: Math.max(
        character?.at || 0, animation?.at || 0, equipment?.at || 0,
        fx?.at || 0, scene?.at || 0, item?.at || 0
      )
    };
  }
  // 场景线承接所有已完成的产线：角色给尺度与骨架，装备给挂点，动画给片段，物品给主道具，特效给支点
  if (lineId === 'scene') {
    const character = state.upstream.character || null;
    const equipment = state.upstream.equipment || null;
    const animation = state.upstream.animation || null;
    const item = state.upstream.item || null;
    const fx = state.upstream.fx || null;
    if (!character && !item && !fx) return null;
    return {
      character,
      equipment,
      animation,
      item,
      fx,
      at: Math.max(character?.at || 0, equipment?.at || 0, animation?.at || 0, item?.at || 0, fx?.at || 0)
    };
  }
  return null;
}

function pushUpstream(lineId) {
  LINES.filter((l) => l.status === 'available' && l.dependencies.includes(lineId)).forEach((dep) => {
    const entry = state.bridges.get(dep.id);
    if (!entry?.ready) return;
    entry.bridge.send('gah:upstream', { upstream: upstreamFor(dep.id) });
  });
}

/* 装备线的套装列表同步到宣传图线的默认套装下拉 */
function syncOutfitOptions() {
  const outfits = state.upstream.equipment?.outfits || [];
  panel.setDynamicOptions('K10', outfits.map((o) => ({ value: o.id, label: o.name })));
}

/* ------------------------------ 导航 ------------------------------ */
function renderNav() {
  el.navCount.textContent = String(LINES.length);
  el.navlist.innerHTML = LINES.map((line) => `
    <li class="navitem">
      <button class="navitem__btn ${line.id === state.lineId ? 'is-active' : ''}"
        data-line="${line.id}" type="button"
        aria-current="${line.id === state.lineId ? 'true' : 'false'}"
        aria-label="${line.name}，${STATUS_TEXT[line.status]}">
        <span class="navitem__no">${line.no}</span>
        <span class="navitem__main">
          <span class="navitem__name">${line.name}</span>
          <span class="navitem__meta">${line.en} · ${STATUS_TEXT[line.status]}</span>
        </span>
        <span class="navitem__dot" data-status="${line.status}" data-running="false" title="${STATUS_TEXT[line.status]}"></span>
        <span class="navitem__state" hidden>运行中</span>
      </button>
    </li>`).join('');

  el.navlist.querySelectorAll('.navitem__btn').forEach((btn) => {
    btn.addEventListener('click', () => goLine(btn.dataset.line));
    btn.addEventListener('keydown', (e) => {
      const buttons = [...el.navlist.querySelectorAll('.navitem__btn')];
      const i = buttons.indexOf(btn);
      let next = -1;
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = (i + 1) % buttons.length;
      if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') next = (i - 1 + buttons.length) % buttons.length;
      if (e.key === 'Home') next = 0;
      if (e.key === 'End') next = buttons.length - 1;
      if (next >= 0) {
        e.preventDefault();
        buttons[next].focus();
      }
    });
  });
  applyRunIndicator();
  // 手机上导航横向滚动，切到靠后的线条时把当前项带进视野
  requestAnimationFrame(revealActiveNav);
}

function revealActiveNav() {
  const btn = el.navlist.querySelector('.navitem__btn.is-active');
  if (btn) btn.scrollIntoView({ behavior: 'auto', block: 'nearest', inline: 'center' });
}

function applyRunIndicator() {
  el.navlist.querySelectorAll('.navitem__btn').forEach((btn) => {
    const run = state.runs[btn.dataset.line] || {};
    const running = run.status === 'running';
    const dot = btn.querySelector('.navitem__dot');
    const tag = btn.querySelector('.navitem__state');
    dot.dataset.running = running ? 'true' : 'false';
    tag.hidden = !running;
    if (running) tag.textContent = `运行中 · S${(run.stepIndex || 0) + 1}`;
  });
}

function setNavRunning(lineId, status, stepIndex = 0) {
  state.runs[lineId] = { status, stepIndex };
  applyRunIndicator();
  if (status === 'running' && lineId === state.lineId) {
    announce(`线条运行中，步骤 ${stepIndex + 1}`);
  }
}

/* ------------------------------ 线条渲染 ------------------------------ */
function goLine(lineId) {
  if (!getLine(lineId)) return;
  closeOverlay({ fromRoute: false });
  router.go(lineId);
}

function renderLineHead(line) {
  el.crumb.textContent = `LINE ${line.no} / ${line.name}`;
  el.lineEyebrow.textContent = `LINE ${line.no} — ${line.en} PIPELINE`;
  el.lineTitle.childNodes[0].nodeValue = line.name + ' ';
  el.lineEn.textContent = line.en;
  el.lineBlurb.textContent = line.blurb;
  const deps = [];
  if (line.status === 'available') {
    if (line.id !== 'animation' && line.id !== 'equipment' && line.id !== 'scene' && line.id !== 'keyart') deps.push('<span class="dep">独立运行</span>');
    if (line.id === 'character') deps.push('<span class="dep dep--muted">已接入角色动画线</span>');
    if (line.id === 'animation') deps.push('<span class="dep dep--muted">需先完成单人角色线 · 承接骨架</span>');
    if (line.id === 'fx') deps.push('<span class="dep dep--muted">可带入角色挂点或物品材质 · 两者皆缺只提示</span>');
    if (line.id === 'equipment') deps.push('<span class="dep dep--muted">需角色骨架 · 可叠加动画线片段验证穿模</span>');
    if (line.id === 'scene') {
      deps.push('<span class="dep">可独立运行 · 仅环境</span>');
      deps.push('<span class="dep dep--muted">可带入角色 / 装备 / 动画 / 物品 / 特效 · 缺上游只出环境</span>');
    }
    if (line.id === 'keyart') {
      deps.push('<span class="dep">合成前六条线的产物</span>');
      deps.push('<span class="dep dep--muted">缺素材只标注不替代 · 按段落连续播放</span>');
    }
  } else {
    deps.push(`<span class="chip ${line.status === 'building' ? 'chip--building' : 'chip--planned'}">${STATUS_TEXT[line.status]}</span>`);
  }
  // 场景线与宣传图线的依赖已经在提示里逐项列清，避免手机端多出多行依赖徽标
  if (line.id !== 'scene' && line.id !== 'keyart') {
    line.dependencies.forEach((id) => {
      const up = getLine(id);
      if (up) deps.push(`<span class="dep" title="数据依赖：可选用上游产物">依赖 · ${up.name.split(' ')[0]}</span>`);
    });
  }
  deps.push(`<span class="ver">v${line.version}</span>`);
  el.lineDeps.innerHTML = deps.join('');
}

function ensureFrameShell() {
  if ($('#frame-module')) return;
  el.frame.innerHTML = `
    <div id="frame-module" hidden></div>
    <div id="frame-readonly" hidden></div>
    <div class="frame__skeleton" id="frame-skeleton" hidden>
      <div class="loader"><span class="loader__ring" aria-hidden="true"></span><p>正在装载线条模块…</p></div>
    </div>`;
}

function showSkeleton(show) {
  const sk = $('#frame-skeleton');
  if (!sk) return;
  sk.hidden = !show;
  el.frame.classList.toggle('is-loading', show);
  if (show) {
    sk.innerHTML = '<div class="loader"><span class="loader__ring" aria-hidden="true"></span><p>正在装载线条模块…</p></div>';
  }
}

function showModuleError(line) {
  const sk = $('#frame-skeleton');
  if (!sk) return;
  const back = line.id === 'character' ? 'item' : line.id === 'fx' ? 'animation' : line.id === 'scene' ? 'equipment' : line.id === 'keyart' ? 'scene' : 'character';
  sk.hidden = false;
  el.frame.classList.add('is-loading');
  sk.innerHTML = `
    <div class="panelstate">
      <span class="chip chip--planned">模块未响应</span>
      <h3>${escapeHtml(line.name)} 模块加载失败</h3>
      <p>3 秒内未收到 module 的 ready 握手。可以重试、单独打开模块，或先切到另一条可用线。</p>
      <div class="panelstate__actions">
        <button class="btn btn--primary" type="button" data-retry>重试加载</button>
        <a class="btn" href="${escapeHtml(line.moduleUrl)}?embed=1&v=1" target="_blank" rel="noopener">单独打开</a>
        <button class="btn btn--ghost" type="button" data-back>返回${escapeHtml(getLine(back)?.name?.split(' ')[0] || '角色')}线</button>
      </div>
    </div>`;
  sk.querySelector('[data-retry]')?.addEventListener('click', () => {
    const entry = state.bridges.get(line.id);
    if (entry) {
      entry.bridge.destroy();
      entry.host.remove();
      state.bridges.delete(line.id);
    }
    renderFrame(getLine(state.lineId));
  });
  sk.querySelector('[data-back]')?.addEventListener('click', () => goLine(back));
}

function renderReadonly(line) {
  const host = $('#frame-readonly');
  if (!host) return;
  const pending = readPendingPrompt(line.id);
  const deps = line.dependencies.map((id) => getLine(id)).filter(Boolean);
  const cta = line.id === 'item'
    ? `<button class="btn btn--primary" type="button" data-go="character">先看单人角色线</button>`
    : `<button class="btn btn--primary" type="button" data-go="character">先看单人角色线</button>
       <button class="btn btn--ghost" type="button" data-overview>查看依赖关系</button>`;

  host.innerHTML = `
    <div class="readonly">
      <div class="readonly__head">
        <span class="chip ${line.status === 'building' ? 'chip--building' : 'chip--planned'}">${STATUS_TEXT[line.status]}</span>
        <h2 class="readonly__title">${line.name} <em>${line.en}</em></h2>
        <p class="readonly__desc">${line.note}</p>
        ${pending ? `<p class="pnote" style="margin-top:2px">已带入提示词：<span class="mono">「${escapeHtml(pending)}」</span></p>` : ''}
      </div>
      <ol class="readonly__steps">
        ${line.steps.map((s) => `<li><span>${s.id}</span><b>${s.name}</b><i>${s.sub}</i></li>`).join('')}
      </ol>
      <div class="readonly__foot">
        <p>${deps.length ? '上游依赖：' + deps.map((d) => d.name.split(' ')[0]).join(' / ') : '无上游依赖'} · ${line.steps.length} 步 · 只读预览</p>
        <div class="readonly__cta">${cta}</div>
      </div>
    </div>`;
  host.querySelector('[data-go]')?.addEventListener('click', () => goLine('character'));
  host.querySelector('[data-overview]')?.addEventListener('click', () => openOverview());
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function frameHost(line) {
  const slot = $('#frame-module');
  let host = slot.querySelector(`.line-frame[data-line="${line.id}"]`);
  if (!host) {
    host = document.createElement('div');
    host.className = 'line-frame';
    host.dataset.line = line.id;
    slot.appendChild(host);
  }
  return host;
}

function sendParams(lineId) {
  const entry = state.bridges.get(lineId);
  if (!entry?.ready) return;
  const eff = panel.effective();
  entry.bridge.send('gah:params', {
    params: eff.values,
    explicit: panel.explicitIds(),
    apply: 'next'
  });
}

function renderFrame(line) {
  ensureFrameShell();
  const moduleSlot = $('#frame-module');
  const readonlySlot = $('#frame-readonly');
  const isAvailable = line.status === 'available';

  readonlySlot.hidden = isAvailable;
  moduleSlot.hidden = !isAvailable;

  if (!isAvailable) {
    renderReadonly(line);
    showSkeleton(false);
    [...moduleSlot.children].forEach((h) => { h.classList.add('is-idle'); });
    state.bridges.forEach((entry) => entry.bridge.setVisible(false));
    return;
  }

  // 非当前线折叠为 0 高度而非 display:none：iframe 视口尺寸不变，
  // 避免模块内部 ResizeObserver 量到 0 后把自身高度报成最小值。
  [...moduleSlot.children].forEach((h) => {
    const idle = h.dataset.line !== line.id;
    h.classList.toggle('is-idle', idle);
    if (idle) state.bridges.get(h.dataset.line)?.bridge.setVisible(false);
  });

  const entry = state.bridges.get(line.id);
  if (!entry) {
    const host = frameHost(line);
    host.hidden = false;
    showSkeleton(true);
    const created = { host, ready: false, bridge: null };
    created.bridge = new LineBridge({
      lineId: line.id,
      url: line.moduleUrl,
      title: line.name,
      getInit: () => ({
        params: panel.effective().values,
        explicit: panel.explicitIds(),
        theme: readTheme(),
        prompt: takePendingPrompt(line.id),
        locale: 'zh-CN',
        mode: 'mock',
        upstream: upstreamFor(line.id),
        supportedParams: line.supportedParams === 'all'
          ? [...GLOBAL_PARAMS, ...CHARACTER_PARAMS].map((p) => p.id)
          : line.supportedParams
      }),
      onReady: () => {
        created.ready = true;
        if (state.lineId !== line.id) {
          created.bridge.setVisible(false);
          return;
        }
        showSkeleton(false);
        state.lastParams = { ...panel.effective().values };
        sendParams(line.id);
        // ready 后再补一次上游：避免上游 done 与 iframe 握手交错时丢掉最后一份产物
        created.bridge.send('gah:upstream', { upstream: upstreamFor(line.id) });
      },
      onFail: () => {
        if (state.lineId === line.id) showModuleError(line);
      },
      onEvent: (type, payload) => handleModuleEvent(type, payload, line.id)
    });
    state.bridges.set(line.id, created);
    created.bridge.mount(host);
    return;
  }

  entry.host.hidden = false;
  const run = state.runs[line.id] || {};
  panel.setRunning(run.status === 'running');
  if (entry.ready) {
    showSkeleton(false);
    entry.bridge.setVisible(true);
    sendParams(line.id);
    entry.bridge.send('gah:upstream', { upstream: upstreamFor(line.id) });
  } else if (!entry.bridge.dead) {
    showSkeleton(true);
  } else {
    showSkeleton(false);
  }
}

function handleModuleEvent(type, payload, lineId) {
  const active = lineId === state.lineId;
  switch (type) {
    case 'gah:state': {
      const status = payload?.status || 'idle';
      setNavRunning(lineId, status, Number(payload?.stepIndex ?? 0));
      if (active) panel.setRunning(status === 'running');
      break;
    }
    case 'gah:artifact': {
      const artifact = payload?.artifact;
      // 角色线的 SPEC 是动画线的上游契约，无论当前是否在该线都要缓存
      if (lineId === 'character' && artifact?.id === 'spec' && artifact?.data) {
        state.upstream.character = {
          ...(state.upstream.character || {}),
          assetId: state.upstream.character?.assetId,
          spec: artifact.data,
          at: Date.now()
        };
        pushUpstream('character');
      }
      if (!active) break;
      if (artifact?.id === 'spec' && artifact?.data?.paramHints && !state.inferredShown) {
        const n = panel.applyInferred(artifact.data.paramHints, panel.explicitIds());
        if (n > 0) {
          state.inferredShown = true;
          state.lastParams = { ...panel.effective().values };
          toast(`本次运行有 ${n} 项按提示词补全`);
        }
      }
      break;
    }
    case 'gah:done': {
      setNavRunning(lineId, 'done');
      let pushed = false;
      if (payload?.upstream) {
        state.upstream[lineId] = payload.upstream;
        pushed = true;
      } else if (lineId === 'item' && payload?.summary) {
        // 物品线只回传 summary，这里包一层轻量上游产物，供特效线取材质与色彩
        state.upstream.item = {
          from: 'item',
          assetId: 'item_' + (payload.summary.seed ?? 'local'),
          name: payload.summary.name || '物品',
          summary: payload.summary,
          at: Date.now()
        };
        pushed = true;
      }
      if (pushed) {
        syncOutfitOptions();
        pushUpstream(lineId);
      }
      if (active) {
        panel.setRunning(false);
        toast(`已生成 · ${payload?.label || '本地代理'}`);
      }
      break;
    }
    case 'gah:error': {
      setNavRunning(lineId, 'error');
      if (active) {
        panel.setRunning(false);
        toast(`${payload?.code || 'ERROR'} · ${payload?.message || '运行失败'}`, 'warn');
      }
      break;
    }
    case 'gah:stale': {
      break;
    }
    case 'gah:request-line': {
      if (!active) break;
      const target = payload?.suggestedLineId;
      if (target && getLine(target)) {
        writePendingPrompt(target, payload?.prompt || '');
        toast(`已切换到 ${getLine(target).name}`);
        goLine(target);
      }
      break;
    }
    default:
      break;
  }
}

/* ------------------------------ 参数面板 ------------------------------ */
const panel = new ParamPanel({
  root: el.paramsScroll,
  toast,
  onchange: (e) => {
    const eff = panel.effective();
    state.inferredShown = false;
    const changed = Object.keys(eff.values).filter((id) => state.lastParams?.[id] !== eff.values[id]);
    state.lastParams = { ...eff.values };
    if (state.bridges.size) {
      const explicit = panel.explicitIds();
      state.bridges.forEach((entry, lineId) => {
        if (!entry.ready) return;
        const mine = changed.filter((id) => !PARAM_LINE.has(id) || PARAM_LINE.get(id) === lineId);
        entry.bridge.send('gah:params', {
          params: eff.values,
          explicit,
          apply: 'next',
          staleFrom: mine.length ? computeStaleFrom(mine) : null
        });
      });
    }
    if (e.kind === 'value' || e.kind === 'unlock' || e.kind === 'auto') {
      announce(`参数已更新：${e.id || ''}`);
    }
  }
});

/* ------------------------------ 路由 ------------------------------ */
const router = new Router((route) => {
  if (route.name === 'overview') {
    openOverview({ fromRoute: true });
    return;
  }
  if (state.overlay === 'overview') closeOverlay({ fromRoute: true });
  applyRoute(route);
});

function applyRoute(route) {
  const line = getLine(route.lineId) || getLine('item');
  const changed = state.lineId !== line.id;
  state.lineId = line.id;
  try { localStorage.setItem('gah.lastLine', line.id); } catch { /* ignore */ }

  renderNav();
  renderLineHead(line);
  panel.setLine(line);
  if (line.id === 'keyart') syncOutfitOptions();

  if (route.query.get('preset')) {
    const preset = route.query.get('preset');
    if (getLine(line.id)?.id === 'character') panel.applyPreset(preset);
  }
  if (route.query.get('p')) {
    try {
      const snap = JSON.parse(base64urlDecode(route.query.get('p')));
      if (snap && snap.line === line.id) {
        panel.applySnapshot(snap);
        toast('已从链接恢复参数');
      }
    } catch {
      toast('参数链接无法解析，已忽略', 'warn');
    }
  }
  if (route.query.get('seed')) {
    const seed = Number(route.query.get('seed'));
    if (Number.isFinite(seed) && seed > 0) {
      panel.applySnapshot({ params: { G07: Math.floor(seed) } });
    }
  }

  renderFrame(line);
  if (changed) {
    el.stage.scrollTop = 0;
    announce(`已进入 ${line.name}`);
  }
  document.body.classList.remove('params-open');
  el.btnParams?.setAttribute('aria-expanded', 'false');
}

/* ------------------------------ 覆盖层 ------------------------------ */
function openOverview({ fromRoute = false } = {}) {
  state.lastFocus = document.activeElement;
  state.overlay = 'overview';
  el.overlay.hidden = false;
  renderOverview(el.overlayPanel, {
    currentLine: state.lineId,
    onGo: (id) => {
      closeOverlay({ fromRoute: true });
      router.go(id);
    }
  });
  bindOverlayClose();
  if (!fromRoute && parseRoute().name !== 'overview') {
    history.pushState(null, '', '#/overview');
  }
  requestAnimationFrame(() => {
    el.overlayPanel.querySelector('.sheet__close')?.focus();
  });
}

function openAbout() {
  state.lastFocus = document.activeElement;
  state.overlay = 'about';
  el.overlay.hidden = false;
  renderAbout(el.overlayPanel);
  bindOverlayClose();
  requestAnimationFrame(() => {
    el.overlayPanel.querySelector('.sheet__close')?.focus();
  });
}

function bindOverlayClose() {
  el.overlayPanel.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => closeOverlay({ fromRoute: false }));
  });
}

function closeOverlay({ fromRoute = false } = {}) {
  if (!state.overlay) return;
  const wasOverview = state.overlay === 'overview';
  state.overlay = null;
  el.overlay.hidden = true;
  el.overlayPanel.innerHTML = '';
  if (!fromRoute && wasOverview && parseRoute().name === 'overview') {
    router.go(state.lineId);
  }
  if (state.lastFocus && document.contains(state.lastFocus)) state.lastFocus.focus();
  state.lastFocus = null;
}

el.overlay.addEventListener('click', (e) => {
  if (e.target === el.overlay) closeOverlay();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (state.overlay) {
      closeOverlay();
      return;
    }
    if (document.body.classList.contains('params-open')) {
      document.body.classList.remove('params-open');
      el.btnParams?.setAttribute('aria-expanded', 'false');
    }
  }
  if (e.key === 'Tab' && state.overlay) {
    const focusables = el.overlayPanel.querySelectorAll('button, [href], input, select, [tabindex]:not([tabindex="-1"])');
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    } else if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    }
  }
});

/* ------------------------------ 顶栏动作 ------------------------------ */
el.btnOverview?.addEventListener('click', () => openOverview());
el.navOverview?.addEventListener('click', () => openOverview());
el.navAbout?.addEventListener('click', () => openAbout());
el.btnParams?.addEventListener('click', () => {
  const open = document.body.classList.toggle('params-open');
  el.btnParams.setAttribute('aria-expanded', String(open));
});
el.paramsClose?.addEventListener('click', () => {
  document.body.classList.remove('params-open');
  el.btnParams?.setAttribute('aria-expanded', 'false');
});

el.btnReset?.addEventListener('click', () => {
  panel.resetLine();
  state.upstream = {};
  panel.setDynamicOptions('K10', []);
  state.bridges.forEach((entry) => {
    if (entry.ready) entry.bridge.send('gah:reset', {});
  });
  pushUpstream('character');
  pushUpstream('item');
  pushUpstream('animation');
  pushUpstream('equipment');
  pushUpstream('fx');
  pushUpstream('scene');
  toast('已重置参数与结果');
});

el.btnResetLine?.addEventListener('click', () => {
  panel.resetLine();
  const entry = state.bridges.get(state.lineId);
  if (entry?.ready) entry.bridge.send('gah:reset', {});
  if (state.lineId === 'character' || state.lineId === 'item') {
    delete state.upstream[state.lineId];
    pushUpstream(state.lineId);
  }
  toast('本线已重置');
});

el.btnCopy?.addEventListener('click', async () => {
  const snap = panel.snapshot();
  const encoded = base64urlEncode(JSON.stringify(snap));
  const url = `${location.origin}${location.pathname}#/${state.lineId}?p=${encoded}`;
  try {
    await navigator.clipboard.writeText(url);
    toast('参数链接已复制');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = url;
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast('参数链接已复制'); } catch { toast('复制失败，请手动复制地址栏', 'warn'); }
    ta.remove();
  }
});

/* ------------------------------ 启动 ------------------------------ */
function boot() {
  try {
    const saved = localStorage.getItem('gah.lastLine');
    if (!location.hash && saved && getLine(saved)) {
      history.replaceState(null, '', '#/' + saved);
    }
  } catch { /* ignore */ }

  router.start();

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    revealActiveNav();
    if (state.overlay !== 'overview') return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => redrawChain(el.overlayPanel), 120);
  });

  window.addEventListener('unhandledrejection', (e) => {
    console.warn('[shell] 未处理 Promise', e.reason);
  });
}

panel.render();
boot();

window.GAH_SHELL = { panel, router, state };
