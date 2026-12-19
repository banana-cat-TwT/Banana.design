/* ------------------------------------------------------------------
   场景流水线耗时计划 · 默认总时长约 7 秒；reduced motion 下自动缩短
------------------------------------------------------------------ */
export const STEP_DURATION = {
  S1: 700,
  S2: 1360,
  S3: 1240,
  S4: 980,
  S5: 1160,
  S6: 1460
};

export const TOTAL_DURATION = Object.values(STEP_DURATION).reduce((a, b) => a + b, 0);
