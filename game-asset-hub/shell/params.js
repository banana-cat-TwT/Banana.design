/* ------------------------------------------------------------------
   参数面板：schema 渲染、来源、锁定、联动、预设、持久化
------------------------------------------------------------------ */
import {
  LINES, GLOBAL_PARAMS, CHARACTER_PARAMS, ANIMATION_PARAMS, FX_PARAMS, EQUIPMENT_PARAMS, SCENE_PARAMS, KEYART_PARAMS, GROUP_META,
  GLOBAL_GROUP_ORDER, CHARACTER_GROUP_ORDER, ANIMATION_GROUP_ORDER, FX_GROUP_ORDER, EQUIPMENT_GROUP_ORDER,
  SCENE_GROUP_ORDER, KEYART_GROUP_ORDER, PRESETS, PALETTES
} from './registry.js';

const STORE_KEY = 'gah.panel.v1';

const SRC_LABEL = { default: '默认', preset: '预设', panel: '面板', prompt: '提示词' };

function loadStore() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return { lines: {}, groups: {} };
    const data = JSON.parse(raw);
    return {
      lines: data && typeof data.lines === 'object' ? data.lines : {},
      groups: data && typeof data.groups === 'object' ? data.groups : {}
    };
  } catch {
    return { lines: {}, groups: {} };
  }
}

function saveStore(store) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch {
    /* 降级为内存，不影响本次操作 */
  }
}

function defaultValues(params) {
  const v = {};
  params.forEach((p) => { v[p.id] = p.default; });
  return v;
}

function paletteColors(paletteId) {
  const p = PALETTES[paletteId] || PALETTES.moss;
  return { primary: p.primary, secondary: p.secondary, skin: p.skin };
}

export function resolveConflicts(values) {
  const v = { ...values };
  const notices = [];

  if (v.C02 === 'chibi' && Number(v.C03) !== 3) {
    v.C03 = 3;
    notices.push({ id: 'chibi-head', text: 'Q版体型按 3 头身计算，头身比已锁定。', code: 'PARAM_CONFLICT' });
  }
  if (v.G05 === 'mobile' && String(v.G04) === '4096') {
    v.G04 = '2048';
    notices.push({ id: 'mobile-tex', text: '移动平台贴图上限 2K，已自动降级。', code: 'TEX_SIZE_CLAMPED' });
  }
  if (v.G05 === 'mobile' && Number(v.C16) > 15000) {
    v.C16 = 15000;
    notices.push({ id: 'mobile-tris', text: '移动平台面数上限 15k，预算已钳制。', code: 'TOPO_BUDGET_CLAMPED' });
  }
  if (v.C02 === 'chibi' && Number(v.C16) > 8000) {
    v.C16 = 8000;
    notices.push({ id: 'chibi-tris', text: 'Q版面数上限 8k，预算已钳制。', code: 'TOPO_BUDGET_CLAMPED' });
  }
  if (v.G01 === 'realistic' && v.C02 === 'chibi') {
    v.C15 = 'cartoon';
    notices.push({ id: 'style-chibi', text: '写实风格与 Q版体型冲突，贴图已切换为卡通色块。', code: 'PARAM_CONFLICT' });
  }
  if (v.G03 === 'draft' && v.C06 === 'complex') {
    notices.push({ id: 'draft-complex', text: '草稿精度下复杂服装会简化细节，建议提高精度档。', code: 'CONCEPT_DETAIL_REDUCED' });
  }
  if (v.G05 === 'mobile' && String(v.F07) === '4096') {
    v.F07 = '2048';
    notices.push({ id: 'mobile-atlas', text: '移动平台图集上限 2K，已自动降级。', code: 'ATLAS_SIZE_CLAMPED' });
  }
  if (String(v.F07) === '1024' && Number(v.F06) === 24) {
    notices.push({ id: 'atlas-density', text: '1K 图集切 24 帧，单格不足 256 px，建议提高图集规格。', code: 'ATLAS_DENSITY_LOW' });
  }
  if (v.F08 === false && v.F01 === 'rain') {
    notices.push({ id: 'rain-loop', text: '雨水通常需要循环，关闭后会按单次降水出帧。', code: 'LOOP_DISABLED_RAIN' });
  }
  if (v.C13 === 'humanoid32' && v.C02 === 'chibi') {
    notices.push({ id: 'chibi-fingers', text: 'Q版体型下手指骨按比例缩短，可能不可见。', code: 'PARAM_CONFLICT' });
  }
  if (Number(v.E04) < 0.97) {
    notices.push({ id: 'equip-tight', text: '紧配（< 0.97×）会压缩内衬间隙，S6 穿模校验可能报警。', code: 'EQUIP_FIT_TIGHT' });
  }
  if (v.E02 === 'plate' && Number(v.E04) > 1.07) {
    notices.push({ id: 'equip-loose', text: '板甲松配在跑动时会摆动，建议 0.98–1.04×。', code: 'EQUIP_FIT_LOOSE' });
  }
  if (v.E02 === 'robe' && (v.E03 === 'steel' || v.E03 === 'bronze')) {
    notices.push({ id: 'equip-material', text: '法袍配硬质主材质会按内衬处理，建议改用织布或复合。', code: 'EQUIP_MATERIAL_MISMATCH' });
  }
  if (v.K01 === 'teaser' && v.K05 === 'off') {
    notices.push({ id: 'teaser-title', text: '氛围先导通常需要片名条，字幕已关闭时只剩画面。', code: 'KEYART_TITLE_OFF' });
  }
  if (v.K01 === 'combat' && Number(v.K02) < 12) {
    notices.push({ id: 'combat-short', text: '战斗片段不足 12 秒时，交锋镜头会被压缩到最短时长。', code: 'KEYART_DURATION_SHORT' });
  }
  if (v.K04 === '9:16' && (v.K05 === 'lower' || v.K05 === 'both')) {
    notices.push({ id: 'vertical-sub', text: '竖版下三分之一会压住更多画面，建议改用片名条或缩短文案。', code: 'KEYART_SAFE_AREA' });
  }
  if (v.K03 === 'fast' && Number(v.K02) >= 32) {
    notices.push({ id: 'fast-long', text: '快切配长时长会出现大量短镜头，段落感会变弱。', code: 'KEYART_PACING_MISMATCH' });
  }
  if (String(v.K09) === '4' && Number(v.K02) >= 30) {
    notices.push({ id: 'keyframe-weight', text: '4 帧/镜配长时长会显著增大成片回放包体积。', code: 'KEYART_PAYLOAD_HEAVY' });
  }
  if (v.S01 === 'indoor' && Number(v.S02) > 24) {
    v.S02 = 24;
    notices.push({ id: 'scene-scale', text: '室内单间边长上限 24 m，场地尺度已钳制。', code: 'SCENE_SCALE_CLAMPED' });
  }
  if (v.S01 === 'night' && v.S05 === 'daylight') {
    v.S05 = 'moonlight';
    notices.push({ id: 'scene-night', text: '夜景场景已把光照预设切到月光，避免白天光比。', code: 'SCENE_LIGHT_SWITCH' });
  }
  if (v.S05 === 'studio' && Number(v.S07) > 0.7) {
    v.S07 = 0.7;
    notices.push({ id: 'scene-fog', text: '棚灯预设下雾浓度上限 70%，避免洗掉轮廓。', code: 'SCENE_FOG_CLAMPED' });
  }
  if (v.S05 === 'daylight' && Number(v.S06) < 4200) {
    notices.push({ id: 'scene-wb', text: '日光预设通常 5000–6500 K，当前色温偏暖，人物肤色会偏橙。', code: 'SCENE_WB_DRIFT' });
  }
  if (v.S04 === 'dense' && Number(v.S02) < 12) {
    notices.push({ id: 'scene-tight', text: '小场地配密集道具会压缩通行空间，S3 避让检查可能报警。', code: 'SCENE_TIGHT' });
  }
  if (v.S04 === 'dense' && v.G03 === 'draft') {
    notices.push({ id: 'scene-draft', text: '草稿精度下密集道具会简化轮廓，建议标准或高精度。', code: 'SCENE_DETAIL_REDUCED' });
  }
  if (v.S01 === 'indoor' && Number(v.S03) > 6) {
    notices.push({ id: 'scene-ceiling', text: '室内层高超过 6 m 会按挑高空间计算，注意梁下净空。', code: 'SCENE_CEILING_HIGH' });
  }
  return { values: v, notices };
}

export class ParamPanel {
  constructor({ root, onchange, toast }) {
    this.root = root;
    this.onchange = onchange || (() => {});
    this.toast = toast || (() => {});
    this.line = null;
    this.params = [];
    this.values = {};
    this.sources = {};
    this.touched = new Set();
    this.activePreset = null;
    this.running = false;
    this.store = loadStore();
    this.open = { ...this.store.groups };
    this.root.addEventListener('click', (e) => this._onClick(e));
    this.root.addEventListener('change', (e) => this._onChange(e));
    this.root.addEventListener('input', (e) => this._onInput(e));
  }

  setLine(line) {
    this.line = line;
    this.params = this._paramsFor(line);
    this.values = defaultValues(this.params);
    this.sources = {};
    this.params.forEach((p) => { this.sources[p.id] = 'default'; });
    this.touched = new Set();
    this.activePreset = null;

    const saved = this.store.lines[line.id];
    if (saved && saved.values) {
      Object.entries(saved.values).forEach(([id, value]) => {
        if (this._paramById(id) && this._validValue(this._paramById(id), value)) {
          this.values[id] = value;
          this.sources[id] = saved.sources?.[id] || 'panel';
          this.touched.add(id);
        }
      });
      if (saved.preset && PRESETS[saved.preset]) this.activePreset = saved.preset;
    }
    this._applyPaletteDefaults();
    this.render();
  }

  _paramsFor(line) {
    if (!line) return [...GLOBAL_PARAMS];
    if (line.supportedParams === 'all') return [...GLOBAL_PARAMS, ...CHARACTER_PARAMS];
    if (line.id === 'animation') return [...GLOBAL_PARAMS, ...ANIMATION_PARAMS];
    if (line.id === 'fx') return [...GLOBAL_PARAMS, ...FX_PARAMS];
    if (line.id === 'equipment') return [...GLOBAL_PARAMS, ...EQUIPMENT_PARAMS];
    if (line.id === 'scene') return [...GLOBAL_PARAMS, ...SCENE_PARAMS];
    if (line.id === 'keyart') return [...GLOBAL_PARAMS, ...KEYART_PARAMS];
    return [...GLOBAL_PARAMS, ...CHARACTER_PARAMS];
  }

  /* 动态选项：套装来自上游装备产物，接入后替换下拉项 */
  setDynamicOptions(id, options) {
    const def = this._paramById(id);
    if (!def) return;
    const list = [{ value: 'auto', label: '自动（沿用场景 / 第一套）' }, ...(options || [])];
    const current = this.values[id];
    // 显式选过的套装被删掉时保留一个失效占位，让下游明确报「素材不足」而不是悄悄换成别的套
    if ((options || []).length && current && current !== 'auto' && !list.some((o) => o.value === current)) {
      const prev = (def.options || []).find((o) => o.value === current);
      list.splice(1, 0, { value: current, label: `${prev?.label || current}（已失效）`, stale: true });
    }
    const key = list.map((o) => o.value + ':' + o.label).join('|');
    if (def._dynamicKey === key) return;
    def._dynamicKey = key;
    def.options = list;
    if (!this._validValue(def, this.values[id])) {
      this.values[id] = 'auto';
      this.sources[id] = 'default';
    }
    const row = this.root.querySelector(`[data-prow="${id}"]`);
    if (!row) return;
    const wrap = document.createElement('div');
    wrap.innerHTML = this._row(def);
    if (wrap.firstElementChild) row.replaceWith(wrap.firstElementChild);
  }

  _paramById(id) {    return this.params.find((p) => p.id === id) || null;
  }

  _validValue(def, value) {
    if (!def) return false;
    if (def.type === 'range' || def.type === 'number') {
      const n = Number(value);
      return Number.isFinite(n) && n >= def.min - 0.001 && n <= def.max + 0.001;
    }
    if (def.type === 'toggle') return typeof value === 'boolean';
    if (def.type === 'color') return /^#[0-9a-f]{6}$/i.test(String(value));
    return def.options ? def.options.some((o) => o.value === value) : typeof value === 'string';
  }

  _isSupported(id) {
    if (!this.line) return false;
    if (this.line.status !== 'available') return false;
    if (this.line.supportedParams === 'all') return true;
    return this.line.supportedParams.includes(id);
  }

  _applyPaletteDefaults() {
    if (!this._isSupported('C09')) return;
    const colors = paletteColors(this.values.G02);
    if (!this.touched.has('C09')) this.values.C09 = colors.primary;
    if (!this.touched.has('C10')) this.values.C10 = colors.secondary;
    if (!this.touched.has('C08')) this.values.C08 = colors.skin;
  }

  effective() {
    return resolveConflicts(this.values);
  }

  explicitIds() {
    return [...this.touched];
  }

  perLine() {
    const values = {};
    this.touched.forEach((id) => { values[id] = this.values[id]; });
    return values;
  }

  snapshot() {
    return {
      v: 1,
      line: this.line?.id || 'character',
      preset: this.activePreset || undefined,
      params: this.perLine()
    };
  }

  _setValue(id, value, source = 'panel') {
    const def = this._paramById(id);
    if (!def) return;
    this.values[id] = value;
    this.sources[id] = source;
    if (source === 'panel' || source === 'preset') this.touched.add(id);
    if (id === 'G02') this._applyPaletteDefaults();
    if (source === 'preset' && this.activePreset) {
      Object.entries(PRESETS[this.activePreset].params).forEach(([pid, pv]) => {
        if (this._isSupported(pid)) {
          this.values[pid] = pv;
          this.sources[pid] = 'preset';
          this.touched.add(pid);
        }
      });
    }
    this._persist();
  }

  applyPreset(id) {
    const preset = PRESETS[id];
    if (!preset) return;
    this.activePreset = id;
    Object.entries(preset.params).forEach(([pid, pv]) => {
      if (this._isSupported(pid)) {
        this.values[pid] = pv;
        this.sources[pid] = 'preset';
        this.touched.add(pid);
      }
    });
    this._applyPaletteDefaults();
    this._persist();
    this.render();
    this.onchange({ kind: 'preset', preset: id, values: this.values, explicit: this.explicitIds() });
    this.toast(`已应用预设：${preset.name}`);
  }

  applySnapshot(snapshot) {
    if (!snapshot || !snapshot.params) return false;
    let applied = 0;
    if (snapshot.preset && PRESETS[snapshot.preset] && this._isSupported('C01')) {
      const preset = PRESETS[snapshot.preset];
      Object.entries(preset.params).forEach(([pid, pv]) => {
        if (this._isSupported(pid)) {
          this.values[pid] = pv;
          this.sources[pid] = 'preset';
          this.touched.add(pid);
        }
      });
      this.activePreset = snapshot.preset;
    }
    Object.entries(snapshot.params).forEach(([id, value]) => {
      const def = this._paramById(id);
      if (!def || !this._isSupported(id) || !this._validValue(def, value)) return;
      this.values[id] = value;
      this.sources[id] = 'panel';
      this.touched.add(id);
      applied += 1;
    });
    this._applyPaletteDefaults();
    this._persist();
    this.render();
    return applied > 0;
  }

  resetLine() {
    this.values = defaultValues(this.params);
    this.sources = {};
    this.params.forEach((p) => { this.sources[p.id] = 'default'; });
    this.touched = new Set();
    this.activePreset = null;
    this._applyPaletteDefaults();
    this._persist();
    this.render();
    this.onchange({ kind: 'reset', values: this.values, explicit: [] });
  }

  setRunning(running) {
    this.running = running;
    if (!running) {
      this.render();
      return;
    }
    this.root.querySelectorAll('button, input, select').forEach((el) => {
      if (el.dataset.always === '1') return;
      el.disabled = true;
    });
    this.root.classList.add('is-running');
    const note = this.root.querySelector('[data-running-note]');
    if (note) note.hidden = false;
    this.root.querySelectorAll('[data-running-note]').forEach((n) => { n.hidden = false; });
  }

  applyInferred(inferred, explicit = []) {
    if (!inferred) return 0;
    const skip = new Set(explicit);
    let count = 0;
    Object.entries(inferred).forEach(([id, value]) => {
      const def = this._paramById(id);
      if (!def || !this._isSupported(id)) return;
      if (skip.has(id) || this.touched.has(id)) return;
      if (!this._validValue(def, value)) return;
      if (this.values[id] === value) return;
      this.values[id] = value;
      this.sources[id] = 'prompt';
      count += 1;
    });
    if (count) {
      this._applyPaletteDefaults();
      this._persist();
      this.render();
    }
    return count;
  }

  _persist() {
    this.store.lines[this.line?.id || 'character'] = {
      values: this.perLine(),
      sources: Object.fromEntries([...this.touched].map((id) => [id, this.sources[id]])),
      preset: this.activePreset
    };
    saveStore(this.store);
  }

  /* ------------------------------ 渲染 ------------------------------ */
  render() {
    if (!this.line) return;
    const line = this.line;
    const supportedAll = line.status === 'available' && line.supportedParams === 'all';
    const groups = [];
    if (supportedAll) groups.push(this._presetBlock());
    if (line.status !== 'available') {
      groups.push(`<p class="pnotice pnotice--info">${line.status === 'building'
        ? '该线模块本轮未接入：参数契约已预留，仅展示可用项。'
        : '该线规划中：参数将在契约冻结后开放。'}</p>`);
    }
    groups.push(this._renderGroups(GLOBAL_GROUP_ORDER, true));
    if (supportedAll) {
      groups.push(this._renderGroups(CHARACTER_GROUP_ORDER, false));
    } else if (line.id === 'animation') {
      groups.push(this._renderGroups(ANIMATION_GROUP_ORDER, false));
    } else if (line.id === 'fx') {
      groups.push(this._renderGroups(FX_GROUP_ORDER, false));
    } else if (line.id === 'equipment') {
      groups.push(this._renderGroups(EQUIPMENT_GROUP_ORDER, false));
    } else if (line.id === 'scene') {
      groups.push(this._renderGroups(SCENE_GROUP_ORDER, false));
    } else if (line.id === 'keyart') {
      groups.push(this._renderGroups(KEYART_GROUP_ORDER, false));
    } else if (line.id === 'item') {
      groups.push(`<div class="pgroup"><div class="pgroup__head"><span class="pgroup__title">本线参数</span></div>
        <p class="pempty">物品线参数（类别、材质、轴心等）随 iframe 模块在下一批并入，本轮只保留入口。</p></div>`);
    } else {
      groups.push(`<div class="pgroup"><div class="pgroup__head"><span class="pgroup__title">本线参数</span></div>
        <p class="pempty">规划线暂无可运行参数。</p></div>`);
    }
    this.root.innerHTML = `
      <p class="pnotice pnotice--info" data-running-note hidden>运行中参数暂不可改，本次运行结束后生效。</p>
      ${this._conflictNotes()}
      ${groups.join('')}
    `;
    this._updateRanges();
    if (this.running) this.setRunning(true);
  }

  _conflictNotes() {
    const { notices } = resolveConflicts(this.values);
    if (!notices.length) return '';
    return notices.slice(0, 3).map((n) =>
      `<div class="pnotice" data-code="${n.code}"><b>${n.code}</b> · ${n.text}</div>`
    ).join('');
  }

  _presetBlock() {
    const cards = Object.entries(PRESETS).map(([id, p]) => `
      <button class="preset ${this.activePreset === id ? 'is-active' : ''}" data-preset="${id}" type="button" ${this.running ? 'disabled' : ''}>
        <b>${p.name}</b><i>${p.meta}</i>
      </button>`).join('');
    return `<div class="pgroup" data-group="presets" data-open="true">
      <div class="pgroup__head" style="padding-bottom:8px">
        <span class="pgroup__title">预设 Presets</span>
        <span class="pgroup__count">4</span>
      </div>
      <div class="preset-grid">${cards}</div>
    </div>`;
  }

  _renderGroups(order, isGlobal) {
    const used = [];
    order.forEach((g) => {
      const defs = this.params.filter((p) => p.group === g && p.scope === (isGlobal ? 'global' : 'line'));
      if (!defs.length) return;
      const meta = GROUP_META[g] || { title: g };
      const defaultOpen = g === 'advanced' ? false : (this.open[g] !== false);
      const rows = defs.map((p) => this._row(p)).join('');
      used.push(`<div class="pgroup" data-group="${g}" data-open="${defaultOpen}">
        <button class="pgroup__head" type="button" data-toggle-group="${g}" aria-expanded="${defaultOpen}">
          <span class="pgroup__title">${meta.title}</span>
          <span class="pgroup__count">${defs.length}</span>
          <svg class="pgroup__chev" viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M2 4l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>
        </button>
        <div class="pgroup__body">${rows}</div>
      </div>`);
    });
    return used.join('');
  }

  _row(def) {
    const id = def.id;
    const supported = this._isSupported(id);
    const value = this.values[id];
    const source = this.sources[id] || 'default';
    const reason = !supported
      ? (this.line?.id === 'item' ? '物品线 v1 不支持，仅映射风格与色盘'
        : this.line?.id === 'animation'
          ? (['G01', 'G02'].includes(id)
            ? '角色外观来自上游角色线产物，动画线不重采样'
            : '动画线不改角色资产，接入真实渲染 / 服务后开放')
          : this.line?.id === 'fx'
            ? (['G01', 'G02'].includes(id)
              ? '特效外观由类型与上游产物决定，本线不重采样角色 / 物品外观'
              : '特效线不产出网格与贴图，接入真实渲染 / 服务后开放')
            : this.line?.id === 'equipment'
              ? (['G01', 'G02'].includes(id)
                ? '装备颜色由材质与物品来源决定，本线不重采样角色 / 物品外观'
                : ['G03', 'G04'].includes(id)
                  ? '贴图预算沿用上游角色线，装备线不再单独设定'
                  : '装备线不改角色资产，接入真实渲染 / 服务后开放')
              : this.line?.id === 'scene'
                ? (['G01'].includes(id)
                  ? '场景材质由类型与色盘决定，本线不重采样上游角色外观'
                  : ['G03', 'G04', 'G05'].includes(id)
                    ? '场景不产出角色贴图，精度档只作用于上游角色资产'
                    : ['G06'].includes(id)
                      ? '场景自带天空与环境背景，视口底色不生效'
                      : ['G08', 'G09', 'G10'].includes(id)
                        ? '场景固定导出 GLB 逻辑包，布光由光照预设（S05）驱动'
                        : '场景线不改上游资产，接入真实服务后开放')
                : this.line?.id === 'keyart'
                  ? (['G01', 'G02'].includes(id)
                    ? '成片外观来自上游角色 / 场景产物，宣传图线不重采样'
                    : ['G03', 'G04', 'G05'].includes(id)
                      ? '成片按 12 fps 关键帧回放，贴图与平台预算沿用上游'
                      : ['G06'].includes(id)
                        ? '成片自带画幅与安全区，视口底色不生效'
                        : ['G08', 'G09', 'G10'].includes(id)
                          ? '宣传图线固定导出成片包与分镜产物，布光沿用场景线'
                          : '宣传图线不改上游资产，接入真实服务后开放')
              : this.line?.status === 'building' ? '本轮未接入模块'
            : this.line?.status === 'planned' ? '规划中' : '本线不支持')
      : '';
    return `<div class="prow" data-prow="${id}">
      <div class="prow__top">
        <span class="plabel" id="lbl-${id}">${def.label}</span>
        <span class="pid">${def.id}</span>
        ${supported ? `<span class="psrc" data-src="${source}">${SRC_LABEL[source] || '默认'}</span>
        <button class="plock" type="button" data-lock="${id}" data-locked="${this.touched.has(id)}" title="恢复自动" aria-label="恢复 ${def.label} 为自动">${this.touched.has(id) ? '●' : '○'}</button>` : ''}
      </div>
      ${this._control(def, value, supported)}
      ${reason ? `<p class="pnote pnote--off">${reason}</p>` : (def.note ? `<p class="pnote">${def.note}</p>` : '')}
    </div>`;
  }

  _control(def, value, supported) {
    const dis = supported ? '' : 'disabled';
    const id = def.id;
    switch (def.type) {
      case 'segmented':
        return `<div class="seg" role="group" aria-labelledby="lbl-${id}">${def.options.map((o) => {
          const off = o.disabled || !supported;
          return `<button type="button" data-pid="${id}" data-value="${o.value}" aria-pressed="${String(value) === String(o.value)}" ${off ? 'disabled' : ''} title="${o.reason || ''}">${o.label}</button>`;
        }).join('')}</div>`;
      case 'select':
        return `<select class="pselect" data-pid="${id}" aria-labelledby="lbl-${id}" ${dis}>
          ${def.options.map((o) => `<option value="${o.value}" ${String(value) === String(o.value) ? 'selected' : ''} ${o.disabled ? 'disabled' : ''}>${o.label}${o.disabled ? ' · ' + (o.reason || '不可用') : ''}</option>`).join('')}
        </select>`;
      case 'range': {
        const min = def.min, max = def.max, step = def.step || 1;
        const pct = ((value - min) / (max - min)) * 100;
        return `<div class="prange">
          <input type="range" data-pid="${id}" min="${min}" max="${max}" step="${step}" value="${value}" style="--fill:${pct}%" aria-labelledby="lbl-${id}" ${dis}>
          <output data-out="${id}">${this._fmtRange(def, value)}</output>
        </div>`;
      }
      case 'color': {
        const opts = def.options || [];
        const known = opts.some((o) => String(o.value).toLowerCase() === String(value).toLowerCase());
        const sw = opts.map((o) => `<button type="button" class="swatch" data-pid="${id}" data-value="${o.value}" style="background:${o.swatch || o.value}" aria-pressed="${String(value).toLowerCase() === String(o.value).toLowerCase()}" title="${o.label}" aria-label="${o.label}" ${dis}></button>`).join('');
        return `<div class="swatches">${sw}
          <label class="swatch swatch--color" style="background:${value}" title="自定义颜色" aria-label="自定义颜色">
            <input type="color" data-pid="${id}" value="${value}" ${dis}>
          </label>
          ${known ? '' : '<span class="micro" style="align-self:center">自定义</span>'}
        </div>`;
      }
      case 'toggle':
        return `<button type="button" class="pswitch" data-pid="${id}" role="switch" aria-checked="${!!value}" aria-label="${def.label}" ${dis}></button>`;
      case 'number': {
        const auto = def.id === 'G07';
        return `<div style="display:flex;gap:6px;align-items:center">
          <input class="pselect" type="number" data-pid="${id}" min="${def.min ?? 0}" max="${def.max ?? 4294967295}" step="${def.step || 1}" value="${value}" aria-labelledby="lbl-${id}" ${dis}>
          ${auto ? `<button type="button" class="btn btn--ghost btn--sm" data-auto="${id}" ${dis}>自动</button>` : ''}
        </div>`;
      }
      default:
        return '';
    }
  }

  _fmtRange(def, value) {
    if (def.id === 'C16') return Math.round(value / 1000) + 'k tris';
    if (def.id === 'C03') return Number(value).toFixed(1).replace(/\.0$/, '') + ' 头';
    if (def.id === 'E04') return Number(value).toFixed(2) + ' ×';
    if (def.id === 'S02' || def.id === 'S03') return Number(value).toFixed(1).replace(/\.0$/, '') + ' m';
    if (def.id === 'S06') return Math.round(value) + ' K';
    if (def.id === 'S07') return Math.round(Number(value) * 100) + '%';
    const unit = def.unit || '';
    return `${value}${unit ? ' ' + unit : ''}`;
  }

  _updateRanges() {
    this.root.querySelectorAll('input[type="range"]').forEach((el) => {
      const pct = ((el.value - el.min) / (el.max - el.min)) * 100;
      el.style.setProperty('--fill', pct + '%');
    });
  }

  /* ------------------------------ 事件 ------------------------------ */
  _onClick(e) {
    const preset = e.target.closest('[data-preset]');
    if (preset) { this.applyPreset(preset.dataset.preset); return; }

    const toggle = e.target.closest('[data-toggle-group]');
    if (toggle) {
      const g = toggle.dataset.toggleGroup;
      const group = toggle.closest('.pgroup');
      const open = group.dataset.open !== 'false';
      group.dataset.open = String(!open);
      toggle.setAttribute('aria-expanded', String(!open));
      this.open[g] = !open;
      this.store.groups = { ...this.store.groups, ...this.open };
      saveStore(this.store);
      return;
    }

    const lock = e.target.closest('[data-lock]');
    if (lock) {
      const id = lock.dataset.lock;
      const def = this._paramById(id);
      this.touched.delete(id);
      this.sources[id] = 'default';
      this.values[id] = def?.default;
      this._applyPaletteDefaults();
      this._persist();
      this.render();
      this.onchange({ kind: 'unlock', id, values: this.values, explicit: this.explicitIds() });
      return;
    }

    const auto = e.target.closest('[data-auto]');
    if (auto) {
      this.values[auto.dataset.auto] = 0;
      this.touched.delete(auto.dataset.auto);
      this.sources[auto.dataset.auto] = 'default';
      this._persist();
      this.render();
      this.onchange({ kind: 'auto', id: auto.dataset.auto, values: this.values, explicit: this.explicitIds() });
      return;
    }

    const seg = e.target.closest('.seg [data-pid]');
    if (seg && !seg.disabled) {
      this._setValue(seg.dataset.pid, seg.dataset.value, 'panel');
      this.render();
      this.onchange({ kind: 'value', id: seg.dataset.pid, value: seg.dataset.value, values: this.values, explicit: this.explicitIds() });
      return;
    }

    const sw = e.target.closest('.swatch[data-pid]');
    if (sw && !sw.disabled) {
      this._setValue(sw.dataset.pid, sw.dataset.value, 'panel');
      this.render();
      this.onchange({ kind: 'value', id: sw.dataset.pid, value: sw.dataset.value, values: this.values, explicit: this.explicitIds() });
      return;
    }

    const swt = e.target.closest('.pswitch[data-pid]');
    if (swt && !swt.disabled) {
      const id = swt.dataset.pid;
      this._setValue(id, !this.values[id], 'panel');
      this.render();
      this.onchange({ kind: 'value', id, value: this.values[id], values: this.values, explicit: this.explicitIds() });
    }
  }

  _onChange(e) {
    const el = e.target;
    const id = el.dataset?.pid;
    if (!id) return;
    const def = this._paramById(id);
    if (!def) return;
    let value = el.value;
    if (def.type === 'range' || def.type === 'number') {
      value = Number(value);
      if (!Number.isFinite(value)) return;
      value = Math.min(def.max, Math.max(def.min, value));
    }
    this._setValue(id, value, 'panel');
    this.render();
    this.onchange({ kind: 'value', id, value, values: this.values, explicit: this.explicitIds() });
  }

  _onInput(e) {
    const el = e.target;
    if (el.type !== 'range') return;
    const id = el.dataset.pid;
    const def = this._paramById(id);
    if (!def) return;
    const pct = ((el.value - el.min) / (el.max - el.min)) * 100;
    el.style.setProperty('--fill', pct + '%');
    const out = this.root.querySelector(`[data-out="${id}"]`);
    if (out) out.textContent = this._fmtRange(def, Number(el.value));
  }
}
