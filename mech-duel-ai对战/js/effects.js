/* =========================================================
 * effects.js — 粒子 / 冲击波 / 飘字 / 屏幕震动
 * ========================================================= */
const Effects = {
  particles: [],
  texts: [],
  shake: 0,

  reset() {
    this.particles.length = 0;
    this.texts.length = 0;
    this.shake = 0;
  },

  addShake(v) {
    this.shake = Math.min(9, Math.max(this.shake, v));
  },

  add(p) {
    if (this.particles.length > 300) this.particles.shift();
    this.particles.push(p);
  },

  spark(x, y, dir, color, n = 8, power = 1) {
    for (let i = 0; i < n; i++) {
      const ang = (Math.random() - 0.5) * 1.6 + (dir > 0 ? 0 : Math.PI);
      const sp = (40 + Math.random() * 130) * power;
      this.add({
        x, y,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp - 30,
        g: 320,
        life: 0.22 + Math.random() * 0.3,
        max: 0.5,
        size: Math.random() < 0.35 ? 2 : 1,
        color,
        add: true
      });
    }
    this.add({
      x, y, kind: 'ring', r: 3, life: 0.18, max: 0.18,
      color, width: 2
    });
  },

  dust(x, y, dir = 1, n = 5) {
    for (let i = 0; i < n; i++) {
      this.add({
        x: x + (Math.random() - 0.5) * 12,
        y: y - Math.random() * 3,
        vx: (Math.random() * 40 + 10) * (Math.random() < 0.5 ? -dir : dir) * 0.6,
        vy: -Math.random() * 28,
        g: 120,
        life: 0.25 + Math.random() * 0.25,
        max: 0.5,
        size: Math.random() < 0.4 ? 2 : 1,
        color: '#6b7d99',
        add: false
      });
    }
  },

  muzzle(x, y, dir) {
    for (let i = 0; i < 7; i++) {
      const ang = (Math.random() - 0.5) * 0.9 + (dir > 0 ? 0 : Math.PI);
      const sp = 60 + Math.random() * 140;
      this.add({
        x, y,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp,
        g: 0,
        life: 0.12 + Math.random() * 0.12,
        max: 0.24,
        size: 2,
        color: '#fff2a8',
        add: true
      });
    }
    this.add({ x, y, kind: 'ring', r: 2, life: 0.12, max: 0.12, color: '#ffd166', width: 2 });
  },

  text(x, y, str, color = '#ffffff', size = 1) {
    this.texts.push({ x, y, str, color, size, life: 0.85, max: 0.85, vy: -30 });
  },

  update(dt) {
    this.shake = Math.max(0, this.shake - dt * 26);
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) { this.particles.splice(i, 1); continue; }
      if (p.kind === 'ring') {
        p.r += dt * 90;
        continue;
      }
      p.vy += (p.g || 0) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.life -= dt;
      t.y += t.vy * dt;
      t.vy *= 0.94;
      if (t.life <= 0) this.texts.splice(i, 1);
    }
  },

  draw(ctx) {
    for (const p of this.particles) {
      const a = Math.min(1, p.life / (p.max * 0.6));
      ctx.save();
      ctx.globalAlpha = a;
      if (p.add) ctx.globalCompositeOperation = 'lighter';
      if (p.kind === 'ring') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.width || 1;
        ctx.strokeRect(Math.round(p.x - p.r), Math.round(p.y - p.r),
          Math.round(p.r * 2), Math.round(p.r * 2));
      } else {
        ctx.fillStyle = p.color;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
      }
      ctx.restore();
    }

    for (const t of this.texts) {
      const a = Math.min(1, t.life / (t.max * 0.45));
      ctx.save();
      ctx.globalAlpha = a;
      ctx.font = `bold ${t.size > 1 ? 11 : 8}px "Courier New", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const x = Math.round(t.x);
      const y = Math.round(t.y);
      ctx.fillStyle = '#05080f';
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        ctx.fillText(t.str, x + dx, y + dy);
      }
      ctx.fillStyle = t.color;
      ctx.fillText(t.str, x, y);
      ctx.restore();
    }
  }
};
