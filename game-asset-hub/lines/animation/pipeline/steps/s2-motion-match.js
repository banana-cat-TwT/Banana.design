/* ------------------------------------------------------------------
   S2 参考匹配 · 步态、节奏与攻击分段参数
   真实替换点：动作库检索 / 动捕参考匹配（provider.matchMotion）
------------------------------------------------------------------ */
import { clipDuration } from '../../render/clips.js';

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

export async function runS2(ctx) {
  const spec = ctx.clipSpec;
  const H = clamp(Number(ctx.upstream?.spec?.heightCm) / 100 || 1.68, 1.2, 2.1);
  const speed = spec.speedScale;
  const walkDur = clipDuration('walk', speed);
  const runDur = clipDuration('run', speed);
  const attackDur = clipDuration('attack', speed);

  const plan = {
    schema: 'gah.motion-plan/1',
    walk: {
      strideCm: Math.round(H * 0.82 * 100),
      stanceRatio: 0.62,
      liftCm: Number((H * 0.040 * 100).toFixed(1)),
      bobCm: Number((H * 0.010 * 100).toFixed(1)),
      impliedSpeedMps: Number(((H * 0.82) / walkDur).toFixed(2))
    },
    run: {
      strideCm: Math.round(H * 1.52 * 100),
      stanceRatio: 0.40,
      liftCm: Number((H * 0.092 * 100).toFixed(1)),
      bobCm: Number((H * 0.032 * 100).toFixed(1)),
      impliedSpeedMps: Number(((H * 1.52) / runDur).toFixed(2))
    },
    attack: {
      type: spec.attackType,
      duration: attackDur,
      windup: Number((attackDur * 0.3).toFixed(3)),
      strike: Number((attackDur * 0.2).toFixed(3)),
      recover: Number((attackDur * 0.5).toFixed(3))
    },
    clips: spec.clips.map((name) => {
      const duration = clipDuration(name, speed);
      return {
        name,
        duration,
        fps: spec.fps,
        frames: Math.max(12, Math.round(duration * spec.fps)),
        loop: name !== 'attack'
      };
    })
  };

  ctx.log('MATCH', `参考曲线：行走 ${Math.round(plan.walk.stanceRatio * 100)}% 支撑 · 奔跑 ${Math.round(plan.run.stanceRatio * 100)}% 支撑`);
  await ctx.sleep(280);
  ctx.log('MATCH', `步幅 ${plan.walk.strideCm} / ${plan.run.strideCm} cm · 隐含速度 ${plan.walk.impliedSpeedMps} / ${plan.run.impliedSpeedMps} m/s`);
  await ctx.sleep(240);
  ctx.log('MATCH', `攻击「${spec.attackType}」${plan.attack.duration}s · 蓄力 ${plan.attack.windup}s / 命中 ${plan.attack.strike}s / 收势 ${plan.attack.recover}s`);
  await ctx.sleep(180);

  ctx.motionPlan = plan;
  ctx.addArtifact({
    id: 'motion-plan', step: 'S2', type: 'json', path: 'motion/motion-plan.json',
    data: plan, mime: 'application/json', label: '动作参考计划'
  });

  return { status: 'succeeded', artifacts: ctx.artifactsFor('S2') };
}
