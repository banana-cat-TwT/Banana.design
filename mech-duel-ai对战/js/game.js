/* =========================================================
 * game.js — 主循环 / 回合流程 / 碰撞 / HUD / 界面调度
 * ========================================================= */
const GAME_W = 480;
const GAME_H = 270;
const ROUND_TIME = 60;
const WINS_NEEDED = 2;

/* ---------------- 键盘输入 ---------------- */
const Input = {
  down: Object.create(null),
  pressed: Object.create(null),

  init() {
    window.addEventListener('keydown', (e) => {
      const watched = [
        'KeyA', 'KeyD', 'KeyW', 'KeyS', 'KeyJ', 'KeyK', 'KeyL',
        'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
        'Digit1', 'Digit2', 'Digit3', 'Space'
      ];
      if (watched.includes(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed[e.code] = true;
      this.down[e.code] = true;
    });
    window.addEventListener('keyup', (e) => {
      this.down[e.code] = false;
    });
    window.addEventListener('blur', () => {
      this.down = Object.create(null);
      this.pressed = Object.create(null);
    });
  },

  p1() {
    return {
      left: !!this.down.KeyA,
      right: !!this.down.KeyD,
      jump: !!this.pressed.KeyW,
      light: !!this.pressed.KeyJ,
      heavy: !!this.pressed.KeyK,
      block: !!this.down.KeyL
    };
  },

  p2() {
    return {
      left: !!this.down.ArrowLeft,
      right: !!this.down.ArrowRight,
      jump: !!this.pressed.ArrowUp,
      light: !!(this.pressed.Digit1 || this.pressed.Numpad1),
      heavy: !!(this.pressed.Digit2 || this.pressed.Numpad2),
      block: !!(this.down.Digit3 || this.down.Numpad3)
    };
  },

  endFrame() {
    this.pressed = Object.create(null);
  }
};

/* ---------------- 游戏主体 ---------------- */
class Game {
  constructor() {
    this.canvas = document.getElementById('game');
    this.ctx = this.canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;

    this.overlay = document.getElementById('overlay');
    this.panels = {};
    document.querySelectorAll('[data-panel]').forEach((el) => {
      this.panels[el.dataset.panel] = el;
    });

    this.fighters = [new Fighter('falcon', this), new Fighter('tiger', this)];
    this.ai = new MechAI(this);

    this.mode = 'solo';
    this.phase = 'title';
    this.phaseTime = 0;
    this.time = 0;
    this.round = 1;
    this.wins = [0, 0];
    this.roundTimer = ROUND_TIME;
    this.projectiles = [];
    this.hitstop = 0;
    this.paused = false;
    this.pendingWinner = -1;
    this.endReason = 'ko';
    this.awarded = false;
    this.camX = 0;
    this.hud = [
      { hp: 1, ghost: 1 },
      { hp: 1, ghost: 1 }
    ];
    this.last = 0;

    this.initDemo();
    this.bindUI();
    Input.init();

    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);

    // 首次点击解锁音频
    document.addEventListener('pointerdown', () => SFX.init(), { once: true });
    window.addEventListener('keydown', () => SFX.init(), { once: true });
  }

  /* ---------- 初始化 / 演示 ---------- */
  initDemo() {
    this.fighters[0].reset(172, 1);
    this.fighters[1].reset(308, -1);
    this.showPanel('title');
  }

  bindUI() {
    this.overlay.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      SFX.init();
      SFX.ui();
      const action = btn.dataset.action;
      if (action === 'solo' || action === 'duo') {
        SFX.confirm();
        this.startMatch(action);
      } else if (action === 'help') {
        this.showPanel('help');
      } else if (action === 'back') {
        this.toTitle();
      } else if (action === 'resume') {
        this.resume();
      } else if (action === 'restart') {
        SFX.confirm();
        this.startMatch(this.mode);
      }
    });

    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyM') {
        const muted = SFX.toggleMute();
        Effects.text(430, 60, muted ? 'MUTED' : 'SOUND ON', '#8ea9cd', 1);
        return;
      }
      if (e.code === 'KeyP' || e.code === 'Escape') {
        if (this.paused) this.resume();
        else this.pause();
        return;
      }
      if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        e.preventDefault();
        this.handleEnter();
      }
    });
  }

  handleEnter() {
    if (this.paused) { this.resume(); return; }
    if (this.panels.help && !this.panels.help.hidden) {
      this.showPanel('title');
      return;
    }
    if (this.phase === 'title') {
      SFX.confirm();
      this.startMatch('solo');
    } else if (this.phase === 'matchEnd') {
      SFX.confirm();
      this.startMatch(this.mode);
    }
  }

  showPanel(name) {
    Object.entries(this.panels).forEach(([key, el]) => {
      el.hidden = key !== name;
    });
    this.overlay.classList.add('is-open');
  }

  hideOverlay() {
    this.overlay.classList.remove('is-open');
  }

  /* ---------- 流程 ---------- */
  startMatch(mode) {
    this.mode = mode;
    this.wins = [0, 0];
    this.round = 1;
    this.pendingWinner = -1;
    this.ai.reset();
    this.hideOverlay();
    this.setupRound();
  }

  setupRound() {
    const [a, b] = this.fighters;
    a.reset(168, 1);
    b.reset(312, -1);
    this.projectiles.length = 0;
    Effects.reset();
    this.hud = [
      { hp: 1, ghost: 1 },
      { hp: 1, ghost: 1 }
    ];
    this.roundTimer = ROUND_TIME;
    this.pendingWinner = -1;
    this.awarded = false;
    this.hitstop = 0;
    this.camX = 0;
    this.timeoutHandled = false;
    this.phase = 'intro';
    this.phaseTime = 0;
    this.paused = false;
    SFX.round();
  }

  toTitle() {
    this.phase = 'title';
    this.paused = false;
    this.projectiles.length = 0;
    Effects.reset();
    this.fighters[0].reset(172, 1);
    this.fighters[1].reset(308, -1);
    this.hitstop = 0;
    this.showPanel('title');
  }

  pause() {
    if (this.phase !== 'fight' && this.phase !== 'intro' &&
        this.phase !== 'ko' && this.phase !== 'roundEnd') return;
    this.paused = true;
    this.showPanel('pause');
  }

  resume() {
    this.paused = false;
    this.hideOverlay();
  }

  matchEnd() {
    const w = this.wins[0] > this.wins[1] ? 0 : 1;
    const titleEl = document.getElementById('result-title');
    const scoreEl = document.getElementById('result-score');
    const descEl = document.getElementById('result-desc');
    let title;
    let desc;

    if (this.mode === 'solo') {
      if (w === 0) {
        title = '任务完成';
        desc = 'FALCON-01 击破了 TIGER-07';
      } else {
        title = '机体损毁';
        desc = 'TIGER-07 压制了 FALCON-01';
      }
    } else {
      title = w === 0 ? '1P 胜利' : '2P 胜利';
      desc = `${this.fighters[w].data.name} 赢得本场对决`;
    }

    titleEl.textContent = title;
    scoreEl.textContent = `${this.wins[0]} : ${this.wins[1]}`;
    descEl.textContent = desc;
    this.phase = 'matchEnd';
    this.showPanel('result');
  }

  enterKO(winner) {
    this.pendingWinner = winner;
    this.endReason = 'ko';
    this.phase = 'ko';
    this.phaseTime = 0;
    this.projectiles.length = 0;
    this.hitstop = Math.max(this.hitstop, 0.16);
    Effects.addShake(8);
    SFX.ko();
  }

  onTimeout() {
    const hp0 = this.fighters[0].hp;
    const hp1 = this.fighters[1].hp;
    this.pendingWinner = hp0 === hp1 ? -1 : (hp0 > hp1 ? 0 : 1);
    this.endReason = 'time';
    SFX.timeout();
    this.beginRoundEnd();
  }

  beginRoundEnd() {
    if (this.phase === 'roundEnd') return;
    this.phase = 'roundEnd';
    this.phaseTime = 0;
    this.awarded = true;
    if (this.pendingWinner >= 0) {
      this.wins[this.pendingWinner]++;
      const w = this.fighters[this.pendingWinner];
      if (w.state !== 'ko') {
        w.state = 'victory';
        w.stateTime = 0;
        w.vx = 0;
        w.vy = 0;
        w.y = Stage.GROUND;
        w.vy = 0;
        w.onGround = true;
        const l = this.fighters[1 - this.pendingWinner];
        w.facing = l.x >= w.x ? 1 : -1;
      }
    }
  }

  afterRound() {
    if (this.wins[0] >= WINS_NEEDED || this.wins[1] >= WINS_NEEDED) {
      this.matchEnd();
      return;
    }
    this.round++;
    this.setupRound();
  }

  /* ---------- 战斗回调 ---------- */
  spawnProjectile(owner, move) {
    const dir = owner.facing;
    const x = owner.x + dir * 30;
    const y = owner.y - 36;
    this.projectiles.push({
      x, y,
      vx: dir * 315,
      owner,
      dmg: move.dmg,
      kb: move.kb,
      life: 1.35,
      t: 0
    });
    Effects.muzzle(x, y, dir);
  }

  onHit(attacker, victim, kind, result) {
    const dir = Math.sign(attacker.x - victim.x) || 1;
    const hx = victim.x + dir * 6;
    const hy = victim.y - 30;

    if (result.blocked) {
      Effects.spark(hx, hy + 2, -dir, '#8ff8ff', 7, 0.8);
      Effects.text(victim.x, victim.y - 62, 'BLOCK', '#8ff8ff', 1);
      Effects.addShake(1.6);
      this.hitstop = Math.max(this.hitstop, 0.03);
      SFX.block();
      if (result.guardBroken) {
        Effects.text(victim.x, victim.y - 74, 'GUARD BREAK', '#ffb24d', 2);
        Effects.spark(victim.x, hy, -dir, '#ffb24d', 16, 1.5);
        Effects.addShake(6);
        SFX.guardBreak();
      }
      return;
    }

    const heavy = kind === 'heavy' || kind === 'cannon';
    Effects.spark(hx, hy, -dir, heavy ? '#ffd166' : '#fff2a8',
      heavy ? 16 : 10, heavy ? 1.4 : 1);
    Effects.text(victim.x + (Math.random() * 10 - 5), victim.y - 64,
      String(result.damage), heavy ? '#ffd166' : '#ffffff', heavy ? 2 : 1);
    Effects.addShake(heavy ? 5.5 : 3);
    this.hitstop = Math.max(this.hitstop, heavy ? 0.085 : 0.05);
    if (heavy) SFX.heavyHit();
    else SFX.hit();
    if (result.ko) {
      Effects.addShake(9);
      Effects.text(victim.x, victim.y - 82, 'CRITICAL', '#ff6b6b', 2);
    }
  }

  onNoHeat(fighter) {
    Effects.text(fighter.x, fighter.y - 64, 'NO HEAT', '#7e93b8', 1);
    SFX.tone(150, 0.09, 'square', 0.05, 90);
  }

  /* ---------- 主循环 ---------- */
  loop(ts) {
    if (!this.last) this.last = ts;
    let dt = (ts - this.last) / 1000;
    this.last = ts;
    if (dt > 0.05) dt = 0.05;
    if (dt < 0) dt = 0;

    this.update(dt);
    this.draw();
    Input.endFrame();
    requestAnimationFrame(this.loop);
  }

  update(dt) {
    if (this.paused) return;
    this.time += dt;
    this.phaseTime += dt;
    Effects.update(dt);
    this.hitstop = Math.max(0, this.hitstop - dt);

    const [f1, f2] = this.fighters;

    if (this.phase === 'fight') {
      const worldDt = this.hitstop > 0 ? 0 : dt;
      const p1 = Input.p1();
      let p2;
      if (this.mode === 'solo') p2 = this.ai.update(dt, f2, f1);
      else p2 = Input.p2();

      f1.update(worldDt, p1, f2);
      f2.update(worldDt, p2, f1);
      this.separateFighters();
      this.updateProjectiles(worldDt);

      this.roundTimer -= dt;
      if (this.roundTimer <= 0) this.roundTimer = 0;

      if (f1.isKO || f2.isKO) {
        this.enterKO(f1.isKO && f2.isKO ? -1 : (f1.isKO ? 1 : 0));
      } else if (this.roundTimer <= 0) {
        this.onTimeout();
      }
    } else if (this.phase === 'intro') {
      f1.update(dt, null, f2);
      f2.update(dt, null, f1);
      if (this.phaseTime > 1.6) {
        this.phase = 'fight';
        this.phaseTime = 0;
      }
    } else if (this.phase === 'ko') {
      const slow = this.hitstop > 0 ? 0 : dt * 0.35;
      f1.update(slow, null, f2);
      f2.update(slow, null, f1);
      this.updateProjectiles(slow);
      if (this.phaseTime > 1.15) this.beginRoundEnd();
    } else if (this.phase === 'roundEnd') {
      f1.update(this.hitstop > 0 ? 0 : dt, null, f2);
      f2.update(this.hitstop > 0 ? 0 : dt, null, f1);
      this.updateProjectiles(this.hitstop > 0 ? 0 : dt);
      if (this.phaseTime > 1.9) this.afterRound();
    }

    this.updateHUD(dt);
    this.updateCamera(dt);

    // 低血量机械火花
    for (const f of this.fighters) {
      if (f.hpRatio > 0.3 || f.isKO) continue;
      if (Math.random() < dt * 4) {
        Effects.add({
          x: f.x + (Math.random() * 18 - 9),
          y: f.y - 20 - Math.random() * 20,
          vx: (Math.random() - 0.5) * 30,
          vy: -25 - Math.random() * 25,
          g: 180,
          life: 0.3,
          max: 0.3,
          size: 1,
          color: Math.random() < 0.5 ? '#ffd166' : '#ff8a4d',
          add: true
        });
      }
    }
  }

  updateHUD(dt) {
    this.fighters.forEach((f, i) => {
      const h = this.hud[i];
      h.hp += (f.hpRatio - h.hp) * Math.min(1, dt * 9);
      h.ghost = Math.max(h.hp, h.ghost - dt * 0.8);
      if (h.hp < 0.001 && f.hp <= 0) h.hp = 0;
    });
  }

  updateCamera(dt) {
    const mid = (this.fighters[0].x + this.fighters[1].x) / 2;
    const target = Math.max(-10, Math.min(10, (mid - 240) * 0.09));
    this.camX += (target - this.camX) * Math.min(1, dt * 3.5);
  }

  /** 地面推挤：避免两台机甲重叠站立 */
  separateFighters() {
    const [a, b] = this.fighters;
    const dx = b.x - a.x;
    const minDist = 24;
    if (Math.abs(a.y - b.y) > 22) return;
    if (Math.abs(dx) >= minDist) return;
    const push = (minDist - Math.abs(dx)) / 2;
    const dir = Math.sign(dx) || 1;
    a.x -= dir * push;
    b.x += dir * push;
    const left = 26 + 14;
    const right = 454 - 14;
    a.x = Math.max(left, Math.min(right, a.x));
    b.x = Math.max(left, Math.min(right, b.x));
  }

  updateProjectiles(dt) {
    if (dt <= 0) return;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.x += p.vx * dt;
      p.life -= dt;
      p.t += dt;

      const target = p.owner === this.fighters[0] ? this.fighters[1] : this.fighters[0];
      const b = target.bodyBox;
      const hit = !target.isKO &&
        p.x > b.x1 - 5 && p.x < b.x2 + 5 &&
        p.y > b.y1 - 3 && p.y < b.y2 + 3;

      if (hit) {
        const res = target.receiveHit(p.dmg, Math.sign(p.vx), 'cannon', {
          kb: p.kb,
          stun: 0.32,
          attacker: p.owner
        });
        this.onHit(p.owner, target, 'cannon', res);
        this.projectiles.splice(i, 1);
        continue;
      }

      if (p.life <= 0 || p.x < -30 || p.x > GAME_W + 30) {
        this.projectiles.splice(i, 1);
      }
    }
  }

  /* ---------- 渲染 ---------- */
  draw() {
    const ctx = this.ctx;
    ctx.fillStyle = '#05080f';
    ctx.fillRect(0, 0, GAME_W, GAME_H);

    const shake = Effects.shake;
    const sx = shake > 0 ? (Math.random() * 2 - 1) * shake : 0;
    const sy = shake > 0 ? (Math.random() * 2 - 1) * shake * 0.7 : 0;

    ctx.save();
    ctx.translate(Math.round(sx), Math.round(sy));
    Stage.draw(ctx, this.time, this.camX);
    this.drawProjectiles(ctx);

    const order = this.fighters.slice().sort((a, b) => (a.y - b.y) || (a.x - b.x));
    for (const f of order) f.draw(ctx, this.time);

    Effects.draw(ctx);

    if (this.phase === 'fight' || this.phase === 'intro' ||
        this.phase === 'ko' || this.phase === 'roundEnd') {
      this.drawTags(ctx);
    }
    ctx.restore();

    this.drawHUD(ctx);
    this.drawBanner(ctx);
  }

  drawProjectiles(ctx) {
    for (const p of this.projectiles) {
      const dir = Math.sign(p.vx) || 1;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 1; i <= 5; i++) {
        ctx.globalAlpha = 0.3 / i;
        ctx.fillStyle = i < 3 ? '#ffd166' : '#ff7a3d';
        ctx.fillRect(Math.round(p.x - dir * i * 6) - 2, Math.round(p.y) - 1, 6, 3);
      }
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(Math.round(p.x) - 5, Math.round(p.y) - 3, 10, 6);
      ctx.fillStyle = '#fff6cf';
      ctx.fillRect(Math.round(p.x) - 3, Math.round(p.y) - 2, 7, 4);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(Math.round(p.x) - 1, Math.round(p.y) - 1, 4, 2);
      ctx.restore();
    }
  }

  drawTags(ctx) {
    const colors = ['#6ff3ff', '#ff8f83'];
    const labels = ['1P', '2P'];
    this.fighters.forEach((f, i) => {
      if (f.isKO) return;
      const x = Math.round(f.x);
      const y = Math.round(f.y - 66);
      ctx.save();
      ctx.globalAlpha = 0.8;
      ctx.fillStyle = colors[i];
      ctx.beginPath();
      ctx.moveTo(x, y + 6);
      ctx.lineTo(x - 3, y + 1);
      ctx.lineTo(x + 3, y + 1);
      ctx.closePath();
      ctx.fill();
      ctx.font = 'bold 6px "Courier New", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = colors[i];
      ctx.fillText(labels[i], x, y);
      ctx.restore();
    });
  }

  drawHUD(ctx) {
    const scrim = ctx.createLinearGradient(0, 0, 0, 62);
    scrim.addColorStop(0, 'rgba(3, 6, 12, 0.86)');
    scrim.addColorStop(1, 'rgba(3, 6, 12, 0)');
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 0, GAME_W, 62);

    const [f1, f2] = this.fighters;
    const h1 = this.hud[0];
    const h2 = this.hud[1];

    // P1
    this.drawName(ctx, f1, 14, 8, false);
    this.drawBar(ctx, 14, 19, 176, 9, h1.hp, h1.ghost, hpColor(h1.hp), false);
    this.drawBar(ctx, 14, 32, 130, 3, f1.guardRatio, f1.guardRatio,
      f1.guard < 32 ? '#ff8b6b' : '#6ff3ff', false);
    this.drawBar(ctx, 14, 38, 100, 3, f1.heatRatio, f1.heatRatio,
      f1.heat < 25 ? '#6b5527' : '#ffd166', false);

    // P2
    this.drawName(ctx, f2, 466, 8, true);
    this.drawBar(ctx, 290, 19, 176, 9, h2.hp, h2.ghost, hpColor(h2.hp), true);
    this.drawBar(ctx, 336, 32, 130, 3, f2.guardRatio, f2.guardRatio,
      f2.guard < 32 ? '#ff8b6b' : '#6ff3ff', true);
    this.drawBar(ctx, 366, 38, 100, 3, f2.heatRatio, f2.heatRatio,
      f2.heat < 25 ? '#6b5527' : '#ffd166', true);

    // 中央计时
    const secs = Math.ceil(this.roundTimer);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = 'bold 20px "Courier New", monospace';
    const urgent = secs <= 10 && this.phase === 'fight' && Math.sin(this.time * 14) > 0;
    ctx.fillStyle = urgent ? '#ff5c5c' : '#eaf6ff';
    ctx.fillText(String(secs).padStart(2, '0'), 240, 10);
    ctx.font = 'bold 7px "Courier New", monospace';
    ctx.fillStyle = '#8ea9cd';
    ctx.fillText(`ROUND ${this.round}  ·  ${this.mode === 'solo' ? 'VS AI' : '2P'}`, 240, 34);
    ctx.restore();

    // 回合胜场标记
    for (let i = 0; i < WINS_NEEDED; i++) {
      this.drawPip(ctx, 14 + i * 8, 46, this.wins[0] > i, '#6ff3ff');
      this.drawPip(ctx, 461 - i * 8, 46, this.wins[1] > i, '#ff8f83');
    }

    if (SFX.muted) {
      ctx.save();
      ctx.font = 'bold 6px "Courier New", monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = 'rgba(255, 209, 102, 0.75)';
      ctx.fillText('MUTED · M', 470, 264);
      ctx.restore();
    }
  }

  drawName(ctx, f, x, y, right) {
    ctx.save();
    ctx.textAlign = right ? 'right' : 'left';
    ctx.textBaseline = 'top';
    ctx.font = 'bold 8px "Courier New", monospace';
    ctx.fillStyle = f.key === 'falcon' ? '#8ff8ff' : '#ffab99';
    ctx.fillText(f.data.name, x, y);
    ctx.restore();
  }

  drawBar(ctx, x, y, w, h, ratio, ghost, color, rightAlign) {
    ctx.fillStyle = '#04070d';
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = '#101a2b';
    ctx.fillRect(x, y, w, h);

    if (ghost > ratio + 0.002) {
      const gw = Math.round(w * Math.min(1, ghost));
      ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
      ctx.fillRect(rightAlign ? x + w - gw : x, y, gw, h);
    }

    const fw = Math.max(0, Math.round(w * Math.min(1, ratio)));
    const fx = rightAlign ? x + w - fw : x;
    ctx.fillStyle = color;
    ctx.fillRect(fx, y, fw, h);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
    ctx.fillRect(fx, y, fw, 1);

    if (h >= 7) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      for (let i = 1; i < 10; i++) {
        ctx.fillRect(x + Math.round((w * i) / 10), y, 1, h);
      }
      ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.fillRect(x, y + h - 1, w, 1);
    }
  }

  drawPip(ctx, x, y, on, color) {
    ctx.fillStyle = '#04070d';
    ctx.fillRect(x - 1, y - 1, 7, 7);
    ctx.fillStyle = on ? color : '#1b2740';
    ctx.fillRect(x, y, 5, 5);
    if (on) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.fillRect(x, y, 5, 1);
    }
  }

  drawBanner(ctx) {
    let main = '';
    let sub = '';
    let color = '#ffffff';
    if (this.phase === 'intro') {
      if (this.phaseTime < 0.9) {
        main = `ROUND ${this.round}`;
        sub = 'READY';
        color = '#eaf6ff';
      } else {
        main = 'FIGHT!';
        color = '#ffd166';
      }
    } else if (this.phase === 'ko') {
      main = 'K.O.';
      color = '#ff5c5c';
    } else if (this.phase === 'roundEnd') {
      if (this.pendingWinner < 0) {
        main = 'DRAW';
        color = '#8ea9cd';
      } else {
        main = `${this.fighters[this.pendingWinner].data.name} WIN`;
        color = '#ffd166';
      }
      sub = `${this.wins[0]}  -  ${this.wins[1]}${this.endReason === 'time' ? '   TIME UP' : ''}`;
    } else {
      return;
    }

    const t = Math.min(1, this.phaseTime * 6);
    const scale = 0.72 + 0.28 * (1 - Math.pow(1 - t, 3));
    ctx.save();
    ctx.translate(240, 118);
    ctx.scale(scale, scale);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold ${main.length > 11 ? 20 : 27}px "Courier New", monospace`;
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#05080f';
    ctx.strokeText(main, 0, 0);
    ctx.shadowColor = color;
    ctx.shadowBlur = 14;
    ctx.fillStyle = color;
    ctx.fillText(main, 0, 0);
    ctx.shadowBlur = 0;

    if (sub) {
      ctx.font = 'bold 8px "Courier New", monospace';
      ctx.fillStyle = 'rgba(10, 16, 28, 0.9)';
      ctx.fillRect(-60, 18, 120, 12);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.strokeRect(-60.5, 17.5, 121, 13);
      ctx.fillStyle = color;
      ctx.fillText(sub, 0, 25);
    }
    ctx.restore();
  }
}

function hpColor(r) {
  if (r > 0.5) return '#5ce08a';
  if (r > 0.25) return '#ffcf5c';
  return '#ff5c5c';
}

window.addEventListener('DOMContentLoaded', () => {
  window.game = new Game();
});
