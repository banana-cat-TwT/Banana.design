/* ------------------------------------------------------------------
   宣传图 / PV 线 · 分镜规划（纯函数）
   同一条规划同时驱动预览播放、关键帧渲染与导出的时间轴，
   避免「预览一套、产物另一套」。
------------------------------------------------------------------ */
import { ASPECTS, PACING, TEMPLATES, GRADES, SUBTITLE_MODES, GUIDE, MATERIAL_LABEL } from './templates.js';

export function materialState(upstream = {}) {
  return {
    character: !!upstream.character?.spec,
    animation: !!upstream.animation?.spec,
    equipment: !!upstream.equipment?.spec,
    fx: !!upstream.fx?.spec,
    scene: !!upstream.scene?.spec,
    item: !!upstream.item
  };
}

export function coreMissing(templateId, upstream) {
  const t = TEMPLATES[templateId] || TEMPLATES.showcase;
  const mats = materialState(upstream);
  return t.core.filter((k) => !mats[k]).map((k) => ({ id: k, ...GUIDE[k] }));
}

export function fmtTime(t) {
  const s = Math.max(0, Number(t) || 0);
  const m = Math.floor(s / 60);
  const sec = s - m * 60;
  return `${String(m).padStart(2, '0')}:${sec.toFixed(1).padStart(4, '0')}`;
}

function clipNames(upstream) {
  const list = upstream?.animation?.spec?.clips;
  return Array.isArray(list) && list.length ? list : ['idle'];
}

function sceneLabel(spec) {
  if (!spec) return '场景';
  const map = { indoor: '室内场景', outdoor: '户外场景', night: '夜景场景' };
  return `${map[spec.type] || '场景'} · ${spec.scaleM || 16} m`;
}

function fillCaption(text, ctx) {
  return String(text || '')
    .replace(/\{name\}/g, ctx.name)
    .replace(/\{gear\}/g, ctx.gear)
    .replace(/\{clip\}/g, ctx.clip)
    .replace(/\{fx\}/g, ctx.fx)
    .replace(/\{place\}/g, ctx.place)
    .replace(/\{title\}/g, ctx.title);
}

/* ------------------------------ 镜头配方 ------------------------------ */
function resolveBody(template, upstream) {
  const mats = materialState(upstream);
  const kept = [];
  const dropped = [];
  template.body.forEach((def) => {
    const need = def.needs || [];
    const lacking = need.filter((k) => !mats[k]);
    if (lacking.length) {
      dropped.push({
        key: def.key,
        label: def.label,
        needs: lacking,
        message: `镜头「${def.label}」缺少${lacking.map((k) => MATERIAL_LABEL[k]).join(' / ')}素材，已从分镜中移除`
      });
      return;
    }
    const soft = (def.optional || []).filter((k) => !mats[k]);
    kept.push({ def, soft });
  });
  return { kept, dropped };
}

function allocate(total, weights, min, floorCount) {
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  let list = weights.map((w) => Math.max(min, (w / sum) * total));
  const count = Math.max(floorCount, list.length);
  if (list.length > count) list = list.slice(0, count);
  let current = list.reduce((a, b) => a + b, 0);
  if (current > total && list.length) {
    // 先压掉超出部分，仍不低于单镜最短时长
    const slack = current - total;
    const room = list.map((d) => d - min);
    const roomSum = room.reduce((a, b) => a + b, 0) || 1;
    list = list.map((d, i) => d - slack * (room[i] / roomSum));
  }
  current = list.reduce((a, b) => a + b, 0);
  const diff = total - current;
  // 把零头补到最后一个镜头，保证合计精确
  list[list.length - 1] += diff;
  return list.map((d) => Math.max(0.8, Math.round(d * 20) / 20));
}

/* ------------------------------ 主规划 ------------------------------ */
export function planFilm({
  templateId = 'showcase', duration = 18, pacingId = 'standard', params = {}, seed = 0,
  upstream = {}, title = '未命名宣传片', prompt = ''
} = {}) {
  const template = TEMPLATES[templateId] || TEMPLATES.showcase;
  const pacing = PACING[pacingId] || PACING.standard;
  const missingCore = coreMissing(template.id, upstream);
  if (missingCore.length) {
    return { ok: false, template, missing: missingCore, prompt };
  }

  const mats = materialState(upstream);
  const { kept, dropped } = resolveBody(template, upstream);
  const warnings = [];
  if (!kept.length) {
    return { ok: false, template, missing: template.core.map((k) => ({ id: k, ...GUIDE[k] })), prompt };
  }

  const subtitleMode = SUBTITLE_MODES[params.K05] || SUBTITLE_MODES.lower;
  const aspect = ASPECTS[params.K04] || ASPECTS['16:9'];
  const grade = GRADES[params.K08] || GRADES.neutral;
  const density = Math.max(2, Math.min(4, Number(params.K09) || 3));
  const introOn = params.K06 !== false;
  const outroOn = params.K07 !== false;
  const introDur = introOn ? (pacing.id === 'fast' ? 1.3 : 1.8) : 0;
  const outroDur = outroOn ? (pacing.id === 'fast' ? 1.2 : 1.6) : 0;

  const captionCtx = {
    name: upstream.character?.spec?.subject || upstream.character?.name || '角色',
    gear: upstream.equipment?.name || upstream.equipment?.spec?.style || '装备',
    clip: clipNames(upstream).join(' / '),
    fx: upstream.fx?.spec?.type || '特效',
    place: sceneLabel(upstream.scene?.spec),
    title
  };

  let bodyShots = kept;
  let total = Number(duration) || 18;
  let bodyTotal = Math.max(2.4, total - introDur - outroDur);
  while (bodyShots.length > 2 && bodyShots.length * pacing.minShot > bodyTotal) {
    const droppedShot = bodyShots.pop();
    warnings.push(`时长不足，镜头「${droppedShot.def.label}」已省略`);
  }
  if (bodyShots.length * pacing.minShot > bodyTotal) {
    const need = introDur + outroDur + bodyShots.length * pacing.minShot;
    warnings.push(`最短镜头时长限制，成片时长从 ${total.toFixed(1)}s 调整为 ${need.toFixed(1)}s`);
    total = Math.round(need * 10) / 10;
    bodyTotal = total - introDur - outroDur;
  }

  const durations = allocate(bodyTotal, bodyShots.map((s) => s.def.weight), pacing.minShot, bodyShots.length);
  const dupe = durations.slice();

  const shots = [];
  let cursor = 0;
  let index = 0;
  const pushShot = (data) => {
    index += 1;
    const shot = { id: `K-${String(index).padStart(2, '0')}`, index, ...data };
    shot.start = Math.round(cursor * 100) / 100;
    shot.end = Math.round((cursor + data.duration) * 100) / 100;
    cursor = shot.end;
    shots.push(shot);
    return shot;
  };

  if (introOn) {
    pushShot({
      chapter: '片头', role: 'intro', key: 'intro', label: '片头卡',
      duration: introDur, from: 'wide', to: 'wide', clip: 'idle',
      subtitle: title, mode: subtitleMode.title ? 'title' : 'card',
      transition: 'fade', cross: 0, sources: template.core.slice(), missing: [],
      cameraMove: 0
    });
  }

  bodyShots.forEach(({ def, soft }, i) => {
    const caption = fillCaption(def.caption, captionCtx);
    pushShot({
      chapter: template.chapters[def.chapter] || '正片',
      role: 'body', key: def.key, label: def.label,
      duration: dupe[i], from: def.from, to: def.to, clip: def.clip,
      subtitle: subtitleMode.lower ? caption : '',
      mode: subtitleMode.lower ? 'lower' : 'none',
      transition: i === 0 && introOn ? 'fade' : pacing.transition,
      cross: pacing.cross,
      sources: def.sources.slice(),
      missing: soft,
      cameraMove: pacing.drift
    });
  });

  if (outroOn) {
    pushShot({
      chapter: '片尾', role: 'outro', key: 'outro', label: '片尾卡',
      duration: outroDur, from: 'wide', to: 'wide', clip: 'idle',
      subtitle: '本地演示代理 · 非最终画质',
      mode: 'end',
      transition: 'fade', cross: 0, sources: template.core.slice(), missing: [],
      cameraMove: 0
    });
  }

  // 段落：按章节分组，保证预览里有清晰的段落切换
  const segments = [];
  shots.forEach((shot) => {
    const last = segments[segments.length - 1];
    if (last && last.label === shot.chapter) {
      last.shots.push(shot.id);
      last.end = shot.end;
    } else {
      segments.push({
        id: `SEG-${String(segments.length + 1).padStart(2, '0')}`,
        label: shot.chapter,
        start: shot.start,
        end: shot.end,
        shots: [shot.id]
      });
    }
  });

  return {
    ok: true,
    template,
    pacing,
    aspect,
    grade,
    subtitleMode,
    density,
    title,
    duration: Math.round(cursor * 100) / 100,
    intro: introOn,
    outro: outroOn,
    shots,
    segments,
    missing: dropped,
    warnings,
    materials: mats,
    subjectHeight: upstream.character?.spec
      ? (Number(upstream.character.spec.heightCm) || 168) / 100
      : 0,
    prompt
  };
}

export function describeMissing(plan) {
  if (!plan) return '';
  if (!plan.ok) return plan.missing.map((m) => `缺${MATERIAL_LABEL[m.id] || m.id}：去跑${m.label}`).join('；');
  if (!plan.missing.length) return '';
  return plan.missing.map((m) => m.message).join('；');
}

/* 片名：优先用提示词，其次用角色名 + 模板名，保证可读且不会空着 */
export function deriveTitle(prompt, upstream, template) {
  const raw = String(prompt || '')
    .replace(/[，。,.、;；:：|/\\·•—\-]+/g, ' ')
    .replace(/快切|缓推|竖版|横版|秒|设置|参数/g, ' ')
    .trim();
  const first = raw.split(/\s+/).filter(Boolean).slice(0, 2).join(' · ');
  if (first.length >= 3) return first.slice(0, 18);
  const name = upstream?.character?.spec?.subject || upstream?.character?.name;
  return `${name || '未命名'} · ${template.label}`;
}

