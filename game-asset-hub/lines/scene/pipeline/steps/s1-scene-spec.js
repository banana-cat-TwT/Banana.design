/* ------------------------------------------------------------------
   S1 场景简述解析 · 提示词 + 参数 + 上游产物 → SceneSpec
   真实替换点：场景意图解析 / 环境资产检索（provider.parseScene）
   与其余线条不同：缺少上游不是阻断，而是「只出环境」，
   产物里显式标记 environmentOnly，UI 依此说明当前没有角色。
------------------------------------------------------------------ */
import { BlockedError } from '../errors.js';
import {
  TYPE_LABEL, DENSITY_LABEL, LIGHT_LABEL, SHOT_LABEL, OUTPUT_LABEL, FX_LABEL
} from '../../data/copy.js';
import { DENSITY_META, SHOT_META, TYPE_META } from '../../data/palette.js';

function pickType(text, fallback) {
  if (/夜|月|霓虹|星/.test(text)) return 'night';
  if (/室内|房间|工坊|仓库|屋内|地下室/.test(text)) return 'indoor';
  if (/户外|野外|山谷|营地|废墟|林间|广场/.test(text)) return 'outdoor';
  return fallback;
}

function pickDensity(text, fallback) {
  if (/密集|拥挤|堆满|杂乱/.test(text)) return 'dense';
  if (/稀疏|空旷|极简|留白/.test(text)) return 'sparse';
  if (/标准|适度|适中/.test(text)) return 'standard';
  return fallback;
}

function pickLight(text, fallback) {
  if (/月光|夜色|冷月/.test(text)) return 'moonlight';
  if (/黄昏|日落|夕阳|夕照/.test(text)) return 'dusk';
  if (/棚拍|棚灯|白棚|产品/.test(text)) return 'studio';
  if (/霓虹|赛博|夜店/.test(text)) return 'neon';
  if (/日光|白天|晴天|正午/.test(text)) return 'daylight';
  return fallback;
}

function pickShot(text, fallback) {
  if (/俯视|鸟瞰|全景/.test(text)) return 'high';
  if (/低角|仰视|剪影/.test(text)) return 'low';
  if (/广角|远景|大场景/.test(text)) return 'wide';
  if (/特写|近景|半身/.test(text)) return 'close';
  return fallback;
}

function scaleFromWords(text, fallback) {
  const n = Number(fallback) || 16;
  if (/小|紧凑|狭小/.test(text)) return Math.min(n, 10);
  if (/开阔|宽敞|山谷|广场|大场景/.test(text)) return Math.max(n, 28);
  return n;
}

function upstreamMap(upstream) {
  const character = upstream?.character?.spec ? upstream.character : null;
  const equipment = upstream?.equipment?.spec ? upstream.equipment : null;
  const animation = upstream?.animation?.spec ? upstream.animation : null;
  const item = upstream?.item || null;
  const fx = upstream?.fx?.spec ? upstream.fx : null;
  return {
    character: character ? {
      assetId: character.assetId || '',
      name: character.name || character.spec?.subject || '',
      heightCm: character.spec?.heightCm,
      bodyType: character.spec?.bodyType,
      rigStandard: character.rig?.standard || character.spec?.rigStandard || 'humanoid24',
      boneCount: character.rig?.bones?.length || 0
    } : null,
    equipment: equipment ? {
      assetId: equipment.assetId || '',
      name: equipment.name || '',
      style: equipment.spec?.style,
      material: equipment.spec?.material,
      weapon: equipment.spec?.weapon,
      sockets: (equipment.sockets?.sockets || []).length
    } : null,
    animation: animation ? {
      assetId: animation.assetId || '',
      clips: animation.spec?.clips || [],
      fps: animation.spec?.fps || 30
    } : null,
    item: item ? {
      assetId: item.assetId || '',
      name: item.name || item.summary?.name || '',
      material: item.summary?.material || ''
    } : null,
    fx: fx ? {
      assetId: fx.assetId || '',
      name: fx.name || '',
      type: fx.spec?.type || 'fire',
      count: fx.spec?.emission?.count || 0
    } : null
  };
}

export function deriveSceneSpec({ upstream, params, explicit = [], prompt = '', seed = 0 }) {
  const text = prompt || '';
  const type = explicit.includes('S01') ? (params.S01 || 'outdoor') : pickType(text, params.S01 || 'outdoor');
  const density = explicit.includes('S04') ? (params.S04 || 'standard') : pickDensity(text, params.S04 || 'standard');
  let light = explicit.includes('S05') ? (params.S05 || 'daylight') : pickLight(text, params.S05 || 'daylight');
  // 夜景不套日光：用户没在面板里显式指定时，跟随类型切到月光
  if (type === 'night' && !explicit.includes('S05') && (light === 'daylight' || light === 'studio')) {
    light = 'moonlight';
  }
  const shot = explicit.includes('S08') ? (params.S08 || 'eye') : pickShot(text, params.S08 || 'eye');
  const scaleM = explicit.includes('S02') ? Number(params.S02) || 16 : scaleFromWords(text, params.S02);
  const map = upstreamMap(upstream);

  return {
    schema: 'gah.scene-spec/1',
    type,
    space: (TYPE_META[type] || TYPE_META.outdoor).space,
    scaleM: Number(scaleM),
    heightM: Number(params.S03) || 3.2,
    density,
    light,
    kelvin: Number(params.S06) || 5200,
    fog: Number(params.S07) || 0,
    shot,
    output: ['bundle', 'plan', 'light'].includes(params.S09) ? params.S09 : 'bundle',
    palette: params.G02 || 'moss',
    quality: params.G03 || 'standard',
    environmentOnly: !map.character,
    propBudget: Math.round((DENSITY_META[density] || DENSITY_META.standard).count
      * Math.min(1.9, Math.max(0.7, Number(scaleM) / 16))
      * (type === 'indoor' ? 1 : 1.25)),
    anchors: {
      character: map.character ? { heightCm: map.character.heightCm } : null,
      equipment: map.equipment ? { sockets: map.equipment.sockets } : null,
      item: map.item ? { name: map.item.name } : null,
      fx: map.fx ? { type: map.fx.type, count: map.fx.count } : null
    },
    upstream: map,
    camera: { ...(SHOT_META[shot] || SHOT_META.eye), shot },
    prompt: text,
    seed
  };
}

export async function runS1(ctx) {
  const upstream = ctx.upstream || {};
  const map = upstreamMap(upstream);
  if (!ctx.params || typeof ctx.params.S01 !== 'string') {
    ctx.log('ERR', 'PARAMS_MISSING · 未收到外壳参数');
    throw new BlockedError({
      code: 'PARAMS_MISSING',
      message: '场景线尚未收到外壳参数，请等待模块初始化完成后再运行。',
      stepId: 'S1',
      actions: [{ id: 'dismiss', label: '知道了' }]
    });
  }

  ctx.log('SYS', '场景任务已接收 · 解析场地类型、密度与布光偏好');
  await ctx.sleep(150);

  const spec = deriveSceneSpec({
    upstream, params: ctx.params, explicit: ctx.explicit, prompt: ctx.prompt, seed: ctx.seed
  });
  ctx.sceneSpec = spec;

  ctx.log('PARSE', `场地 ${TYPE_LABEL[spec.type]} · ${spec.scaleM} m × ${spec.scaleM} m · 层高 / 起伏 ${spec.heightM} m`);
  await ctx.sleep(130);
  ctx.log('PARSE', `密度 ${DENSITY_LABEL[spec.density]} · 预估道具 ${spec.propBudget} 件 · 镜头 ${SHOT_LABEL[spec.shot]}`);
  await ctx.sleep(120);
  ctx.log('PARSE', `布光 ${LIGHT_LABEL[spec.light]} · ${spec.kelvin} K · 雾 ${(spec.fog * 100).toFixed(0)}% · 输出 ${OUTPUT_LABEL[spec.output]}`);

  if (map.character) {
    ctx.log('UPSTREAM', `角色 ${map.character.assetId || '—'} · ${map.character.heightCm || '—'} cm · ${map.character.boneCount || '—'} 骨`);
  }
  if (map.equipment) {
    ctx.log('UPSTREAM', `装备 ${map.equipment.style || '—'} / ${map.equipment.material || '—'} · 挂点 ${map.equipment.sockets} 个`);
  }
  if (map.animation) {
    ctx.log('UPSTREAM', `动画片段 ${map.animation.clips.join(' / ') || '—'}`);
  }
  if (map.item) ctx.log('UPSTREAM', `物品 ${map.item.name || map.item.assetId} 作为主道具摆放`);
  if (map.fx) ctx.log('UPSTREAM', `特效 ${FX_LABEL[map.fx.type] || map.fx.type} 挂到场景支点`);

  if (spec.environmentOnly) {
    ctx.log('WARN', 'UPSTREAM_EMPTY · 未接入角色产物：本次只生成环境，预览里只有场景本体，没有角色');
  } else if (!map.equipment && !map.animation) {
    ctx.log('NOTE', '未接入装备 / 动画产物：角色按角色线绑定姿态站立，不叠加穿戴与动作');
  }

  const brief = {
    schema: 'gah.scene-brief/1',
    summary: `${TYPE_LABEL[spec.type]} · ${spec.scaleM} m · ${DENSITY_LABEL[spec.density]} · ${LIGHT_LABEL[spec.light]}`,
    environmentOnly: spec.environmentOnly,
    cast: [
      map.character ? '角色' : null,
      map.equipment ? '装备' : null,
      map.animation ? '动画' : null,
      map.item ? '主道具' : null,
      map.fx ? '特效' : null
    ].filter(Boolean),
    shot: SHOT_LABEL[spec.shot],
    output: OUTPUT_LABEL[spec.output],
    source: map.character?.assetId || map.item?.assetId || ''
  };

  ctx.addArtifact({
    id: 'scene-spec', step: 'S1', type: 'json', path: 'spec/scene-spec.json',
    data: spec, mime: 'application/json', label: '场景规格'
  });
  ctx.addArtifact({
    id: 'scene-brief', step: 'S1', type: 'json', path: 'spec/scene-brief.json',
    data: brief, mime: 'application/json', label: '场景摘要'
  });
  ctx.ui?.setSpec?.(spec);

  return { status: 'succeeded', artifacts: ctx.artifactsFor('S1') };
}
