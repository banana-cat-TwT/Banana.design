/* ------------------------------------------------------------------
   宣传图 / PV 演示 Provider · 与真实成片服务保持同一接口
   真实实现放同目录（如 remote.js），由 shared/providers/registry.js 选择。
   注意：真实服务应直接回传分镜 / 关键帧 / 时间轴，替换时保持同一返回结构。
------------------------------------------------------------------ */
import { runS1 } from '../pipeline/steps/s1-plan.js';
import { runS2 } from '../pipeline/steps/s2-storyboard.js';
import { runS3 } from '../pipeline/steps/s3-camera.js';
import { runS4 } from '../pipeline/steps/s4-keyframes.js';
import { runS5 } from '../pipeline/steps/s5-edit.js';
import { runS6 } from '../pipeline/steps/s6-export.js';

const wrap = (fn) => async (req) => {
  await fn(req.ctx);
  return {
    jobId: `job_${req.stepId}_${String(req.runId || '').slice(-4)}`,
    status: 'succeeded',
    artifacts: [],
    providerMeta: { procedural: true, stepId: req.stepId, line: 'keyart' }
  };
};

export const MockKeyartProvider = {
  id: 'local-procedural-keyart',
  mode: 'mock',
  version: '0.1.0',
  capabilities() {
    return ['parseStoryboard', 'composeShots', 'blockCamera', 'renderFrames', 'editFilm', 'exportFilm', 'export'];
  },
  parseStoryboard: wrap(runS1),
  composeShots: wrap(runS2),
  blockCamera: wrap(runS3),
  renderFrames: wrap(runS4),
  editFilm: wrap(runS5),
  exportFilm: wrap(runS6),
  async poll(jobId) {
    return { jobId, status: 'succeeded', artifacts: [] };
  },
  async cancel() {
    /* 本地同步步骤无需取消远端任务 */
  }
};
