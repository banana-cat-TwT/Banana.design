/* =========================================================
 * ai.js — 简易对战 AI：接近 / 攻击 / 防御 / 躲避炮弹
 * 输出与人类玩家相同结构的输入对象。
 * ========================================================= */
class MechAI {
  constructor(game) {
    this.game = game;
    this.timer = 0;
    this.blockTimer = 0;
    this.hold = { left: false, right: false, block: false };
    this.press = { jump: false, light: false, heavy: false };
  }

  reset() {
    this.timer = 0.4;
    this.blockTimer = 0;
    this.hold = { left: false, right: false, block: false };
    this.press = { jump: false, light: false, heavy: false };
  }

  update(dt, self, opp) {
    if (!self || !opp) return null;
    this.timer -= dt;
    this.blockTimer -= dt;

    if (this.blockTimer <= 0) this.hold.block = false;

    if (this.timer <= 0) {
      this.timer = 0.1 + Math.random() * 0.13;
      this.decide(self, opp);
    }

    const out = {
      left: this.hold.left,
      right: this.hold.right,
      block: this.hold.block,
      jump: this.press.jump,
      light: this.press.light,
      heavy: this.press.heavy
    };
    this.press = { jump: false, light: false, heavy: false };
    return out;
  }

  decide(self, opp) {
    if (self.isKO || self.state === 'victory') {
      this.hold.left = this.hold.right = this.hold.block = false;
      return;
    }

    const dx = opp.x - self.x;
    const dist = Math.abs(dx);
    const toward = dx > 0 ? 'right' : 'left';
    const away = dx > 0 ? 'left' : 'right';

    this.hold.left = false;
    this.hold.right = false;

    // 躲避来袭炮弹
    const danger = this.game.projectiles.some(p =>
      p.owner !== self &&
      Math.abs(p.x - self.x) < 170 &&
      Math.sign(p.x - self.x) === Math.sign(p.vx)
    );
    if (danger) {
      const r = Math.random();
      if (self.onGround && r < 0.55) { this.press.jump = true; return; }
      if (r < 0.9) { this.hold.block = true; this.blockTimer = 0.3; return; }
    }

    // 对手正在出招 → 防御或后撤
    if ((opp.state === 'light' || opp.state === 'heavy') && dist < 100) {
      const r = Math.random();
      if (r < 0.5) { this.hold.block = true; this.blockTimer = 0.26; return; }
      if (r < 0.65) { this.hold[away] = true; return; }
    }

    // 残血时更谨慎
    if (self.hpRatio < 0.3 && dist < 75 && Math.random() < 0.4) {
      this.hold[away] = true;
      if (Math.random() < 0.5) { this.hold.block = true; this.blockTimer = 0.32; }
      return;
    }

    if (dist > 145) {
      this.hold[toward] = true;
      if (self.key === 'falcon' && self.heat >= 25 && Math.random() < 0.32) {
        this.press.heavy = true;
      }
      return;
    }

    if (dist > 68) {
      if (self.heat >= 25 && Math.random() < (self.key === 'tiger' ? 0.34 : 0.22)) {
        this.press.heavy = true;
        this.hold[toward] = true;
        return;
      }
      this.hold[toward] = true;
      return;
    }

    // 近身
    const r = Math.random();
    if (r < 0.52) { this.press.light = true; return; }
    if (r < 0.64 && self.heat >= 25) { this.press.heavy = true; return; }
    if (r < 0.76) { this.hold.block = true; this.blockTimer = 0.3; return; }
    if (r < 0.84) { this.press.jump = true; this.hold[toward] = true; return; }
    if (r < 0.92) { this.hold[away] = true; return; }
    this.hold[toward] = true;
  }
}
