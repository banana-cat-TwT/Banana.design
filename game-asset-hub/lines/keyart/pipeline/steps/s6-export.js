/* ------------------------------------------------------------------
   S6 成片合成与导出 · 分镜脚本、分镜表、海报、QA 与 manifest
   真实替换点：provider.exportFilm
------------------------------------------------------------------ */
import { renderStoryboardSheet, renderPoster } from '../../render/sheets.js';
import { frameSize } from '../../render/film.js';
import { QA_DEFS } from '../../data/templates.js';
import { hashObject, sha256Hex, formatBytes } from '../../../../shared/mock/deterministic.js';

const qa = (id, state, detail) => {
  const def = QA_DEFS.find((d) => d.id === id) || { id, label: id, threshold: '' };
  return { id, label: def.label, threshold: def.threshold, state, detail };
};

function luminance(canvas) {
  const ctx = canvas.getContext('2d');
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let sum = 0;
  let n = 0;
  for (let i = 0; i < data.length; i += 4 * 37) {
    sum += (data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722) / 255;
    n += 1;
  }
  return n ? sum / n : 0;
}

export async function runS6(ctx) {
  const plan = ctx.plan;
  const frames = ctx.frames || [];
  const size = frameSize(plan.aspect.id);

  const storyboard = {
    schema: 'gah.keyart.storyboard/1',
    title: plan.title,
    template: plan.template.no + ' · ' + plan.template.label,
    duration: plan.duration,
    aspect: plan.aspect.label,
    grade: plan.grade.label,
    pacing: plan.pacing.label,
    materials: plan.materials,
    outfits: plan.outfitBySegment || {},
    segments: plan.segments,
    shots: plan.shots.map((shot) => ({
      id: shot.id,
      role: shot.role,
      chapter: shot.chapter,
      label: shot.label,
      start: shot.start,
      end: shot.end,
      duration: shot.duration,
      camera: shot.role === 'body' ? `${shot.from} → ${shot.to}` : '固定',
      clip: shot.clip,
      transition: shot.transition,
      subtitle: shot.subtitle,
      outfit: shot.outfit || null,
      sources: shot.sources,
      missing: shot.missing || [],
      keyframes: (shot.keyframes || []).map((k) => ({ t: k.t, u: k.u }))
    })),
    missing: plan.missing,
    warnings: plan.warnings
  };
  ctx.addArtifact({
    id: 'storyboard',
    name: '分镜脚本',
    kind: 'json',
    data: storyboard,
    filename: 'pv-storyboard.json',
    note: `${plan.shots.length} 镜 · ${plan.segments.length} 段${plan.missing.length ? ` · 缺 ${plan.missing.length} 镜素材` : ''}`
  });
  ctx.log('EXPORT', `分镜脚本 · ${plan.shots.length} 镜 · 缺素材 ${plan.missing.length} 条已写入`);

  const sheet = renderStoryboardSheet(plan);
  ctx.addArtifact({
    id: 'storyboard-sheet',
    name: '分镜表',
    kind: 'canvas',
    canvas: sheet,
    filename: 'pv-storyboard.png',
    note: '镜号 / 时长 / 机位 / 字幕 / 素材来源'
  });

  const poster = renderPoster(plan, {
    env: ctx.cast?.env, spec: ctx.cast?.spec, light: ctx.cast?.light, character: ctx.cast?.character
  });
  ctx.addArtifact({
    id: 'poster',
    name: '海报帧',
    kind: 'canvas',
    canvas: poster,
    filename: 'pv-poster.png',
    note: '1280 × 720 · 收束镜 62% 处'
  });
  const lum = luminance(poster);
  ctx.log('EXPORT', `海报帧已渲染 · 平均亮度 ${(lum * 100).toFixed(1)}%`);
  await ctx.sleep(220);

  const perShot = plan.shots.map((shot) => ({
    id: shot.id,
    count: frames.filter((f) => f.shotId === shot.id).length,
    need: shot.role === 'body' ? plan.density : 1
  }));
  const shortShot = perShot.filter((s) => s.count < s.need);
  const bodySegments = plan.segments.filter((s) => s.label !== '片头' && s.label !== '片尾');
  const charShots = plan.shots.filter((s) => s.role === 'body' && s.sources.includes('character'));
  const charOk = charShots.every((s) => s.coverage?.inFrame !== false);
  const subStats = ctx.subtitleStats || { count: 0, maxRatio: 0, truncated: 0 };
  const sumDur = plan.shots.reduce((a, s) => a + s.duration, 0);

  const items = [
    qa('QA-K01', Math.abs(sumDur - plan.duration) <= 0.2 ? 'pass' : 'warn', `${sumDur.toFixed(2)}s / ${plan.duration.toFixed(2)}s`),
    qa('QA-K02', shortShot.length ? 'warn' : 'pass', shortShot.length ? `${shortShot.length} 镜关键帧不足` : `${frames.length} 帧`),
    qa('QA-K03', !charShots.length ? 'pass' : charOk ? 'pass' : 'warn', !charShots.length ? '无角色镜头' : charOk ? '全部入画' : '存在出画镜头'),
    qa('QA-K04', bodySegments.length >= 2 ? 'pass' : 'warn', `${bodySegments.length} 个正片段落`),
    qa('QA-K05', subStats.truncated ? 'warn' : 'pass', `${subStats.count} 条 · 最宽 ${(subStats.maxRatio * 100).toFixed(0)}%`),
    qa('QA-K06', plan.missing.length ? 'warn' : 'pass', plan.missing.length ? `${plan.missing.length} 镜因缺素材跳过` : '素材齐全'),
    qa('QA-K07', Math.abs(size.ratio - plan.aspect.ratio) < 0.01 ? 'pass' : 'warn', `${plan.aspect.label} · ${size.w}×${size.h}`),
    qa('QA-K08', lum < 0.1 || lum > 0.94 ? 'warn' : lum < 0.18 || lum > 0.86 ? 'warn' : 'pass', `亮度 ${(lum * 100).toFixed(1)}% · ${plan.grade.label}`)
  ];
  const blockers = items.filter((i) => i.state === 'blocker').length;
  const warns = items.filter((i) => i.state === 'warn').length;
  const passes = items.filter((i) => i.state === 'pass').length;
  ctx.qa = {
    status: blockers ? 'blocker' : warns ? 'warn' : 'pass',
    blockers,
    warns,
    passes,
    total: items.length,
    items,
    luminance: Number(lum.toFixed(3))
  };
  ctx.log('QA', `QA ${blockers ? 'BLOCKER' : warns ? 'WARN' : 'PASS'} · ${passes}/${items.length} 通过`);
  items.forEach((i) => {
    if (i.state !== 'pass') ctx.log('QA', `${i.id} ${i.state.toUpperCase()} · ${i.label} · ${i.detail}`);
  });
  await ctx.sleep(240);

  const artifactText = JSON.stringify({ poster: 'png', storyboard: 'json', timeline: 'json' });
  const manifest = {
    schema: 'gah.keyart.manifest/1',
    assetId: 'keyart_' + sha256Hex(storyboard.title + '|' + plan.duration + '|' + ctx.seed).slice(0, 6),
    kind: 'keyart',
    title: plan.title,
    template: plan.template.id,
    duration: plan.duration,
    aspect: plan.aspect.label,
    fps: 12,
    qa: { status: ctx.qa.status, passes, warns, blockers },
    inputs: Object.keys(plan.materials).filter((k) => plan.materials[k]),
    missing: plan.missing.map((m) => m.key),
    files: [
      'pv-storyboard.json',
      'pv-storyboard.png',
      'keyframes.png',
      'pv-timeline.json',
      'pv-film.html',
      'pv-poster.png'
    ],
    seed: ctx.seed,
    artifacts: [
      { id: 'poster', bytes: 0, hash: hashObject(artifactText) },
      { id: 'timeline', hash: hashObject(JSON.stringify(ctx.plan.shots.length)) }
    ]
  };
  ctx.manifest = manifest;
  ctx.summary = {
    name: plan.title,
    template: plan.template.label,
    duration: plan.duration,
    shots: plan.shots.length,
    segments: plan.segments.length,
    frames: frames.length,
    subtitles: subStats.count,
    missing: plan.missing.length
  };
  ctx.addArtifact({
    id: 'manifest',
    name: 'manifest.json',
    kind: 'json',
    data: manifest,
    filename: 'keyart-manifest.json',
    note: `${manifest.assetId} · ${formatBytes(JSON.stringify(manifest).length)}`
  });
  ctx.log('EXPORT', `导出 pv-storyboard.json · pv-storyboard.png · keyframes.png · pv-timeline.json · pv-film.html · pv-poster.png`);
  await ctx.sleep(200);
  ctx.log('EXPORT', `宣传片完成 · ${plan.duration.toFixed(1)}s · ${plan.shots.length} 镜 · 关键帧 ${frames.length} 张`);
  ctx.log('OK', `宣传片流水线结束 · 用时 ${(ctx.elapsed() / 1000).toFixed(1)}s${plan.missing.length ? ' · 有缺素材标注' : ''}`);
  await ctx.sleep(180);
}
