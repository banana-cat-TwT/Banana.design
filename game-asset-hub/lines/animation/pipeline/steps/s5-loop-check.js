/* ------------------------------------------------------------------
   S5 循环与节奏校验 · 接缝 / 穿模 / 滑步 / 骨骼覆盖 / 片段预算
   真实替换点：动作 QA 服务（provider.validateLoop）
------------------------------------------------------------------ */
import { measureClip } from '../../render/clips.js';
import { QA_ITEMS } from '../../data/copy.js';

const THRESHOLDS = {
  standard: { penetrationCm: 1.2, slideCm: 4 },
  strict: { penetrationCm: 0.4, slideCm: 2 }
};

export async function runS5(ctx) {
  const clips = ctx.clips || [];
  const skeleton = ctx.skeleton;
  const threshold = THRESHOLDS[ctx.clipSpec.footLock] || THRESHOLDS.standard;
  const measures = clips.map((clip) => ({ clip, m: measureClip(clip, skeleton) }));

  const checks = [];
  const push = (id, status, value, hint = '') => {
    const def = QA_ITEMS.find((q) => q.id === id);
    checks.push({
      id,
      label: def?.label || id,
      status,
      value,
      threshold: def?.threshold || '',
      hint: hint || def?.hint || ''
    });
  };

  const seam = Math.max(0, ...measures.filter((x) => x.clip.loop).map((x) => x.m.seamDeg));
  push('QA-A01', seam > 0.5 ? 'warn' : 'pass', `${seam.toFixed(2)}°`);

  const penetration = Math.max(0, ...measures.map((x) => x.m.penetrationCm));
  push('QA-A02', penetration > threshold.penetrationCm ? 'warn' : 'pass', `${penetration.toFixed(2)} cm`);

  const slide = Math.max(0, ...measures.filter((x) => x.clip.name === 'walk' || x.clip.name === 'run').map((x) => x.m.slideCm));
  push('QA-A03', slide > threshold.slideCm ? 'warn' : 'pass', `${slide.toFixed(2)} cm/s`);

  const coverage = ctx.mapping?.boneCoverage ?? 1;
  push('QA-A04', coverage >= 1 ? 'pass' : 'warn', `${Math.round(coverage * 100)}%`);

  const minDur = Math.min(...clips.map((c) => c.duration));
  const maxDur = Math.max(...clips.map((c) => c.duration));
  push('QA-A05', minDur < 0.4 || maxDur > 3 ? 'warn' : 'pass', `${minDur.toFixed(2)}–${maxDur.toFixed(2)} s`);

  const frames = Math.min(...clips.map((c) => c.frames.length));
  push('QA-A06', frames < 12 ? 'warn' : 'pass', `${frames} 帧`);

  const drift = Math.max(0, ...clips.map((c) => {
    const a = c.frames[0].root;
    const b = c.frames[c.frames.length - 1].root;
    return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[2] - b[2]));
  }));
  push('QA-A07', drift > 0.01 ? 'warn' : 'pass', `${(drift * 100).toFixed(2)} cm`);

  push('QA-A08', 'pass', 'GLB + clips.json');

  const blockers = checks.filter((c) => c.status === 'blocker').length;
  const warns = checks.filter((c) => c.status === 'warn').length;
  const status = blockers ? 'blocker' : warns ? 'warn' : 'pass';
  const qa = { status, checks, blockers, warns };

  ctx.log('QA', `${checks.length} 项检查 · ${checks.filter((c) => c.status === 'pass').length} 通过 · ${warns} 建议 · ${blockers} 阻断`);
  await ctx.sleep(240);
  ctx.log('QA', `循环接缝 ${seam.toFixed(2)}° · 脚部穿模 ${penetration.toFixed(2)} cm · 滑步 ${slide.toFixed(2)} cm/s`);
  await ctx.sleep(180);

  ctx.qa = qa;
  ctx.addArtifact({
    id: 'qa', step: 'S5', type: 'json', path: 'qa/animation-qa.json',
    data: qa, mime: 'application/json', label: '动画 QA'
  });

  return { status: status === 'pass' ? 'succeeded' : 'warn', artifacts: ctx.artifactsFor('S5') };
}
