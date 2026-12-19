/* ------------------------------------------------------------------
   S3 角色体型适配 · 按体型档案收放装备，输出适配报告
   真实替换点：参数化体型适配 / 布料与硬表面碰撞求解（provider.fitGear）
------------------------------------------------------------------ */
import { describeSockets, bindClearance } from '../../render/gear.js';
import { STRATEGY_LABEL } from '../../data/copy.js';

export async function runS3(ctx) {
  const skeleton = ctx.skeleton;
  const gear = ctx.gear;
  const spec = ctx.equipSpec;
  if (!gear) {
    ctx.log('ERR', 'GEAR_MISSING · 缺少白模产物');
    throw new Error('缺少白模产物');
  }
  const char = spec.upstream.character;
  ctx.log('FIT', `上游体型 ${char.bodyType || '—'} · ${char.heightCm || '—'} cm · 头身比 ${char.headRatio || '—'}`);
  await ctx.sleep(200);

  const sockets = describeSockets(skeleton, gear, spec.socketStrategy);
  const clearance = bindClearance(skeleton, gear);
  const maxOffset = sockets.reduce((m, s) => Math.max(m, s.offsetCm), 0);
  const rows = sockets.map((s) => {
    const c = clearance.find((it) => it.partId === s.partId);
    return {
      id: s.partId,
      socket: s.socket,
      scale: [gear.fit, gear.fit, gear.fit],
      offsetCm: s.offsetCm,
      clearanceCm: c?.clearanceCm ?? null,
      status: (c?.clearanceCm ?? 0) > 0 ? 'pass' : 'warn'
    };
  });

  const report = {
    schema: 'gah.equip-fit/1',
    bodyType: char.bodyType || '',
    heightCm: char.heightCm || 0,
    fit: gear.fit,
    strategy: spec.socketStrategy,
    parts: rows,
    maxOffsetCm: Number(maxOffset.toFixed(2)),
    note: spec.socketStrategy === 'fit'
      ? '按体型自适应：对肩宽与髋宽做了额外收放，挂点仍落在同一骨骼上。'
      : '骨架挂点：严格按 C-08 命名绑定，仅按松紧倍率收放内衬。'
  };

  const clearanceValues = rows.map((r) => r.clearanceCm).filter((v) => Number.isFinite(v));
  const minClearance = clearanceValues.length ? Math.min(...clearanceValues) : 0;
  ctx.log('FIT', `适配完成 · 最大挂点偏移 ${report.maxOffsetCm} cm · 绑定间隙 ${minClearance.toFixed(2)} cm`);
  await ctx.sleep(220);

  ctx.fit = report;
  ctx.addArtifact({
    id: 'fit-report', step: 'S3', type: 'json', path: 'fit/fit-report.json',
    data: report, mime: 'application/json', label: '体型适配报告', downloadable: true
  });
  ctx.ui?.setFit?.(report);
  ctx.log('FIT', `${STRATEGY_LABEL[spec.socketStrategy]} · ${rows.length} 个部件已按体型收放`);
  return { status: 'succeeded', artifacts: ctx.artifactsFor('S3') };
}
