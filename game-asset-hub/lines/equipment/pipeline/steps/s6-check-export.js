/* ------------------------------------------------------------------
   S6 穿模校验与导出 · 逐帧叠加动作校验 + 装备包 / 挂点契约 / manifest
   真实替换点：碰撞检测 / GLB 打包 / 资产存储（provider.checkGear）
------------------------------------------------------------------ */
import { checkClips } from '../../render/gear.js';
import { hashObject, sha256Hex, formatBytes } from '../../../../shared/mock/deterministic.js';
import {
  QA_ITEMS, STYLE_LABEL, MATERIAL_LABEL, WEAPON_LABEL, SLOT_LABEL, CLIP_LABEL, STRATEGY_LABEL
} from '../../data/copy.js';

function qaRow(id, status, value) {
  const meta = QA_ITEMS.find((q) => q.id === id) || { label: id, threshold: '' };
  return { id, label: meta.label, status, value, threshold: meta.threshold, hint: meta.hint };
}

export async function runS6(ctx) {
  const skeleton = ctx.skeleton;
  const gear = ctx.gear;
  const spec = ctx.equipSpec;
  const allClips = ctx.clips || [];
  // E07 叠加动作决定参与穿模校验的片段；auto 时用上游全部片段
  const wanted = Array.isArray(spec.clips) && spec.clips.length ? spec.clips : allClips.map((c) => c.name);
  const clips = allClips.filter((c) => wanted.includes(c.name));
  const usedClips = clips.length ? clips : allClips.slice(0, 1);
  const sockets = ctx.sockets;
  const fit = ctx.fit;
  const threshold = Number(spec.clearanceCm) || 1.2;

  ctx.log('CHECK', `叠加 ${usedClips.length} 个片段（${usedClips.map((c) => CLIP_LABEL[c.name] || c.name).join(' / ')}）· 阈值 ${threshold.toFixed(1)} cm · ${STRATEGY_LABEL[spec.socketStrategy]}`);
  await ctx.sleep(200);

  const check = checkClips({ skeleton, gear, clips: usedClips, thresholdCm: threshold });
  if (check.worst) {
    ctx.log('CHECK', `最小间隙 ${check.worst.clearanceCm} cm · ${check.worst.partId} @ ${CLIP_LABEL[check.worst.clip] || check.worst.clip} ${check.worst.time}s → ${check.worst.bone}`);
  }
  ctx.log('CHECK', `逐帧 ${check.frames} 帧 · 部件采样 ${check.samples} 组 · 穿透 ${check.penetrationCm} cm`);
  ctx.log('CHECK', `武器随手骨位移 ${check.weaponTravelCm} cm（静态摆放会接近 0）`);
  ctx.log('CHECK', '头盔 / 胸甲 / 腰带刚性绑定，间隙不随动作变化；武器随手臂扫过身体，是主要校验对象');
  ctx.log('CHECK', '肩甲随锁骨运动，不参与胶囊碰撞；由挂点覆盖项校验');
  await ctx.sleep(220);

  const bound = gear.parts.filter((p) => skeleton.byName[p.bone]).length;
  const clearanceList = (fit?.parts || []).map((p) => p.clearanceCm).filter((v) => Number.isFinite(v));
  const bindMin = clearanceList.length ? Math.min(...clearanceList) : 0;
  const clipTight = check.perPart.filter((p) => p.status !== 'pass');
  const clipStatus = check.perPart.some((p) => p.status === 'blocker')
    ? 'blocker'
    : clipTight.length ? 'warn' : 'pass';

  const checks = [
    qaRow('QA-E01', bound === gear.parts.length ? 'pass' : 'warn', `${bound}/${gear.parts.length}`),
    qaRow('QA-E02', gear.sockets.every((s) => skeleton.byName[s.bone]) ? 'pass' : 'warn', skeleton.standard),
    qaRow('QA-E03', spec.fit >= 0.94 && spec.fit <= 1.12 ? 'pass' : 'warn', `${spec.fit.toFixed(2)}× · 偏移 ${fit?.maxOffsetCm ?? 0} cm`),
    qaRow('QA-E04', bindMin >= threshold ? 'pass' : bindMin > 0 ? 'warn' : 'blocker', `${bindMin.toFixed(2)} cm`),
    qaRow('QA-E05', clipStatus, check.worst
      ? `${check.worst.clearanceCm} cm · ${CLIP_LABEL[check.worst.clip] || check.worst.clip} ${check.worst.time}s`
      : '—'),
    qaRow('QA-E06', check.weaponTravelCm >= 20 ? 'pass' : 'warn', `${check.weaponTravelCm} cm`),
    qaRow('QA-E07', gear.parts.every((p) => p.color && p.rough != null) ? 'pass' : 'warn', `${gear.parts.length}/${gear.parts.length}`),
    qaRow('QA-E08', 'pass', 'gear.glb · sockets.json')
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
  ctx.check = { ...check, animationAvailable: usedClips.some((c) => c.name !== 'idle') };
  ctx.addArtifact({
    id: 'check-report', step: 'S6', type: 'json', path: 'check/clip-check.json',
    data: ctx.check, mime: 'application/json', label: '穿模校验报告', downloadable: true
  });
  ctx.log('CHECK', `QA ${status.toUpperCase()} · ${checks.filter((c) => c.status === 'pass').length}/${checks.length} 通过${exportEnabled ? '' : ' · 导出已停用'}`);
  await ctx.sleep(200);

  // ------------------------------ 导出 ------------------------------
  const createdAt = new Date().toISOString();
  const runShort = String(ctx.seed).padStart(10, '0').slice(-4);
  const totalFrames = usedClips.reduce((sum, c) => sum + c.frames.length, 0);
  const glbBytes = Math.round(gear.mesh.tris * 46 + gear.sockets.length * 512 + totalFrames * 32 + 24000);
  const sourceName = spec.upstream.character.name || spec.upstream.character.assetId || '上游角色';

  const gearList = {
    schema: 'gah.gear-list/1',
    sourceAssetId: spec.upstream.character.assetId || '',
    rigStandard: skeleton.standard,
    style: spec.style,
    material: spec.material,
    weapon: spec.weapon,
    fit: gear.fit,
    strategy: spec.socketStrategy,
    parts: gear.parts.map((p) => ({
      id: p.id, label: p.label, slot: p.slot, socket: p.socket, bone: p.bone,
      tris: p.tris, vertices: p.vertexCount
    })),
    sockets: sockets?.sockets || [],
    clips: usedClips.map((c) => ({
      name: c.name, label: CLIP_LABEL[c.name] || c.name, duration: c.duration, frames: c.frames.length
    })),
    check: {
      thresholdCm: check.thresholdCm,
      penetrationCm: check.penetrationCm,
      weaponTravelCm: check.weaponTravelCm
    }
  };

  const summary = {
    name: `${sourceName} · ${STYLE_LABEL[spec.style]}${WEAPON_LABEL[spec.weapon]}`,
    parts: gear.parts.length,
    tris: gear.mesh.tris,
    sockets: gear.sockets.length,
    clips: usedClips.length,
    clearanceCm: check.worst?.clearanceCm ?? null,
    penetrationCm: check.penetrationCm,
    weaponTravelCm: check.weaponTravelCm,
    fit: Number(gear.fit.toFixed(2)),
    style: STYLE_LABEL[spec.style],
    material: MATERIAL_LABEL[spec.material],
    seed: ctx.seed,
    createdAt,
    qaPass: checks.filter((c) => c.status === 'pass').length,
    qaTotal: checks.length,
    exportEnabled
  };

  ctx.addArtifact({
    id: 'equipment', step: 'S6', type: 'model', path: 'export/gear.glb',
    bytes: glbBytes, label: '装备 GLB'
  });
  ctx.addArtifact({
    id: 'gear-list', step: 'S6', type: 'json', path: 'export/gear-list.json',
    data: gearList, mime: 'application/json', label: '装备清单', downloadable: true
  });

  const manifestBody = {
    schema: 'gah.asset/1',
    assetId: `equip_${(spec.outfit?.id || 'default').replace(/[^a-z0-9]/gi, '')}_${runShort}`,
    line: 'equipment',
    runId: ctx.runId,
    createdAt,
    seed: ctx.seed,
    paramsHash: hashObject(ctx.params),
    spec: {
      schema: 'gah.equip-spec/1',
      outfit: spec.outfit || null,
      coverage: spec.coverage,
      slots: spec.slots.map((s) => SLOT_LABEL[s]),
      style: spec.style,
      material: spec.material,
      weapon: spec.weapon,
      fit: gear.fit,
      socketStrategy: spec.socketStrategy,
      clips: spec.clips,
      clearanceCm: spec.clearanceCm,
      output: spec.output,
      upstream: spec.upstream
    },
    artifacts: ctx.artifacts.map((a) => ({
      id: a.id, step: a.step, type: a.type, path: a.path,
      bytes: a.bytes, hash: a.hash, downloadable: !!a.downloadable
    })),
    qa: {
      status: qa.status,
      checks: checks.map((c) => ({ id: c.id, status: c.status, value: c.value, threshold: c.threshold }))
    },
    provider: { mode: 'mock', id: 'local-procedural-equipment', version: '0.1.0' },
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

  ctx.ui?.setResult?.({
    summary: ctx.summary, qa, check: ctx.check, gearList, manifest: manifestBody
  });

  ctx.log('EXPORT', `导出 gear.glb · ${formatBytes(glbBytes)} · gear-list.json · socket-contract.json · manifest`);
  await ctx.sleep(180);
  ctx.log('OK', `装备流水线结束 · 用时 ${(ctx.elapsed() / 1000).toFixed(1)}s`);

  return { status: status === 'blocker' ? 'warn' : 'succeeded', artifacts: ctx.artifactsFor('S6') };
}
