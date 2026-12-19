/* ------------------------------------------------------------------
   S5 参数清单 · 把粒子数量、发射形状、生命期、尺寸曲线、颜色渐变
   整理成引擎可直接照着搭蓝图 / Niagara 的结构化数据
   真实替换点：参数导出 / 引擎模板映射（provider.describeFx）
------------------------------------------------------------------ */
import { FX_META, OUTPUT_LABEL, BLEND_LABEL } from '../../data/copy.js';

export async function runS5(ctx) {
  const spec = ctx.fxSpec;
  const plan = ctx.plan;
  const meta = FX_META[spec.type];
  const up = spec.upstream;

  const mapping = [];
  if (up.character) {
    mapping.push({
      param: 'particle.size',
      from: `character.heightCm = ${up.character.heightCm || '—'}`,
      value: `× ${up.sizeScale}`
    });
    mapping.push({
      param: 'emitter.origin',
      from: `character.socket = ${up.character.socket.name}`,
      value: `y = ${plan.anchor.y.toFixed(3)}（归一化）`
    });
  }
  if (up.item) {
    mapping.push({
      param: 'particle.colorGradient',
      from: `item.material = ${up.item.material}`,
      value: `色相 ${up.tintShiftDeg >= 0 ? '+' : ''}${up.tintShiftDeg}°`
    });
  }
  if (!mapping.length) {
    mapping.push({ param: 'emitter.origin', from: 'independent', value: '世界原点' });
  }

  const sheet = {
    schema: 'gah.fx-parameters/1',
    engineHint: {
      unity: 'Particle System · Texture Sheet Animation · Additive/Alpha Blend',
      unreal: 'Niagara · Sprite Renderer · SubUV Animation'
    },
    effect: {
      type: spec.type,
      label: meta.label,
      loop: plan.loop,
      duration: plan.duration,
      fps: plan.fps,
      frames: plan.frames
    },
    emitter: {
      shape: plan.shape,
      shapeLabel: plan.shapeLabel,
      rate: Number((plan.count / plan.duration).toFixed(2)),
      burst: !plan.loop,
      count: plan.count,
      spreadDeg: plan.spreadDeg,
      origin: { x: Number(plan.anchor.x.toFixed(3)), y: Number(plan.anchor.y.toFixed(3)), space: 'normalized' },
      space: 'local'
    },
    particle: {
      lifetime: Number(plan.lifetime.toFixed(3)),
      speed: plan.speed,
      gravity: plan.gravity,
      drag: plan.drag,
      turbulence: plan.turbulence,
      sizeMax: plan.sizeMax,
      sizeCurve: plan.sizeCurve,
      alphaCurve: plan.alphaCurve,
      colorGradient: plan.colorGradient
    },
    render: {
      blend: plan.blend,
      softness: plan.softness,
      atlas: spec.budget,
      pivot: { x: 0.5, y: 0.5 }
    },
    upstream: { ...up, mapping }
  };

  ctx.sheet = sheet;
  ctx.ui?.setSheet?.(sheet);

  ctx.log('SPEC', `参数清单 · ${meta.label} · ${plan.count} 粒子 · ${plan.shapeLabel}发射 · ${OUTPUT_LABEL[spec.output]}`);
  await ctx.sleep(180);
  ctx.log('SPEC', `尺寸 ${plan.sizeCurve.length} 段 · 透明度 ${plan.alphaCurve.length} 段 · 渐变 ${plan.colorGradient.length} 站 · ${BLEND_LABEL[plan.blend]}`);
  await ctx.sleep(150);
  ctx.log('SPEC', `引擎映射 ${mapping.length} 条 · Unity / Niagara 均可直接对照`);

  ctx.addArtifact({
    id: 'fx-parameters', step: 'S5', type: 'json', path: 'spec/fx-parameters.json',
    data: sheet, mime: 'application/json', label: '参数清单', downloadable: true
  });

  return { status: 'succeeded', artifacts: ctx.artifactsFor('S5') };
}
