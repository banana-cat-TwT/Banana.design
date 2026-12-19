/* ------------------------------------------------------------------
   S5 灯光与氛围 · 主光 / 补光 / 环境 / 轮廓 + 色温 + 雾
   真实替换点：布光求解 / 烘焙环境光（provider.lightScene）
------------------------------------------------------------------ */
import { lightRig, shotCamera } from '../../render/stage.js';
import { renderLightSheet } from '../../render/shots.js';
import { LIGHT_LABEL, SHOT_LABEL } from '../../data/copy.js';

function hexOf(rgb) {
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0');
  return '#' + c(rgb[0]) + c(rgb[1]) + c(rgb[2]);
}

export async function runS5(ctx) {
  const spec = ctx.sceneSpec;
  const rig = lightRig(spec);
  ctx.rig = rig;
  ctx.log('LIGHT', `预设 ${LIGHT_LABEL[spec.light]} · ${spec.kelvin} K · 环境光 ${(rig.ambient * 100).toFixed(0)}%`);
  await ctx.sleep(190);

  const lamps = (ctx.env?.lamps || []).map((l, i) => ({
    id: `lamp_${i + 1}`,
    posCm: l.pos.map((v) => Math.round(v * 100)),
    color: l.color,
    radiusM: Number(l.radius.toFixed(2)),
    strength: Number(l.strength.toFixed(2)),
    kind: spec.type === 'night' ? 'emissive' : 'window'
  }));
  ctx.log('LIGHT', `灯位 ${lamps.length} 个 · 主光方向 ${rig.keyDir.map((v) => v.toFixed(2)).join(', ')}`);
  ctx.log('LIGHT', `雾 ${(rig.fogAmount * 100).toFixed(0)}% · 雾色 ${rig.fogColor} · 轮廓光 ${(rig.rim * 100).toFixed(0)}%`);
  await ctx.sleep(150);

  const table = {
    schema: 'gah.scene-light-rig/1',
    preset: spec.light,
    presetLabel: LIGHT_LABEL[spec.light],
    kelvin: spec.kelvin,
    key: { dir: rig.keyDir.map((v) => Number(v.toFixed(3))), color: hexOf(rig.keyColor) },
    fill: { dir: rig.fillDir.map((v) => Number(v.toFixed(3))), color: rig.fillColor },
    ambient: { color: rig.fogColor, strength: Number(rig.ambient.toFixed(3)) },
    rim: { strength: Number(rig.rim.toFixed(3)) },
    exposure: rig.exposure,
    fog: { amount: Number(rig.fogAmount.toFixed(3)), color: rig.fogColor },
    sky: rig.sky,
    stars: rig.stars,
    lamps,
    shot: spec.shot,
    camera: {
      label: SHOT_LABEL[spec.shot],
      yaw: shotCamera(spec, spec.shot).yaw,
      pitch: shotCamera(spec, spec.shot).pitch,
      fov: shotCamera(spec, spec.shot).fov,
      distanceM: Number(shotCamera(spec, spec.shot).dist.toFixed(2)),
      targetYM: shotCamera(spec, spec.shot).targetY
    },
    note: '所有数值同时驱动预览渲染与下游宣传图线的相机 / 布光覆盖'
  };
  ctx.lightRigDoc = table;
  ctx.addArtifact({
    id: 'light-rig', step: 'S5', type: 'json', path: 'light/light-rig.json',
    data: table, mime: 'application/json', label: '布光表', downloadable: true
  });

  ctx.ui?.setLight?.(rig, spec);

  const sheet = renderLightSheet({
    env: ctx.env,
    spec,
    character: ctx.character?.mesh ? {
      mesh: ctx.character.mesh,
      skeleton: ctx.character.skeleton,
      clip: ctx.character.clips?.find((c) => c.name === ctx.character.clipName) || ctx.character.clips?.[0] || null
    } : null,
    rig
  });
  ctx.addArtifact({
    id: 'lighting-sheet', step: 'S5', type: 'image', path: 'light/lighting-sheet.png',
    canvas: sheet, label: '布光与氛围图', downloadable: true
  });

  ctx.log('LIGHT', '布光表与布光图已生成 · 预览与产物使用同一套装配');
  await ctx.sleep(160);
  return { status: 'succeeded', artifacts: ctx.artifactsFor('S5') };
}
