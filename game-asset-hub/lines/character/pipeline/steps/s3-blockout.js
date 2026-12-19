/* ------------------------------------------------------------------
   S3 白模体块 · 程序化人形 + 比例报告 + 三视图
   真实替换点：图生 3D / 参数化人体（provider.blockout）
------------------------------------------------------------------ */
import { BlockedError } from '../errors.js';
import { buildSkeleton, buildMesh, proportionsFor } from '../../render/humanoid.js';
import { renderSheet } from '../../render/soft.js';

export async function runS3(ctx) {
  const spec = ctx.spec;
  if (spec.subjectType === 'beast' && !ctx.forceHumanoid) {
    ctx.log('WARN', 'BRIEF_NON_HUMAN · 当前仅支持类人角色');
    throw new BlockedError({
      code: 'BRIEF_NON_HUMAN',
      message: '四足或飞行生物不在本轮范围。可以返回修改描述，或按通用人形继续生成。',
      stepId: 'S3',
      resumeStep: 2,
      actions: [
        { id: 'back', label: '返回修改描述' },
        { id: 'force', label: '按通用人形继续' }
      ]
    });
  }

  ctx.log('MESH', `搭建基础体块 · ${cnBody(spec.bodyType)} / ${spec.headRatio} 头身 / ${cnPose(spec.pose)}`);
  await ctx.sleep(420);

  const skeleton = buildSkeleton(spec);
  if (spec.heightCm < 120 || spec.heightCm > 210) {
    ctx.log('WARN', 'BLOCKOUT_PROPORTION_INVALID · 身高超出 120–210cm，已钳制');
  }
  if (spec.costume.complexity === 'complex' && ctx.params.G03 === 'draft') {
    ctx.log('WARN', 'BLOCKOUT_DETAIL_REDUCED · 预算不足，附加体块减少到 2 个');
  }

  const mesh = buildMesh(spec, skeleton, 'blockout');
  await ctx.sleep(380);

  const proportions = proportionsFor(skeleton, spec, 0.84 + ctx.rng.next() * 0.08);
  ctx.log('MESH', `白模完成 · ${fmt(mesh.tris)} 个三角面 · 身高 ${proportions.heightCm}cm`);
  await ctx.sleep(320);

  const views = renderSheet(mesh, { views: 3, width: 320, height: 480 });
  ctx.log('MESH', '输出三视图 · 正 / 侧 / 背 · 陶土材质');
  await ctx.sleep(220);

  ctx.skeleton = skeleton;
  ctx.blockout = { skeleton, mesh, proportions };
  ctx.ui?.setBlockout?.({ mesh, skeleton, proportions });

  ctx.addArtifact({
    id: 'blockout', step: 'S3', type: 'model', path: 'blockout/blockout.glb',
    bytes: Math.round(mesh.tris * 168 + 24000), label: '白模网格'
  });
  ctx.addArtifact({
    id: 'proportion', step: 'S3', type: 'json', path: 'blockout/proportion.json',
    data: proportions, mime: 'application/json'
  });
  ctx.addArtifact({
    id: 'blockout-views', step: 'S3', type: 'image', path: 'blockout/views.png',
    canvas: views, label: '三视图'
  });

  return { status: 'succeeded', artifacts: ctx.artifactsFor('S3') };
}

function fmt(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
function cnBody(v) { return { male: '成男', female: '成女', boy: '少年', girl: '少女', chibi: 'Q版' }[v] || v; }
function cnPose(v) { return { a: 'A-pose', t: 'T-pose', natural: '自然站姿' }[v] || v; }
