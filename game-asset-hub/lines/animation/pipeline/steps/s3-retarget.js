/* ------------------------------------------------------------------
   S3 重定向 · 用上游 CharacterSpec 重建同一副骨架与蒙皮，再写入动作轨道
   真实替换点：动作重定向 / 动作库采样（provider.retarget）
------------------------------------------------------------------ */
import { buildSkeleton, buildMesh } from '../../../character/render/humanoid.js';
import { computeWeights } from '../../../character/render/skinning.js';
import { buildClip } from '../../render/clips.js';

export async function runS3(ctx) {
  const spec = ctx.upstream.spec;
  const clipSpec = ctx.clipSpec;

  ctx.log('RETARGET', '读取上游角色契约 · 校验骨架命名与绑定姿态');
  await ctx.sleep(220);

  const skeleton = ctx.skeleton || buildSkeleton(spec);
  const sourceBones = ctx.upstream.rig?.bones || [];
  let coverage = 1;
  const missing = [];
  if (sourceBones.length) {
    const have = new Set(skeleton.bones.map((b) => b.name));
    sourceBones.forEach((b) => {
      if (!have.has(b.name)) missing.push(b.name);
    });
    coverage = Number(((sourceBones.length - missing.length) / sourceBones.length).toFixed(3));
    if (missing.length) {
      ctx.log('WARN', `RIG_CONTRACT_MISMATCH · 上游骨架有 ${missing.length} 根骨未匹配：${missing.slice(0, 4).join(' / ')}`);
    } else {
      ctx.log('RETARGET', `骨架契约一致 · ${sourceBones.length}/${sourceBones.length} 根标准骨`);
    }
  } else {
    ctx.log('WARN', 'RIG_CONTRACT_MISSING · 上游未提供 rig.json，按 CharacterSpec 重建骨架');
  }
  await ctx.sleep(180);

  const mesh = ctx.mesh || buildMesh(spec, skeleton, 'game');
  const weights = ctx.weights || computeWeights(mesh, skeleton);
  ctx.log('RETARGET', `重建角色代理 · ${fmt(mesh.tris)} tris · 每顶点最多 ${weights.maxInfluences} 个影响`);
  await ctx.sleep(260);

  const clips = clipSpec.clips.map((name) => buildClip(name, skeleton, {
    fps: clipSpec.fps,
    speedScale: clipSpec.speedScale,
    attackType: clipSpec.attackType,
    upperBody: clipSpec.upperBody,
    seed: ctx.seed
  })).filter(Boolean);

  clips.forEach((clip) => {
    ctx.log('RETARGET', `${clip.label} ${clip.name}.glb · ${clip.duration}s / ${clip.fps}fps / ${clip.frames.length} 帧${clip.loop ? ' / 循环' : ''}`);
  });
  await ctx.sleep(200);

  const mapping = {
    schema: 'gah.retarget/1',
    rigStandard: clipSpec.rigStandard,
    sourceAssetId: clipSpec.sourceAssetId,
    bones: skeleton.bones.map((b) => b.name),
    boneCoverage: coverage,
    missingBones: missing,
    weights: { maxInfluences: weights.maxInfluences, unweighted: weights.unweighted },
    clips: clips.map((c) => ({
      name: c.name,
      label: c.label,
      duration: c.duration,
      fps: c.fps,
      frames: c.frames.length,
      loop: c.loop,
      bones: c.bones.length,
      strideCm: c.meta?.stride ? Math.round(c.meta.stride * 100) : null
    }))
  };

  ctx.skeleton = skeleton;
  ctx.mesh = mesh;
  ctx.weights = weights;
  ctx.clips = clips;
  ctx.mapping = mapping;

  ctx.ui?.setRig?.({ skeleton, mesh, weights, source: ctx.upstream });
  ctx.ui?.setClips?.(clips);

  ctx.addArtifact({
    id: 'retarget', step: 'S3', type: 'json', path: 'retarget/retarget.json',
    data: mapping, mime: 'application/json', label: '重定向报告'
  });
  ctx.addArtifact({
    id: 'clip-tracks', step: 'S3', type: 'model', path: 'clips/tracks.glb',
    bytes: Math.round(clips.reduce((sum, c) => sum + c.frames.length * c.bones.length * 12, 0) + 18000),
    label: '动作轨道'
  });

  return { status: coverage < 1 ? 'warn' : 'succeeded', artifacts: ctx.artifactsFor('S3') };
}

function fmt(n) {
  return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
