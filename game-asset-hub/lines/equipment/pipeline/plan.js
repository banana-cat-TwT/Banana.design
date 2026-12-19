/* ------------------------------------------------------------------
   装备流水线耗时计划 · 默认总时长约 8 秒；reduced motion 下更短
------------------------------------------------------------------ */
export const STEP_DURATION = {
  S1: 720,
  S2: 1420,
  S3: 1180,
  S4: 1120,
  S5: 1520,
  S6: 1380
};

export const TOTAL_DURATION = Object.values(STEP_DURATION).reduce((a, b) => a + b, 0);
