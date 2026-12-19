/* ------------------------------------------------------------------
   装备流水线错误类型 · 与角色 / 动画 / 特效线保持同一套语义
------------------------------------------------------------------ */

export class CancelledError extends Error {
  constructor() {
    super('cancelled');
    this.name = 'CancelledError';
  }
}

export class BlockedError extends Error {
  constructor(info) {
    super(info.message || 'blocked');
    this.name = 'BlockedError';
    this.info = info;
  }
}

export class ProviderError extends Error {
  constructor(code, message, { retryable = true, stepId = '' } = {}) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
    this.retryable = retryable;
    this.stepId = stepId;
  }
}
