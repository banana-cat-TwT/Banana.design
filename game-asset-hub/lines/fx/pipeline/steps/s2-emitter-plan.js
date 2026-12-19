/* ------------------------------------------------------------------
   S2 发射与运动规划 · FxSpec → 发射器规划（曲线 / 渐变 / 粒子表）
   真实替换点：粒子系统参数化 / 蓝图模板匹配（provider.planEmitter）
------------------------------------------------------------------ */
import { buildPlan } from '../../render/atlas.js';
import { FX_META, SHAPE_LABEL, BLEND_LABEL } from '../../data/copy.js';

export async function runS2(ctx) {
  const spec = ctx.fxSpec;
  const plan = buildPlan({
    ...spec,
    count: spec.emission.count,
    lifetime: spec.emission.lifetime,
    shape: spec.emission.shape
  }, ctx.rng);
  ctx.plan = plan;

  const meta = FX_META[spec.type];
  ctx.log('EMITTER', `发射器 ${SHAPE_LABEL[plan.shape] || plan.shape} · ${plan.count} 粒子 · 生命 ${plan.lifetime.toFixed(2)}s · 扩散 ${plan.spreadDeg}°`);
  await ctx.sleep(200);
  ctx.log('EMITTER', `速度 ${plan.speed.toFixed(2)} · 重力 ${plan.gravity.toFixed(2)} · 阻尼 ${plan.drag.toFixed(2)} · 湍流 ${plan.turbulence.toFixed(2)}`);
  await ctx.sleep(170);
  const peak = Math.max(...plan.sizeCurve.map((p) => p.v));
  ctx.log('EMITTER', `尺寸曲线 ${plan.sizeCurve.length} 段 · 峰值 ${peak.toFixed(2)} → 末值 ${plan.sizeCurve[plan.sizeCurve.length - 1].v.toFixed(2)} · 混合 ${BLEND_LABEL[plan.blend]}`);
  await ctx.sleep(150);
  ctx.log('EMITTER', `颜色渐变 ${plan.colorGradient.length} 站 · ${plan.colorGradient.map((s) => s.color).join(' → ')}`);

  const artifact = {
    schema: 'gah.fx-emitter/1',
    type: plan.type,
    typeLabel: meta.label,
    shape: plan.shape,
    shapeLabel: SHAPE_LABEL[plan.shape] || plan.shape,
    count: plan.count,
    lifetime: Number(plan.lifetime.toFixed(3)),
    duration: plan.duration,
    fps: plan.fps,
    frames: plan.frames,
    loop: plan.loop,
    speed: plan.speed,
    gravity: plan.gravity,
    drag: plan.drag,
    turbulence: plan.turbulence,
    spreadDeg: plan.spreadDeg,
    sizeMax: plan.sizeMax,
    sizeCurve: plan.sizeCurve,
    alphaCurve: plan.alphaCurve,
    colorGradient: plan.colorGradient,
    blend: plan.blend,
    softness: plan.softness,
    anchor: plan.anchor,
    sizeScale: plan.sizeScale,
    birthSpread: 'uniform'
  };

  ctx.addArtifact({
    id: 'emitter-plan', step: 'S2', type: 'json', path: 'plan/emitter-plan.json',
    data: artifact, mime: 'application/json', label: '发射器规划'
  });

  return { status: 'succeeded', artifacts: ctx.artifactsFor('S2') };
}
