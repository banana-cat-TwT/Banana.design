/* ------------------------------------------------------------------
   S5 骨骼绑定 · Humanoid-24/32、距离权重、测试姿态、表情基础
   真实替换点：自动绑定 / 表情生成（provider.rig）
------------------------------------------------------------------ */
import { computeWeights } from '../../render/skinning.js';
import { testPose } from '../../render/animation.js';
import { makeCanvas, renderStill } from '../../render/soft.js';

const BASIC12 = [
  'brow_down_L', 'brow_down_R', 'brow_up', 'eye_blink_L', 'eye_blink_R', 'eye_wide',
  'jaw_open', 'mouth_smile', 'mouth_frown', 'cheek_puff', 'nose_sneer', 'mouth_press'
];

export async function runS5(ctx) {
  const mesh = ctx.gameMesh;
  const skeleton = ctx.skeleton;
  const spec = ctx.spec;
  const standardCount = spec.rigStandard === 'humanoid32' ? 32 : 24;

  ctx.log('RIG', `生成 ${spec.rigStandard === 'humanoid32' ? 'Humanoid-32' : 'Humanoid-24'} 骨架 · ${standardCount} 根标准骨`);
  await ctx.sleep(380);

  const { maxInfluences } = computeWeights(mesh, skeleton);
  let unweighted = 0;
  if (ctx.takeFault('rig:unweighted')) {
    unweighted = Math.max(1, Math.round(mesh.vertexCount * 0.001));
    ctx.log('WARN', `RIG_UNWEIGHTED_VERTS · 未加权顶点 ${(unweighted / mesh.vertexCount * 100).toFixed(2)}%，自动修复一次后仍剩 ${unweighted} 个`);
  }
  ctx.log('RIG', `蒙皮完成 · 每顶点最多 ${maxInfluences} 个影响 · 未加权顶点 ${unweighted}`);
  await ctx.sleep(300);

  const facial = spec.facial === 'none' ? { standard: 'none', shapes: [] } : {
    standard: spec.facial === 'basic12' ? 'basic12' : 'none',
    shapes: BASIC12.slice()
  };
  ctx.log('RIG', spec.facial === 'none'
    ? '表情：已关闭 · 仅保留骨骼驱动'
    : `表情：${BASIC12.length} 个基础 blendshape · 测试姿态通过`);
  await ctx.sleep(300);

  const pose = testPose('raise', skeleton);
  const testCanvas = makeCanvas(560, 720);
  renderStill(testCanvas, mesh, { yaw: 0.55, pitch: 0.08, pose, skeleton, zoom: 1.04 });

  if (spec.hair.style === 'long' || spec.hair.style === 'tied') {
    ctx.log('RIG', '长发附加 2 根发束骨 · 标记为附加骨');
  }
  await ctx.sleep(240);

  const rig = {
    standard: skeleton.standard,
    bones: skeleton.bones.map((b) => ({
      name: b.name, parent: b.parent >= 0 ? skeleton.bones[b.parent].name : null,
      length: Number(b.length.toFixed(3)), standard: b.standard
    })),
    bindPose: spec.pose,
    maxInfluences,
    unweightedVerts: unweighted,
    additionalBones: skeleton.additional,
    facialStandard: facial.standard,
    facialShapes: facial.shapes.length
  };

  ctx.rig = { skeleton, rig, unweighted, maxInfluences, facial, pose };
  ctx.ui?.setRig?.({ skeleton, rig, mesh, testCanvas });

  ctx.addArtifact({
    id: 'rigged', step: 'S5', type: 'model', path: 'rig/rigged.glb',
    bytes: Math.round(mesh.tris * 186 + 42000), label: '绑定角色'
  });
  ctx.addArtifact({
    id: 'rig', step: 'S5', type: 'json', path: 'rig/rig.json',
    data: rig, mime: 'application/json'
  });
  ctx.addArtifact({
    id: 'rig-test', step: 'S5', type: 'image', path: 'rig/rig-test.png',
    canvas: testCanvas, label: '测试姿态'
  });
  ctx.addArtifact({
    id: 'facial', step: 'S5', type: 'json', path: 'rig/facial.json',
    data: facial, mime: 'application/json'
  });

  return { status: unweighted > 0 ? 'warn' : 'succeeded', artifacts: ctx.artifactsFor('S5') };
}
