/* ------------------------------------------------------------------
   装备演示 Provider · 与真实装备服务保持同一接口
   真实实现放在同目录，由 shared/providers/registry.js 选择。
------------------------------------------------------------------ */
import { runS1 } from '../pipeline/steps/s1-equip-spec.js';
import { runS2 } from '../pipeline/steps/s2-model-gear.js';
import { runS3 } from '../pipeline/steps/s3-fit.js';
import { runS4 } from '../pipeline/steps/s4-bind-sockets.js';
import { runS5 } from '../pipeline/steps/s5-try-on.js';
import { runS6 } from '../pipeline/steps/s6-check-export.js';

const wrap = (fn) => async (req) => {
  const result = await fn(req.ctx);
  return {
    jobId: `job_${req.stepId}_${req.ctx.runId.slice(-4)}`,
    status: result.status === 'warn' ? 'succeeded' : result.status,
    artifacts: result.artifacts || [],
    providerMeta: { procedural: true, stepId: req.stepId, line: 'equipment' }
  };
};

export const MockEquipmentProvider = {
  id: 'local-procedural-equipment',
  mode: 'mock',
  version: '0.1.0',
  capabilities() {
    return ['parseEquip', 'modelGear', 'fitGear', 'bindSockets', 'tryOnGear', 'checkGear', 'export'];
  },
  parseEquip: wrap(runS1),
  modelGear: wrap(runS2),
  fitGear: wrap(runS3),
  bindSockets: wrap(runS4),
  tryOnGear: wrap(runS5),
  checkGear: wrap(runS6),
  async poll(jobId) {
    return { jobId, status: 'succeeded', artifacts: [] };
  },
  async cancel() {
    /* 本地同步步骤无需取消远端任务 */
  }
};
