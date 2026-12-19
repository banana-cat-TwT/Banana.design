/* ------------------------------------------------------------------
   S4 图集与帧数据 · 按目标规格重渲染并排布成图集，输出切图数据
   真实替换点：图集打包 / 纹理压缩（provider.packAtlas）
------------------------------------------------------------------ */
import { drawFrame, makeCanvas, packAtlas } from '../../render/atlas.js';

export async function runS4(ctx) {
  const spec = ctx.fxSpec;
  const plan = ctx.plan;
  const { cell, cols, rows, frames: frameCount, atlasSize } = spec.budget;

  ctx.log('ATLAS', `按 ${atlasSize} 规格重渲染 · ${cols}×${rows} 网格 · 单格 ${cell}px`);
  await ctx.sleep(150);

  const frames = [];
  for (let i = 0; i < frameCount; i++) {
    const canvas = makeCanvas(cell, cell);
    drawFrame(canvas, plan, i / plan.fps, { bg: null });
    frames.push(canvas);
    if (i % 4 === 3) await ctx.sleep(70);
  }

  const atlas = packAtlas(frames, cols, cell);
  const frameData = {
    schema: 'gah.fx-atlas/1',
    image: { width: atlas.width, height: atlas.height, cell, cols, rows },
    frames: frames.map((_, i) => ({
      index: i,
      time: Number((i / plan.fps).toFixed(3)),
      x: (i % cols) * cell,
      y: Math.floor(i / cols) * cell,
      w: cell,
      h: cell,
      pivot: { x: 0.5, y: 0.5 },
      durationMs: Math.round(1000 / plan.fps)
    })),
    fps: plan.fps,
    loop: plan.loop,
    transparent: true
  };

  ctx.atlas = atlas;
  ctx.atlasFrames = frames;
  ctx.frameData = frameData;
  ctx.ui?.setAtlas?.(atlas, frameData);

  ctx.addArtifact({
    id: 'atlas', step: 'S4', type: 'image', path: 'atlas/fx-atlas.png',
    canvas: atlas, label: '序列帧图集', downloadable: true
  });
  ctx.addArtifact({
    id: 'frames', step: 'S4', type: 'json', path: 'atlas/frames.json',
    data: frameData, mime: 'application/json', label: '帧数据', downloadable: true
  });

  ctx.log('ATLAS', `图集 ${atlas.width}×${atlas.height} · 透明背景 · ${frameData.frames.length} 帧切图数据`);
  await ctx.sleep(120);

  return { status: 'succeeded', artifacts: ctx.artifactsFor('S4') };
}
