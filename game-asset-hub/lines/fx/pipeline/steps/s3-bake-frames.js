/* ------------------------------------------------------------------
   S3 序列帧合成 · 确定性粒子模拟逐帧烘焙（预览分辨率）
   真实替换点：离屏粒子渲染 / 序列帧服务（provider.bakeFrames）
------------------------------------------------------------------ */
import { drawFrame, makeCanvas, renderStrip, frameStats } from '../../render/atlas.js';

const PREVIEW_CELL = 176;

export async function runS3(ctx) {
  const plan = ctx.plan;
  const frames = [];
  const stats = [];

  ctx.log('BAKE', `开始合成 ${plan.frames} 帧 · 预览 ${PREVIEW_CELL}px · ${plan.fps} fps`);
  await ctx.sleep(140);

  for (let i = 0; i < plan.frames; i++) {
    const t = i / plan.fps;
    const canvas = makeCanvas(PREVIEW_CELL, PREVIEW_CELL);
    drawFrame(canvas, plan, t, { bg: null });
    frames.push(canvas);
    const s = frameStats(plan, t);
    stats.push({
      index: i,
      time: Number(t.toFixed(3)),
      particles: s.count,
      coverage: Number(s.coverage.toFixed(4))
    });
    if (i % 4 === 3) {
      ctx.log('BAKE', `已合成 ${i + 1} / ${plan.frames} 帧 · 当前存活 ${s.count} 粒子`);
      await ctx.sleep(70);
    }
  }

  const sequence = {
    schema: 'gah.fx-sequence/1',
    cell: PREVIEW_CELL,
    frames: stats,
    fps: plan.fps,
    duration: plan.duration,
    loop: plan.loop,
    peakParticles: stats.reduce((m, s) => Math.max(m, s.particles), 0)
  };
  ctx.frames = frames;
  ctx.sequence = sequence;
  ctx.ui?.setFrames?.(frames, plan);

  const strip = renderStrip(plan, frames, { bg: 'dark' });
  ctx.addArtifact({
    id: 'sequence-preview', step: 'S3', type: 'image', path: 'frames/sequence-preview.png',
    canvas: strip, label: '序列帧预览', downloadable: true
  });
  ctx.addArtifact({
    id: 'sequence', step: 'S3', type: 'json', path: 'frames/sequence.json',
    data: sequence, mime: 'application/json', label: '帧时间表'
  });

  ctx.log('BAKE', `合成完成 · 峰值 ${sequence.peakParticles} 粒子 · 共 ${frames.length} 帧`);
  await ctx.sleep(120);

  return { status: 'succeeded', artifacts: ctx.artifactsFor('S3') };
}
