/* ------------------------------------------------------------------
   S4 关键帧渲染 · 逐镜出帧并打包图集
   真实替换点：provider.renderFrames（真实服务可直接回传关键帧图）
------------------------------------------------------------------ */
import { captureKeyframe, frameSize } from '../../render/film.js';
import { renderKeyframeSheet } from '../../render/sheets.js';
import { fmtTime } from '../../data/plan.js';

export async function runS4(ctx) {
  const plan = ctx.plan;
  const ratio = plan.aspect.ratio;
  const width = ratio >= 1.5 ? 420 : ratio >= 0.9 ? 380 : 280;
  const height = Math.round(Math.min(460, width / ratio));
  const scene = ctx.cast;

  ctx.log('RENDER', `按 ${plan.aspect.label} 出帧 · ${width}×${height} · 每镜 ${plan.density} 帧`);
  await ctx.sleep(160);

  const frames = [];
  for (const shot of plan.shots) {
    if (ctx.cancelled) return;
    const list = shot.keyframes || [];
    for (const kf of list) {
      const canvas = captureKeyframe({
        plan,
        env: scene?.env,
        spec: scene?.spec,
        light: scene?.light,
        character: scene?.character,
        shot,
        u: kf.u,
        width,
        height
      });
      frames.push({
        shotId: shot.id,
        shotLabel: shot.label,
        t: kf.t,
        timecode: fmtTime(kf.t),
        label: shot.role === 'body' ? shot.chapter : shot.label,
        canvas,
        data: canvas.toDataURL('image/jpeg', 0.74)
      });
    }
    ctx.log('RENDER', `${shot.id} · ${list.length} 帧 · ${shot.label}`);
    await ctx.sleep(70);
  }

  ctx.frames = frames;
  ctx.log('RENDER', `关键帧完成 · ${frames.length} 帧 · 覆盖 ${plan.shots.length} 镜`);
  await ctx.sleep(120);

  const sheet = renderKeyframeSheet(plan, frames);
  ctx.addArtifact({
    id: 'keyframes',
    name: '关键帧图集',
    kind: 'canvas',
    canvas: sheet,
    filename: 'keyframes.png',
    note: `${frames.length} 帧 · ${plan.aspect.label}`
  });
  ctx.log('RENDER', '关键帧图集已生成 · 分镜表与成片回放共用同一批帧');
  await ctx.sleep(140);
}
