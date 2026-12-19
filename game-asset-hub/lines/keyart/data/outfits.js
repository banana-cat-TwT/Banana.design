/* ------------------------------------------------------------------
   宣传图 / PV 线的套装编排：段落 → 套装 → 镜头
   界面预览与流水线共用同一套规则，避免「面板上选了、成片却没用上」。
------------------------------------------------------------------ */

function nameOf(outfits, id) {
  const hit = (outfits || []).find((o) => o.id === id);
  return hit ? hit.name : '默认套装';
}

/* 自动：优先沿用场景里穿的那套，其次第一套；显式指定但不存在时返回 null，不偷偷替换 */
export function outfitFallback({ outfits = [], k10 = 'auto', scene = null } = {}) {
  if (!outfits.length) return null;
  if (k10 && k10 !== 'auto') {
    return outfits.some((o) => o.id === k10) ? k10 : null;
  }
  const sceneOutfit = scene?.spec?.outfit?.id;
  if (sceneOutfit && outfits.some((o) => o.id === sceneOutfit)) return sceneOutfit;
  return outfits[0].id;
}

export function applyOutfitPlan(plan, {
  outfits = [], outfitBySegment = {}, characters = {}, fallbackCharacter = null, scene = null, k10 = 'auto'
} = {}) {
  if (!plan) return { explicitMissing: null };
  const fallback = outfitFallback({ outfits, k10, scene });
  const byShot = {};
  const bySegment = {};
  (plan.segments || []).forEach((seg) => {
    const picked = outfitBySegment[seg.id];
    const id = outfits.some((o) => o.id === picked) ? picked : fallback;
    bySegment[seg.id] = id || null;
    (seg.shots || []).forEach((sid) => { byShot[sid] = id || null; });
  });
  plan.outfitBySegment = bySegment;
  plan.outfitByShot = byShot;
  plan.characters = characters || {};
  plan.character = (fallback && plan.characters[fallback]) || fallbackCharacter || null;
  (plan.shots || []).forEach((shot) => {
    const id = byShot[shot.id];
    shot.outfit = id ? { id, name: nameOf(outfits, id) } : null;
  });
  const explicit = k10 && k10 !== 'auto' ? k10 : null;
  const explicitMissing = explicit && outfits.length && !outfits.some((o) => o.id === explicit) ? explicit : null;
  return { explicitMissing };
}
