/* ------------------------------------------------------------------
   S6 烘焙与导出 · QA 校验 + 布局平面图 + GLB 逻辑包 + manifest
   真实替换点：光照烘焙 / GLB 打包 / 资产存储（provider.bakeScene）
------------------------------------------------------------------ */
import { hashObject, sha256Hex, formatBytes } from '../../../../shared/mock/deterministic.js';
import { cameraCoverage, shotCamera } from '../../render/stage.js';
import { renderPlan } from '../../render/shots.js';
import {
  QA_ITEMS, TYPE_LABEL, DENSITY_LABEL, LIGHT_LABEL, SHOT_LABEL, OUTPUT_LABEL, ANCHOR_LABEL
} from '../../data/copy.js';

function qaRow(id, status, value) {
  const meta = QA_ITEMS.find((q) => q.id === id) || { label: id, threshold: '' };
  return { id, label: meta.label, status, value, threshold: meta.threshold, hint: meta.hint };
}

export async function runS6(ctx) {
  const spec = ctx.sceneSpec;
  const env = ctx.env;
  const rig = ctx.rig;
  const character = ctx.character;
  const outfit = ctx.outfit || null;
  const heightM = (Number(spec.upstream?.character?.heightCm) || 168) / 100;

  if (!env) {
    ctx.log('ERR', 'LAYOUT_MISSING · 缺少布局产物');
    throw new Error('缺少布局产物，无法烘焙');
  }

  const shots = ['eye', 'high', 'close'];
  const coverage = shots.map((shot) => {
    const camera = shotCamera(spec, shot, { aspect: 640 / 420 });
    const frame = shot === 'close' ? 'upper' : 'full';
    const res = character?.mesh
      ? cameraCoverage(camera, heightM, { width: 640, height: 420, frame })
      : { inFrame: false, fillRatio: 0 };
    return { shot, label: SHOT_LABEL[shot], frame, ...res };
  });
  const covered = coverage.filter((c) => c.inFrame).length;

  ctx.log('BAKE', `镜头覆盖 ${covered}/${shots.length} · ${coverage.map((c) => `${c.label}${c.inFrame ? '✓' : '×'}`).join(' ')}`);
  await ctx.sleep(180);

  const clearance = env.metrics.minClearanceCm;
  const fog = rig.fogAmount;
  const modules = env.metrics.moduleCount;
  const hasCharacter = !!character?.mesh;

  const occFloor = spec.scaleM >= 24 ? 4 : spec.type === 'indoor' ? 5 : 8;
  const checks = [
    qaRow('QA-S01', hasCharacter ? 'pass' : 'warn', hasCharacter ? `${Number(spec.upstream?.character?.heightCm) || 168} cm` : '仅环境 · 无角色'),
    qaRow('QA-S02', env.metrics.occupancy >= occFloor && env.metrics.occupancy <= 30 ? 'pass' : 'warn', `${env.metrics.occupancy}%（下限 ${occFloor}%）`),
    qaRow('QA-S03',
      clearance == null ? 'warn' : clearance >= 120 ? 'pass' : clearance >= 60 ? 'warn' : 'blocker',
      clearance == null ? '无可避让道具' : `${clearance} cm`),
    qaRow('QA-S04', modules >= 3 ? 'pass' : 'warn', `${modules} 类 / ${env.metrics.instanceCount} 次`),
    qaRow('QA-S05',
      spec.kelvin >= 2600 && spec.kelvin <= 7200 ? 'pass' : 'warn',
      `${LIGHT_LABEL[spec.light]} · ${spec.kelvin} K`),
    qaRow('QA-S06', fog <= 0.55 ? 'pass' : fog <= 0.75 ? 'warn' : 'blocker', `${(fog * 100).toFixed(0)}% · 灯位 ${(env.lamps || []).length}`),
    qaRow('QA-S07', hasCharacter ? (covered === shots.length ? 'pass' : 'warn') : 'warn',
      hasCharacter ? `${covered}/${shots.length} 镜头` : '无角色可校验'),
    qaRow('QA-S08', 'pass', 'scene.glb · manifest · plan.png')
  ];
  const status = checks.some((c) => c.status === 'blocker') ? 'blocker'
    : checks.some((c) => c.status === 'warn') ? 'warn' : 'pass';
  const qa = {
    status,
    blockers: checks.filter((c) => c.status === 'blocker').length,
    warns: checks.filter((c) => c.status === 'warn').length,
    checks
  };
  const exportEnabled = status !== 'blocker';
  ctx.qa = qa;

  const check = {
    schema: 'gah.scene-check/1',
    environmentOnly: spec.environmentOnly,
    coverage,
    metrics: env.metrics,
    anchors: env.anchors,
    fog: Number(fog.toFixed(3)),
    lamps: (env.lamps || []).length,
    character: hasCharacter ? {
      assetId: spec.upstream?.character?.assetId || '',
      heightCm: Number(spec.upstream?.character?.heightCm) || 168,
      equipment: !!spec.upstream?.equipment,
      outfit,
      clips: (character.clips || []).map((c) => c.name)
    } : null
  };
  ctx.check = check;
  ctx.addArtifact({
    id: 'check-report', step: 'S6', type: 'json', path: 'check/scene-check.json',
    data: check, mime: 'application/json', label: '场景校验报告', downloadable: true
  });
  ctx.log('BAKE', `QA ${status.toUpperCase()} · ${checks.filter((c) => c.status === 'pass').length}/${checks.length} 通过${exportEnabled ? '' : ' · 导出已停用'}`);
  await ctx.sleep(200);

  // ------------------------------ 布局平面图 ------------------------------
  const plan = renderPlan(env, spec);
  ctx.addArtifact({
    id: 'layout-plan', step: 'S6', type: 'image', path: 'export/layout-plan.png',
    canvas: plan, label: '布局平面图', downloadable: true
  });

  // ------------------------------ 导出 ------------------------------
  const createdAt = new Date().toISOString();
  const runShort = String(ctx.seed).padStart(10, '0').slice(-4);
  const charTris = character?.mesh?.tris || 0;
  const glbBytes = Math.round((env.mesh.tris + charTris) * 46 + env.props.length * 384 + (env.lamps || []).length * 96 + 26000);

  const sceneName = `${TYPE_LABEL[spec.type]} · ${spec.scaleM} m · ${DENSITY_LABEL[spec.density]}`;
  const summary = {
    name: sceneName,
    type: spec.type,
    scaleM: spec.scaleM,
    heightM: spec.heightM,
    density: spec.density,
    props: env.metrics.propCount,
    modules: env.metrics.moduleCount,
    instances: env.metrics.instanceCount,
    tris: env.mesh.tris + charTris,
    areaM2: env.metrics.areaM2,
    occupancy: env.metrics.occupancy,
    clearanceCm: env.metrics.minClearanceCm,
    environmentOnly: spec.environmentOnly,
    character: hasCharacter ? {
      name: spec.upstream?.character?.name || '',
      heightCm: Number(spec.upstream?.character?.heightCm) || 168,
      equipment: !!spec.upstream?.equipment,
      outfit
    } : null,
    light: LIGHT_LABEL[spec.light],
    kelvin: spec.kelvin,
    fogPct: Math.round(fog * 100),
    shot: SHOT_LABEL[spec.shot],
    output: OUTPUT_LABEL[spec.output],
    qaPass: checks.filter((c) => c.status === 'pass').length,
    qaTotal: checks.length,
    exportEnabled,
    seed: ctx.seed,
    createdAt
  };

  ctx.addArtifact({
    id: 'scene-glb', step: 'S6', type: 'model', path: 'export/scene.glb',
    bytes: glbBytes, label: '场景 GLB（逻辑包）'
  });
  ctx.addArtifact({
    id: 'light-rig-copy', step: 'S6', type: 'json', path: 'export/light-rig.json',
    data: ctx.lightRigDoc, mime: 'application/json', label: '布光表（随包）'
  });

  const manifestBody = {
    schema: 'gah.asset/1',
    assetId: `scene_${runShort}`,
    line: 'scene',
    runId: ctx.runId,
    createdAt,
    seed: ctx.seed,
    paramsHash: hashObject(ctx.params),
    spec: {
      schema: 'gah.scene-spec/1',
      type: spec.type,
      space: spec.space,
      scaleM: spec.scaleM,
      heightM: spec.heightM,
      density: spec.density,
      light: spec.light,
      kelvin: spec.kelvin,
      fog: spec.fog,
      shot: spec.shot,
      output: spec.output,
      environmentOnly: spec.environmentOnly,
      outfit,
      anchors: env.anchors,
      upstream: spec.upstream
    },
    layout: {
      footprintM: env.metrics.footprintM,
      areaM2: env.metrics.areaM2,
      occupancy: env.metrics.occupancy,
      props: env.metrics.propCount,
      modules: env.modules,
      minClearanceCm: env.metrics.minClearanceCm
    },
    light: {
      preset: spec.light,
      kelvin: spec.kelvin,
      fog: Number(fog.toFixed(3)),
      lamps: (env.lamps || []).length
    },
    camera: ctx.lightRigDoc?.camera || null,
    artifacts: ctx.artifacts.map((a) => ({
      id: a.id, step: a.step, type: a.type, path: a.path,
      bytes: a.bytes, hash: a.hash, downloadable: !!a.downloadable
    })),
    qa: {
      status: qa.status,
      checks: checks.map((c) => ({ id: c.id, status: c.status, value: c.value, threshold: c.threshold }))
    },
    provider: { mode: 'mock', id: 'local-procedural-scene', version: '0.1.0' },
    license: 'demo-only'
  };
  const manifestStr = JSON.stringify(manifestBody, null, 2);
  const manifestHash = 'sha256:' + sha256Hex(manifestStr);
  const manifestBytes = new TextEncoder().encode(manifestStr).length;
  manifestBody.artifacts.push({
    id: 'manifest', step: 'S6', type: 'json', path: 'export/manifest.json',
    bytes: manifestBytes, hash: manifestHash, downloadable: true
  });

  ctx.addArtifact({
    id: 'manifest', step: 'S6', type: 'json', path: 'export/manifest.json',
    data: manifestBody, mime: 'application/json', downloadable: true,
    hashOverride: manifestHash, bytesOverride: manifestBytes
  });
  ctx.manifest = manifestBody;
  ctx.summary = { ...summary, qa: qa.status };

  ctx.ui?.setResult?.({ summary: ctx.summary, qa, check, manifest: manifestBody });

  ctx.log('EXPORT', `导出 scene.glb · ${formatBytes(glbBytes)} · layout-plan.png · light-rig.json · manifest`);
  await ctx.sleep(160);
  ctx.log('OK', `场景流水线结束 · 用时 ${(ctx.elapsed() / 1000).toFixed(1)}s · ${ANCHOR_LABEL.character}${hasCharacter ? '已摆入' : '未接入'}`);

  return { status: status === 'blocker' ? 'warn' : 'succeeded', artifacts: ctx.artifactsFor('S6') };
}
