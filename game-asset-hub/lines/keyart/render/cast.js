/* ------------------------------------------------------------------
   宣传图 / PV 线 · 素材整备
   把角色 / 装备 / 动画 / 物品 / 特效 / 场景的上游产物重建成
   可直接渲染的网格与骨架；缺什么就返回缺什么，不做替代。
------------------------------------------------------------------ */
import { buildSkeleton, buildMesh } from '../../character/render/humanoid.js';
import { computeWeights } from '../../character/render/skinning.js';
import { buildClip } from '../../animation/render/clips.js';
import { buildGear, mergeMeshes } from '../../equipment/render/gear.js';
import { buildEnvironment } from '../../scene/render/layout.js';
import { lightRig } from '../../scene/render/stage.js';

function equipParamsFromSpec(spec) {
  return {
    E01: spec.coverage || 'all',
    E02: spec.style || 'plate',
    E03: spec.material || 'steel',
    E04: Number(spec.fit) || 1,
    E05: spec.socketStrategy || 'socket',
    E06: spec.weapon || 'sword'
  };
}

/* 没有场景产物时的中性棚拍底：只有一块地面，不摆放任何道具，也不冒充场景线产物 */
function studioEnv() {
  const s = 14;
  return {
    mesh: {
      positions: [-s, 0, -s, s, 0, -s, s, 0, s, -s, 0, s],
      normals: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
      colors: [0.42, 0.4, 0.37, 0.46, 0.44, 0.4, 0.46, 0.44, 0.4, 0.42, 0.4, 0.37],
      indices: [0, 1, 2, 0, 2, 3],
      tris: 2,
      parts: [],
      vertexCount: 4
    },
    anchors: { character: { pos: [0, 0, 0] } },
    props: [],
    lamps: [],
    metrics: { type: 'studio', scaleM: s * 2, propCount: 0, moduleCount: 0, occupancy: 0, minClearanceCm: 0, modules: [] }
  };
}

/**
 * @returns {{ character: object|null, clips: object[], gear: object|null, env: object|null, spec: object|null, light: object }}
 */
export function prepareCast({ upstream = {}, seed = 0 } = {}) {
  const out = { character: null, clips: [], gear: null, env: null, spec: null, light: null };

  if (upstream.scene?.spec) {
    out.spec = { ...upstream.scene.spec, seed: Number(upstream.scene.spec.seed ?? seed) };
    out.env = buildEnvironment({ spec: out.spec, seed: out.spec.seed, stage: 'scatter', upstream });
    out.light = lightRig(out.spec);
  } else {
    // 没有场景产物时用中性棚拍底，只是画布底色，不冒充任何现有资产
    out.spec = {
      type: 'outdoor', scaleM: 12, heightM: 1.6, density: 'sparse',
      light: 'studio', kelvin: 5200, fog: 0.06, shot: 'eye', palette: 'slate', seed
    };
    out.env = studioEnv();
    out.light = lightRig(out.spec);
  }

  const spec = upstream.character?.spec;
  if (!spec) return out;

  const skeleton = buildSkeleton(spec);
  const body = buildMesh(spec, skeleton, 'game');
  computeWeights(body, skeleton);

  const names = Array.isArray(upstream.animation?.spec?.clips) && upstream.animation.spec.clips.length
    ? upstream.animation.spec.clips.slice()
    : ['idle'];
  const opts = {
    speedScale: Number(upstream.animation?.spec?.speedScale) || 1,
    fps: Number(upstream.animation?.spec?.fps) || 30,
    attackType: upstream.animation?.spec?.attackType || 'slash',
    upperBody: upstream.animation?.spec?.upperBody || 'breath'
  };
  out.clips = names.map((n) => buildClip(n, skeleton, opts)).filter(Boolean);

  // 套装：每套独立建网格，但共用同一副骨架与动作片段
  const eq = upstream.equipment;
  let outfits = [];
  if (Array.isArray(eq?.outfits) && eq.outfits.length) {
    outfits = eq.outfits.map((o) => ({ id: o.id, name: o.name, spec: o.spec, qa: o.qa || null }));
  } else if (eq?.spec) {
    outfits = [{
      id: eq.outfit?.id || 'default',
      name: eq.outfit?.name || eq.name || '默认套装',
      spec: eq.spec,
      qa: null
    }];
  }

  out.outfits = outfits;
  out.characters = {};
  outfits.forEach((o) => {
    const gear = o.spec ? buildGear({ skeleton, params: equipParamsFromSpec(o.spec) }) : null;
    out.characters[o.id] = {
      mesh: gear ? mergeMeshes(body, gear.mesh) : body,
      skeleton,
      clips: out.clips,
      gear
    };
  });
  out.character = out.characters[outfits[0]?.id] || { mesh: body, skeleton, clips: out.clips };
  out.gear = outfits[0] ? out.characters[outfits[0].id].gear : null;
  return out;
}
