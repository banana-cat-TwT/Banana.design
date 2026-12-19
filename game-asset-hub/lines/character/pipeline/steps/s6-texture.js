/* ------------------------------------------------------------------
   S6 材质与贴图 · Canvas2D 生成 albedo / normal / roughness / AO
   真实替换点：PBR 贴图合成（provider.texture）
------------------------------------------------------------------ */
import { ProviderError } from '../errors.js';
import { drawTextures } from '../../render/paint.js';
import { shade, mix } from '../../data/colors.js';

export async function runS6(ctx) {
  const spec = ctx.spec;
  let texSize = Number(ctx.params.G04) || 2048;
  if (ctx.params.G05 === 'mobile' && texSize > 2048) {
    texSize = 2048;
    ctx.log('TEX', 'TEX_SIZE_CLAMPED · 移动平台贴图降为 2K');
  }
  if (texSize > 4096) texSize = 4096;
  spec.texSize = texSize;

  ctx.log('TEX', '生成 albedo / normal / roughness / AO');
  await ctx.sleep(420);

  if (ctx.takeFault('texture:missing-albedo')) {
    ctx.log('ERR', 'TEX_MISSING_ALBEDO · albedo 通道生成失败，重试此步');
    throw new ProviderError('TEX_MISSING_ALBEDO', 'albedo 通道失败', { retryable: true, stepId: 'S6' });
  }

  const textures = drawTextures(spec, ctx.rng.fork('texture'), 512);
  await ctx.sleep(360);

  const slots = ['skin', 'hair', 'cloth_primary'];
  if (spec.costume.complexity !== 'simple') slots.push('cloth_secondary', 'leather');
  if (spec.costume.complexity === 'complex') slots.push('metal', 'accent');

  const materials = {
    texSize,
    proxySize: 512,
    slots: slots.map((name) => ({
      name,
      maps: spec.archetype === 'construct' && name === 'metal'
        ? ['albedo', 'normal', 'roughness', 'ao', 'emissive']
        : ['albedo', 'normal', 'roughness', 'ao'],
      roughness: { skin: 0.55, hair: 0.66, cloth_primary: 0.78, cloth_secondary: 0.82, leather: 0.45, metal: 0.25, accent: 0.4 }[name],
      metallic: name === 'metal' ? 0.85 : 0
    })),
    palette: {
      primary: textures.mats.primary,
      secondary: textures.mats.secondary,
      accent: textures.mats.accent,
      skin: textures.mats.skin,
      hair: textures.mats.hair
    },
    channels: ['albedo', 'normal', 'roughness', 'ao'].concat(spec.archetype === 'construct' ? ['emissive'] : [])
  };

  ctx.log('MAT', `材质槽 ${slots.length} 个 · 主色${cnColor(spec.costume.palette.primary)} · 辅色${cnColor(spec.costume.palette.secondary)}`);
  await ctx.sleep(300);
  ctx.log('TEX', `贴图集 ${texSize}px（预览代理 512px）· ${materials.channels.length} 个通道`);
  await ctx.sleep(200);

  ctx.textures = textures;
  ctx.materials = materials;
  ctx.ui?.setTextures?.({ textures, materials });

  ctx.addArtifact({
    id: 'textured', step: 'S6', type: 'model', path: 'texture/textured.glb',
    bytes: Math.round(ctx.gameMesh.tris * 196 + 52000), label: '贴图角色'
  });
  ctx.addArtifact({
    id: 'albedo', step: 'S6', type: 'image', path: 'texture/albedo.png',
    canvas: textures.albedo, label: 'Albedo'
  });
  ctx.addArtifact({
    id: 'normal', step: 'S6', type: 'image', path: 'texture/normal.png',
    canvas: textures.normal, label: 'Normal'
  });
  ctx.addArtifact({
    id: 'roughness', step: 'S6', type: 'image', path: 'texture/roughness.png',
    canvas: textures.roughness, label: 'Roughness'
  });
  ctx.addArtifact({
    id: 'ao', step: 'S6', type: 'image', path: 'texture/ao.png',
    canvas: textures.ao, label: 'AO'
  });
  if (spec.archetype === 'construct') {
    ctx.addArtifact({
      id: 'emissive', step: 'S6', type: 'image', path: 'texture/emissive.png',
      canvas: textures.emissive, label: 'Emissive'
    });
  }
  ctx.addArtifact({
    id: 'materials', step: 'S6', type: 'json', path: 'texture/materials.json',
    data: materials, mime: 'application/json'
  });

  return { status: 'succeeded', artifacts: ctx.artifactsFor('S6') };
}

function cnColor(hex) {
  const map = {
    '#7d8a72': '苔绿', '#b55631': '赤陶', '#c9a24a': '赭金', '#5c7385': '灰蓝',
    '#8a9aa6': '雾蓝', '#e8dcc0': '暖奶油', '#c9a97e': '浅驼', '#cf5030': '朱砂',
    '#2f6f7a': '孔雀蓝'
  };
  if (map[hex.toLowerCase()]) return map[hex.toLowerCase()];
  return '';
}
