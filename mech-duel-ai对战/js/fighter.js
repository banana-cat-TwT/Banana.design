/* =========================================================
 * fighter.js — 机甲实体：移动 / 攻击 / 防御 / 受击 / 状态机
 * ========================================================= */
const GRAVITY = 950;

const MECH_DATA = {
  falcon: {
    key: 'falcon',
    name: 'FALCON-01',
    cn: '苍隼',
    role: '炮击型',
    hp: 100,
    speed: 108,
    jump: 342,
    heatRegen: 15,
    palette: MechArt.PALETTES.falcon,
    light: { startup: 0.09, active: 0.08, recovery: 0.16, range: 37, dmg: 7, kb: 78, stun: 0.22 },
    heavy: { type: 'cannon', startup: 0.26, active: 0.02, recovery: 0.34, dmg: 12, kb: 135, heat: 25 }
  },
  tiger: {
    key: 'tiger',
    name: 'TIGER-07',
    cn: '赤虎',
    role: '突击型',
    hp: 100,
    speed: 94,
    jump: 320,
    heatRegen: 18,
    palette: MechArt.PALETTES.tiger,
    light: { startup: 0.1, active: 0.09, recovery: 0.18, range: 41, dmg: 9, kb: 88, stun: 0.24 },
    heavy: {
      type: 'dash', startup: 0.16, active: 0.26, recovery: 0.3,
      dmg: 16, kb: 170, heat: 25, range: 48, dashSpeed: 230
    }
  }
};

function aabb(a, b) {
  return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
}

class Fighter {
  constructor(key, game) {
    this.key = key;
    this.data = MECH_DATA[key];
    this.palette = this.data.palette;
    this.game = game;
    this.seed = Math.random() * Math.PI * 2;
    this.x = 150;
    this.y = Stage.GROUND;
    this.reset(150, 1);
  }

  reset(x, facing) {
    const d = this.data;
    this.x = x;
    this.y = Stage.GROUND;
    this.vx = 0;
    this.vy = 0;
    this.facing = facing;
    this.hp = d.hp;
    this.maxHp = d.hp;
    this.guard = 100;
    this.maxGuard = 100;
    this.heat = 100;
    this.maxHeat = 100;
    this.state = 'idle';
    this.stateTime = 0;
    this.animTime = 0;
    this.onGround = true;
    this.flashTimer = 0;
    this.hurtTimer = 0;
    this.attackTotal = 0;
    this.attackHasHit = false;
    this.attackFired = false;
    this.guardRegenDelay = 0;
    this.koCounted = false;
    this.victoryPose = false;
  }

  get hpRatio() { return Math.max(0, this.hp / this.maxHp); }
  get guardRatio() { return Math.max(0, this.guard / this.maxGuard); }
  get heatRatio() { return Math.max(0, this.heat / this.maxHeat); }
  get isKO() { return this.state === 'ko'; }

  get bodyBox() {
    return { x1: this.x - 11, x2: this.x + 11, y1: this.y - 48, y2: this.y };
  }

  setState(s) {
    if (this.state === s) return;
    this.state = s;
    this.stateTime = 0;
  }

  update(dt, input, opp) {
    this.stateTime += dt;
    this.animTime += dt;
    this.flashTimer = Math.max(0, this.flashTimer - dt);

    this.heat = Math.min(this.maxHeat, this.heat + this.data.heatRegen * dt);

    if (this.state === 'block') {
      this.guardRegenDelay = 0.4;
    } else {
      this.guardRegenDelay -= dt;
      if (this.guardRegenDelay <= 0) {
        this.guard = Math.min(this.maxGuard, this.guard + 26 * dt);
      }
    }

    if (this.state !== 'light' && this.state !== 'heavy' &&
        this.state !== 'hurt' && this.state !== 'ko' && this.state !== 'victory') {
      if (opp) this.facing = opp.x >= this.x ? 1 : -1;
    }

    switch (this.state) {
      case 'light':
      case 'heavy':
        this.updateAttack(dt, opp);
        break;

      case 'hurt':
        this.vx *= Math.max(0, 1 - 5 * dt);
        if (this.stateTime >= this.hurtTimer) {
          if (this.guard <= 0) this.guard = 40;
          this.setState('idle');
        }
        break;

      case 'ko':
        this.vx *= Math.max(0, 1 - 1.5 * dt);
        break;

      case 'victory':
        this.vx = 0;
        break;

      case 'block':
        this.vx = 0;
        if (!input || !input.block || !this.onGround) {
          this.setState('idle');
          break;
        }
        if (input.light) this.startAttack('light', opp);
        else if (input.heavy) this.startAttack('heavy', opp);
        break;

      default: // idle / walk / jump
        this.handleMovement(dt, input, opp);
        break;
    }

    // 物理
    this.vy += GRAVITY * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    if (this.y >= Stage.GROUND) {
      if (!this.onGround && this.state !== 'ko') {
        Effects.dust(this.x, Stage.GROUND, 1, 4);
      }
      this.y = Stage.GROUND;
      this.vy = 0;
      this.onGround = true;
      if (this.state === 'jump') this.setState('idle');
    } else {
      this.onGround = false;
    }

    const half = 14;
    if (this.x < 26 + half) { this.x = 26 + half; this.vx = Math.max(0, this.vx); }
    if (this.x > 454 - half) { this.x = 454 - half; this.vx = Math.min(0, this.vx); }
  }

  handleMovement(dt, input, opp) {
    if (this.state === 'ko' || this.state === 'victory') return;
    if (!input) {
      this.vx = this.onGround ? 0 : this.vx * 0.98;
      if (this.state === 'walk') this.setState('idle');
      return;
    }

    if (input.block && this.onGround) {
      this.vx = 0;
      this.setState('block');
      return;
    }

    const move = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const speed = this.data.speed * (this.onGround ? 1 : 0.8);
    this.vx = move * speed;

    if (move !== 0) {
      if (this.state === 'idle' && this.onGround) this.setState('walk');
    } else if (this.state === 'walk') {
      this.setState('idle');
    }

    if (input.jump && this.onGround) {
      this.vy = -this.data.jump;
      this.onGround = false;
      this.setState('jump');
      Effects.dust(this.x, Stage.GROUND, move || 1, 6);
      SFX.jump();
    }

    if (input.light) this.startAttack('light', opp);
    else if (input.heavy) this.startAttack('heavy', opp);
  }

  startAttack(type, opp) {
    const move = this.data[type];
    if (type === 'heavy' && this.heat < move.heat) {
      this.game.onNoHeat(this);
      return;
    }
    if (type === 'heavy') {
      this.heat -= move.heat;
      if (move.type === 'dash') SFX.dash();
      else SFX.tone(180, 0.18, 'sawtooth', 0.05, 520);
    } else {
      SFX.swing();
    }

    this.state = type;
    this.stateTime = 0;
    this.attackTotal = move.startup + move.active + move.recovery;
    this.attackHasHit = false;
    this.attackFired = false;
    if (this.onGround) this.vx = 0;
  }

  updateAttack(dt, opp) {
    const move = this.state === 'light' ? this.data.light : this.data.heavy;
    const t = this.stateTime;

    if (this.state === 'light') {
      if (!this.attackHasHit && t >= move.startup && t <= move.startup + move.active) {
        if (opp && !opp.isKO && aabb(this.meleeBox(move), opp.bodyBox)) {
          this.hitOpponent(move, opp, 'light');
        }
      }
    } else if (move.type === 'dash') {
      if (t <= move.startup + move.active) {
        this.vx = this.facing * move.dashSpeed;
        if (!this.attackHasHit && t >= move.startup * 0.5 && opp && !opp.isKO) {
          if (aabb(this.meleeBox(move), opp.bodyBox)) this.hitOpponent(move, opp, 'heavy');
        }
      } else {
        this.vx *= Math.max(0, 1 - 8 * dt);
      }
    } else if (move.type === 'cannon') {
      if (t >= move.startup && !this.attackFired) {
        this.attackFired = true;
        this.game.spawnProjectile(this, move);
        SFX.shoot();
        Effects.addShake(1.4);
      }
    }

    if (t >= this.attackTotal) this.setState('idle');
  }

  meleeBox(move) {
    const reach = move.range;
    const x1 = this.facing > 0 ? this.x + 4 : this.x - 4 - reach;
    return { x1, x2: x1 + reach, y1: this.y - 44, y2: this.y - 4 };
  }

  hitOpponent(move, opp, kind) {
    this.attackHasHit = true;
    if (kind === 'heavy') this.vx = 0; // 冲刺斩命中后立刻停下
    const result = opp.receiveHit(move.dmg, this.facing, kind, {
      kb: move.kb,
      stun: move.stun || 0.28,
      attacker: this
    });
    this.game.onHit(this, opp, kind, result);
  }

  /** 受击结算：返回 { blocked, damage, ko, guardBroken } */
  receiveHit(dmg, dir, kind, opts = {}) {
    if (this.state === 'ko') return { blocked: false, damage: 0, ko: false };
    const attacker = opts.attacker;
    const fromDir = attacker ? Math.sign(attacker.x - this.x) || dir : -dir;
    const blocking = this.state === 'block' && this.onGround &&
      fromDir === this.facing && this.guard > 0;

    if (blocking) {
      const taken = Math.max(1, Math.round(dmg * 0.2));
      this.hp = Math.max(0, this.hp - taken);
      this.guard = Math.max(0, this.guard - dmg * 1.7);
      this.vx = dir * opts.kb * 0.3;
      this.guardRegenDelay = 1.1;
      this.flashTimer = 0.06;
      let guardBroken = false;
      if (this.hp <= 0) {
        this.goKO(dir);
      } else if (this.guard <= 0) {
        this.guardBreak(dir);
        guardBroken = true;
      }
      return { blocked: true, damage: taken, ko: this.hp <= 0, guardBroken };
    }

    this.hp = Math.max(0, this.hp - dmg);
    this.flashTimer = 0.11;
    this.hurtTimer = opts.stun || 0.28;
    this.vx = dir * opts.kb;
    this.vy = Math.min(this.vy, -55);
    this.onGround = false;
    this.guardRegenDelay = 1.4;
    this.state = 'hurt';
    this.stateTime = 0;

    if (this.hp <= 0) this.goKO(dir);
    return { blocked: false, damage: dmg, ko: this.hp <= 0, guardBroken: false };
  }

  guardBreak(dir) {
    this.guard = 0;
    this.state = 'hurt';
    this.stateTime = 0;
    this.hurtTimer = 0.95;
    this.vx = dir * 110;
    this.vy = -90;
    this.onGround = false;
    this.flashTimer = 0.2;
    this.guardRegenDelay = 2.4;
  }

  goKO(dir) {
    this.hp = 0;
    this.state = 'ko';
    this.stateTime = 0;
    this.vx = dir * 150;
    this.vy = -210;
    this.onGround = false;
    this.flashTimer = 0.3;
  }

  draw(ctx, time) {
    MechArt.drawShadow(ctx, this, Stage.GROUND);
    MechArt.drawMech(ctx, this, time, {});
    if (this.flashTimer > 0.02 && this.state !== 'ko') {
      const prev = ctx.globalAlpha;
      ctx.globalAlpha = 0.78;
      MechArt.drawMech(ctx, this, time, { flash: true });
      ctx.globalAlpha = prev;
    }
  }
}
