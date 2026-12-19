/* ------------------------------------------------------------------
   Provider 选择 · 构建时配置
   real 模式未配置 BFF 时明确失败，不静默回退伪装成真实结果。
------------------------------------------------------------------ */
import { MockCharacterProvider } from '../../lines/character/providers/mock.js';
import { MockAnimationProvider } from '../../lines/animation/providers/mock.js';
import { MockFxProvider } from '../../lines/fx/providers/mock.js';
import { MockEquipmentProvider } from '../../lines/equipment/providers/mock.js';
import { MockSceneProvider } from '../../lines/scene/providers/mock.js';
import { MockKeyartProvider } from '../../lines/keyart/providers/mock.js';

export const PROVIDER_MODE = 'mock';

export function getProvider(lineId) {
  if (PROVIDER_MODE === 'remote') {
    throw new Error('RemoteProvider 未配置：请在 shared/providers 中接入同源 BFF');
  }
  if (lineId === 'animation') return MockAnimationProvider;
  if (lineId === 'fx') return MockFxProvider;
  if (lineId === 'equipment') return MockEquipmentProvider;
  if (lineId === 'scene') return MockSceneProvider;
  if (lineId === 'keyart') return MockKeyartProvider;
  return MockCharacterProvider;
}
