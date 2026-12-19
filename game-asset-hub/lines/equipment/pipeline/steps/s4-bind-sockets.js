/* ------------------------------------------------------------------
   S4 挂点绑定 · 冻结挂点契约（骨骼名 / 位置 / 旋转 / 收放）
   真实替换点：骨架重定向与挂点求解服务（provider.bindSockets）
------------------------------------------------------------------ */
import { STRATEGY_LABEL } from '../../data/copy.js';
import { describeSockets } from '../../render/gear.js';

export async function runS4(ctx) {
  const skeleton = ctx.skeleton;
  const gear = ctx.gear;
  const spec = ctx.equipSpec;
  if (!gear) {
    ctx.log('ERR', 'GEAR_MISSING · 缺少白模产物');
    throw new Error('缺少白模产物');
  }

  const missing = gear.sockets.filter((s) => !skeleton.byName[s.bone]);
  const described = describeSockets(skeleton, gear, spec.socketStrategy);
  const offsets = {};
  gear.sockets.forEach((s) => {
    offsets[s.socket] = described.find((d) => d.partId === s.id)?.offsetCm ?? 0;
  });

  const contract = {
    schema: 'gah.socket-contract/1',
    rigStandard: skeleton.standard,
    sourceAssetId: spec.upstream.character.assetId || '',
    sockets: gear.sockets.map((s) => ({
      name: s.socket,
      bone: s.bone,
      slot: s.slot,
      position: s.position.map((v) => Number(v.toFixed(4))),
      rotation: s.rotation.map((v) => Number(v.toFixed(4))),
      scale: Number(gear.fit.toFixed(2)),
      partId: s.id
    })),
    offsetsCm: offsets
  };

  ctx.log('SOCKET', `绑定 ${gear.sockets.length} 个挂点 · ${STRATEGY_LABEL[spec.socketStrategy]}`);
  await ctx.sleep(220);
  if (missing.length) {
    ctx.log('WARN', `SOCKET_MISSING · ${missing.map((m) => `${m.socket}→${m.bone}`).join('、')} 不在上游骨架中`);
  } else {
    ctx.log('SOCKET', `挂点全部命中上游骨架：${gear.sockets.map((s) => `${s.socket}→${s.bone}`).join('、')}`);
  }
  await ctx.sleep(160);

  ctx.sockets = contract;
  ctx.addArtifact({
    id: 'socket-contract', step: 'S4', type: 'json', path: 'rig/socket-contract.json',
    data: contract, mime: 'application/json', label: '挂点契约', downloadable: true
  });
  ctx.ui?.setSockets?.(contract);

  const weapon = gear.sockets.find((s) => s.id === 'weapon');
  if (weapon) {
    ctx.log('SOCKET', `武器握持 socket_hand_r · 松紧 ${gear.fit.toFixed(2)}× · 局部旋转 ${weapon.rotation.map((v) => v.toFixed(2)).join(' / ')}`);
  }
  return { status: missing.length ? 'warn' : 'succeeded', artifacts: ctx.artifactsFor('S4') };
}
