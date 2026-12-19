/* ------------------------------------------------------------------
   S4 脚部锁定与穿模修正 · 逐帧抬升 + 滑步 / 穿模检测
   真实替换点：IK 足部锁定 / 碰撞修正（provider.footLock）
------------------------------------------------------------------ */
import { measureClip, correctFootPenetration } from '../../render/clips.js';

const THRESHOLDS = {
  standard: { penetrationCm: 1.2, slideCm: 4 },
  strict: { penetrationCm: 0.4, slideCm: 2 }
};

export async function runS4(ctx) {
  const mode = ctx.clipSpec.footLock;
  const threshold = THRESHOLDS[mode] || THRESHOLDS.standard;
  const clips = ctx.clips || [];
  if (!clips.length) throw new Error('缺少动作轨道，无法执行脚部锁定');
  const skeleton = ctx.skeleton;

  const reports = [];
  for (const clip of clips) {
    const before = measureClip(clip, skeleton);
    const fix = correctFootPenetration(clip, skeleton);
    const after = measureClip(clip, skeleton);
    reports.push({
      name: clip.name,
      penetrationBeforeCm: before.penetrationCm,
      penetrationAfterCm: after.penetrationCm,
      slideBeforeCm: before.slideCm,
      slideAfterCm: after.slideCm,
      liftedRootCm: fix.liftCm
    });
    ctx.log('FOOTLOCK', `${clip.label} · 穿模 ${before.penetrationCm} → ${after.penetrationCm} cm · 滑步 ${after.slideCm} cm/s · 抬升 ${fix.liftCm} cm`);
    await ctx.sleep(150);
  }

  const warn = reports.some((r) =>
    r.penetrationAfterCm > threshold.penetrationCm || r.slideAfterCm > threshold.slideCm);
  if (warn) {
    ctx.log('WARN', `FOOT_LOCK_LIMIT · ${mode === 'strict' ? '严格' : '标准'}阈值 穿模 ${threshold.penetrationCm}cm / 滑步 ${threshold.slideCm}cm·s⁻¹`);
  } else {
    ctx.log('FOOTLOCK', `全部片段通过${mode === 'strict' ? '严格' : '标准'}阈值 · 锚点无漂移`);
  }
  await ctx.sleep(180);

  const report = { schema: 'gah.foot-lock/1', mode, threshold, clips: reports };
  ctx.footLock = report;
  // 修正后的轨道立即回填预览，避免用户看到修正前的结果
  ctx.ui?.setClips?.(clips);

  ctx.addArtifact({
    id: 'foot-lock', step: 'S4', type: 'json', path: 'retarget/foot-lock.json',
    data: report, mime: 'application/json', label: '脚部锁定报告'
  });

  return { status: warn ? 'warn' : 'succeeded', artifacts: ctx.artifactsFor('S4') };
}
