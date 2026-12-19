/* ------------------------------------------------------------------
   S5 剪辑与字幕 · 时间轴、字幕安全区、片头片尾、可下载成片包
   真实替换点：provider.editFilm（真实服务可回传已剪辑的序列）
------------------------------------------------------------------ */
import { buildFilmHtml } from '../../render/sheets.js';
import { frameSize } from '../../render/film.js';
import { formatBytes } from '../../../../shared/mock/deterministic.js';

function wrapWidth(ctx, text, maxWidth) {
  const chars = String(text || '').split('');
  const lines = [];
  let line = '';
  chars.forEach((ch) => {
    const test = line + ch;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = ch;
    } else {
      line = test;
    }
  });
  if (line) lines.push(line);
  return lines;
}

export async function runS5(ctx) {
  const plan = ctx.plan;
  const size = frameSize(plan.aspect.id);

  const timeline = {
    schema: 'gah.keyart.timeline/1',
    title: plan.title,
    template: { id: plan.template.id, no: plan.template.no, label: plan.template.label, en: plan.template.en },
    aspect: plan.aspect.label,
    grade: plan.grade.label,
    pacing: plan.pacing.label,
    fps: 12,
    duration: plan.duration,
    intro: plan.intro,
    outro: plan.outro,
    segments: plan.segments.map((s) => ({ ...s, shots: s.shots.slice() })),
    shots: plan.shots.map((shot) => ({
      id: shot.id,
      index: shot.index,
      role: shot.role,
      chapter: shot.chapter,
      label: shot.label,
      start: shot.start,
      end: shot.end,
      duration: shot.duration,
      transition: shot.transition,
      cross: shot.cross,
      clip: shot.clip,
      camera: shot.role === 'body'
        ? { from: shot.from, to: shot.to, distMul: shot.distMul || 1 }
        : { from: shot.from, to: shot.to },
      subtitle: shot.subtitle,
      mode: shot.mode,
      sources: shot.sources.slice(),
      missing: (shot.missing || []).slice(),
      keyframes: (shot.keyframes || []).map((k) => ({ t: k.t, u: k.u }))
    })),
    subtitles: plan.shots
      .filter((s) => s.subtitle)
      .map((s) => ({ shotId: s.id, start: s.start, end: s.end, text: s.subtitle, mode: s.mode }))
  };

  // 字幕宽度：按真实字号测量，超过两行视为截断
  const probe = document.createElement('canvas').getContext('2d');
  const subSize = Math.max(9, Math.round(size.h * 0.042));
  probe.font = `500 ${subSize}px "PingFang SC","Noto Sans SC",system-ui,sans-serif`;
  let maxRatio = 0;
  let truncated = 0;
  timeline.subtitles.forEach((line) => {
    const lines = wrapWidth(probe, line.text, size.w * 0.82);
    const widest = Math.max(...lines.map((l) => probe.measureText(l).width), 0);
    maxRatio = Math.max(maxRatio, widest / size.w);
    if (lines.length > 2) truncated += 1;
  });
  ctx.subtitleStats = { count: timeline.subtitles.length, maxRatio, truncated };

  ctx.log('EDIT', `时间轴 ${plan.duration.toFixed(2)}s · 12 fps · ${timeline.shots.length} 镜 / ${timeline.segments.length} 段`);
  await ctx.sleep(180);
  ctx.log('EDIT', `转场 切 ${plan.shots.filter((s) => s.transition === 'cut').length} · 叠化 ${plan.shots.filter((s) => s.transition === 'dissolve').length} · 黑场 ${plan.shots.filter((s) => s.transition === 'fade').length}`);
  ctx.log('EDIT', `字幕 ${timeline.subtitles.length} 条${truncated ? ` · ${truncated} 条超两行会被截断` : ' · 全部在安全区内'}`);
  ctx.log('EDIT', `片头 ${plan.intro ? '有' : '无'} · 片尾 ${plan.outro ? '有' : '无'} · 片名「${plan.title}」`);
  await ctx.sleep(180);

  const html = buildFilmHtml(plan, ctx.frames);
  ctx.filmHtml = html;
  ctx.addArtifact({
    id: 'film',
    name: '成片预览（HTML 回放包）',
    kind: 'html',
    text: html,
    filename: 'pv-film.html',
    note: `${plan.duration.toFixed(1)}s · ${plan.aspect.label} · 可直接打开播放`,
    bytes: html.length
  });
  ctx.log('EDIT', `成片回放包已生成 · ${formatBytes(html.length)} · 关键帧回放 + 字幕 + 片头片尾`);

  ctx.addArtifact({
    id: 'timeline',
    name: '时间轴数据',
    kind: 'json',
    data: timeline,
    filename: 'pv-timeline.json',
    note: `${timeline.shots.length} 镜 · ${timeline.subtitles.length} 条字幕`
  });
  ctx.log('EDIT', '时间轴已写入 · 与预览播放共用同一份切点');
  await ctx.sleep(200);
}
