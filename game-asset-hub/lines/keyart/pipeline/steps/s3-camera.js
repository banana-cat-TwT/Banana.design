/* ------------------------------------------------------------------
   S3 镜头与运镜 · 主体入画校验
   有角色的镜头会检查头脚是否都在安全区，必要时拉远机位。
   真实替换点：provider.blockCamera
------------------------------------------------------------------ */
import { cameraAt, frameSize, subjectHeightFor } from '../../render/film.js';
import { cameraCoverage } from '../../../scene/render/stage.js';

export async function runS3(ctx) {
  const plan = ctx.plan;
  const spec = ctx.cast?.spec || {};
  const size = frameSize(plan.aspect.id);
  const heightM = (Number(ctx.upstream?.character?.spec?.heightCm) || 168) / 100;
  const hasCharacter = !!ctx.cast?.character;

  let checked = 0;
  let passed = 0;
  for (const shot of plan.shots) {
    shot.coverage = null;
    if (shot.role !== 'body' || !hasCharacter || !shot.sources.includes('character')) continue;
    checked += 1;
    // 特写机位只看上半身，其余镜头要求头脚都在画内
    const frame = shot.from === 'close' && shot.to === 'close' ? 'upper' : 'full';
    let tries = 0;
    for (;;) {
      const camera = cameraAt(shot, 0.5, spec, { subjectHeight: subjectHeightFor(plan, shot) });
      const cov = cameraCoverage(camera, heightM, { width: size.w, height: size.h, frame });
      shot.coverage = cov;
      if (cov.inFrame || tries >= 4) break;
      shot.distMul = Number((Number(shot.distMul || 1) * 1.12).toFixed(3));
      tries += 1;
    }
    if (shot.coverage?.inFrame) passed += 1;
    ctx.log('CAMERA', `${shot.id} · ${shot.from} → ${shot.to} · 视场 ${cameraAt(shot, 0.5, spec, { subjectHeight: subjectHeightFor(plan, shot) }).fov.toFixed(0)}° · ${shot.coverage?.inFrame ? '主体入画' : '主体出画'}`);
    await ctx.sleep(90);
  }
  await ctx.sleep(120);
  ctx.log('CAMERA', checked
    ? `入画校验 ${passed}/${checked} · 机位距离按角色 ${heightM.toFixed(2)} m 折算`
    : '本次没有角色镜头 · 只校验环境机位');
  ctx.log('CAMERA', `运镜曲线 缓入缓出 · 漂移 ${plan.pacing.drift.toFixed(2)} · 画幅 ${plan.aspect.label}`);
  ctx.cameraStats = { checked, passed };
  await ctx.sleep(160);
}
