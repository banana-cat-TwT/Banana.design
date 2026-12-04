/* =========================================================
 * sprites.js — 像素机甲「骨骼化」绘制
 * 全部由代码绘制，无外部图片素材。
 * 局部坐标：原点在双脚中心，y 轴向上为负，+x 为面朝方向。
 * ========================================================= */
const MechArt = (() => {
  const PALETTES = {
    falcon: {
      armor: '#2f7f9c', armorDark: '#1a4a5c', armorLight: '#6fd0e6',
      metal: '#93a9bd', metalDark: '#4d5c72',
      glow: '#8ff8ff', visor: '#c9feff', trim: '#ffd166', outline: '#060b15'
    },
    tiger: {
      armor: '#a33f4c', armorDark: '#571c27', armorLight: '#ff8d75',
      metal: '#b3a09a', metalDark: '#5e4c4c',
      glow: '#ffb24d', visor: '#ffd79a', trim: '#ffd166', outline: '#120809'
    }
  };

  const WHITE = {
    armor: '#ffffff', armorDark: '#ffffff', armorLight: '#ffffff',
    metal: '#ffffff', metalDark: '#ffffff',
    glow: '#ffffff', visor: '#ffffff', trim: '#ffffff', outline: '#ffffff'
  };

  function px(c, x, y, w, h, color) {
    c.fillStyle = color;
    c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  function box(c, x, y, w, h, fill, outline) {
    if (outline) px(c, x - 1, y - 1, w + 2, h + 2, outline);
    px(c, x, y, w, h, fill);
  }

  /** 像素直线肢体：沿直线铺方块，天然带锯齿像素感 */
  function limb(c, x0, y0, x1, y1, width, color, outline) {
    const steps = Math.max(1, Math.round(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    const pass = (w, col) => {
      c.fillStyle = col;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const x = x0 + (x1 - x0) * t;
        const y = y0 + (y1 - y0) * t;
        c.fillRect(Math.round(x - w / 2), Math.round(y - w / 2), w, w);
      }
    };
    if (outline) pass(width + 2, outline);
    pass(width, color);
  }

  function drawArm(c, p, sx, sy, hx, hy, back) {
    const ex = (sx + hx) / 2;
    const ey = (sy + hy) / 2 + 1;
    const col = back ? p.armorDark : p.armor;
    const hi = back ? p.armorDark : p.armorLight;
    limb(c, sx, sy, ex, ey, 4, col, p.outline);
    limb(c, ex, ey, hx, hy, 4, col, p.outline);
    px(c, ex - 1, ey - 1, 4, 4, hi);
    px(c, hx - 2, hy - 2, 6, 6, p.metal);
    px(c, hx - 1, hy - 1, 4, 4, p.metalDark);
  }

  function drawShadow(c, f, groundY) {
    const airH = Math.max(0, groundY - f.y);
    const s = Math.max(0.45, 1 - airH / 170);
    const w = Math.max(12, Math.round(32 * s));
    const x = Math.round(f.x);
    const y = Math.round(groundY);
    c.save();
    c.fillStyle = '#03060c';
    c.globalAlpha = 0.38 * s;
    c.fillRect(x - w / 2, y - 4, w, 3);
    c.globalAlpha = 0.26 * s;
    c.fillRect(x - w * 0.36, y - 1, w * 0.72, 2);
    c.globalAlpha = 0.16 * s;
    c.fillRect(x - w * 0.58, y - 7, w * 1.16, 2);
    c.restore();
  }

  function drawMech(c, f, time, opts = {}) {
    const p = opts.flash ? WHITE : f.palette;
    const st = f.state || 'idle';
    const ko = st === 'ko';
    const walking = st === 'walk';
    const airborne = !f.onGround && !ko;
    const seed = f.seed || 0;
    const bob = (st === 'idle' || st === 'block' || st === 'victory')
      ? Math.round(Math.sin(time * 2.4 + seed) * 1)
      : 0;

    c.save();
    c.translate(Math.round(f.x), Math.round(f.y));

    if (ko) {
      const k = Math.min(1, (f.stateTime || 0) * 1.9);
      const ease = 1 - Math.pow(1 - k, 2);
      c.translate(0, -2);
      c.rotate(-1.45 * ease * (f.facing || 1));
    } else if (st === 'hurt') {
      c.translate(-(f.facing || 1) * 2, 0);
    }
    c.scale(f.facing || 1, 1);

    /* ---------- 下半身 ---------- */
    const hipY = -22 + bob;
    let fFootX = 5, bFootX = -6, fFootY = 0, bFootY = 0;
    if (walking) {
      const s = Math.sin(f.animTime * 9.5);
      fFootX = 5 + s * 6;
      bFootX = -6 - s * 6;
      fFootY = -Math.max(0, s) * 2.5;
      bFootY = -Math.max(0, -s) * 2.5;
    } else if (airborne) {
      fFootX = 7; bFootX = -8; fFootY = -9; bFootY = -5;
    } else if (st === 'hurt') {
      fFootX = 7; bFootX = -9;
    }

    // 后腿
    limb(c, -2, hipY, bFootX, bFootY - 2, 5, p.armorDark, p.outline);
    box(c, bFootX - 3, bFootY - 4, 9, 4, p.metalDark, p.outline);
    px(c, bFootX - 2, bFootY - 4, 5, 1, p.metal);

    /* ---------- 躯干 ---------- */
    const ty = -38 + bob;
    // 背包 + 推进器
    box(c, -15, ty + 1, 4, 11, p.metalDark, p.outline);
    px(c, -14, ty + 4, 2, 2, p.glow);
    if (airborne && f.vy < 40) {
      const fl = 4 + Math.random() * 6;
      c.globalAlpha = 0.9;
      px(c, -14, ty + 12, 3, fl, '#ffb24d');
      px(c, -13, ty + 12, 1, fl * 0.6, '#fff2a8');
      c.globalAlpha = 1;
    }

    // 后臂
    drawArm(c, p, -9, -34 + bob, -12, -26 + bob, true);

    // 胸甲
    box(c, -10, ty, 21, 16, p.armor, p.outline);
    px(c, -7, ty + 2, 11, 5, p.armorLight);
    px(c, -7, ty + 8, 15, 1, p.armorDark);
    px(c, -8, ty + 11, 4, 3, p.armorDark);
    px(c, 1, ty + 11, 4, 3, p.armorDark);
    px(c, -6, ty + 14, 9, 1, p.trim);

    // 能量核心
    const pulse = 0.55 + 0.45 * Math.sin(time * 6 + seed);
    c.globalAlpha = pulse;
    px(c, 3, ty + 5, 5, 5, p.glow);
    c.globalAlpha = 1;
    px(c, 4, ty + 6, 3, 3, '#ffffff');

    // 腰
    box(c, -7, -23 + bob, 15, 5, p.armorDark, p.outline);
    px(c, -5, -22 + bob, 3, 2, p.metal);

    /* ---------- 前腿 ---------- */
    limb(c, 1, hipY, fFootX, fFootY - 2, 5, p.armor, p.outline);
    px(c, Math.round((1 + fFootX) / 2), Math.round((hipY + fFootY) / 2) - 2, 4, 4, p.armorLight);
    box(c, fFootX - 3, fFootY - 4, 10, 4, p.metal, p.outline);
    px(c, fFootX - 1, fFootY - 4, 5, 1, p.armorLight);

    /* ---------- 头部 ---------- */
    const hy = -48 + bob;
    box(c, -5, hy, 11, 9, p.armor, p.outline);
    px(c, 1, hy + 2, 5, 4, p.visor);
    px(c, 2, hy + 3, 3, 2, '#ffffff');
    px(c, 2, hy + 7, 6, 2, p.metalDark);
    px(c, -5, hy + 1, 2, 3, p.armorDark);
    // 天线
    limb(c, -3, hy + 1, -6, hy - 7, 1, p.metal, null);
    px(c, -7, hy - 8, 2, 2, p.glow);

    /* ---------- 肩甲 ---------- */
    box(c, 8, -39 + bob, 7, 8, p.armorLight, p.outline);
    px(c, 9, -37 + bob, 5, 2, p.trim);
    box(c, -15, -39 + bob, 7, 8, p.armorDark, p.outline);

    /* ---------- 手臂 / 武器 ---------- */
    let fHand = { x: 13, y: -26 + bob };
    let bHand = { x: -12, y: -27 + bob };
    let cannonOut = 0;
    let shield = false;
    let bladeAng = -0.55;
    let bladeLen = 11;
    let bladeHot = false;

    const total = f.attackTotal || 0.3;
    const prog = (st === 'light' || st === 'heavy')
      ? Math.min(1, (f.stateTime || 0) / total) : 0;
    const out = prog <= 0.22 ? 0
      : prog <= 0.46 ? (prog - 0.22) / 0.24
      : prog <= 0.74 ? 1
      : Math.max(0, 1 - (prog - 0.74) / 0.26);

    if (st === 'light') {
      fHand = { x: 10 + out * 15, y: -32 + bob - out * 2 };
      bHand = { x: -13, y: -28 + bob };
      bladeLen = 18 + out * 5;
      bladeAng = -1.15 + out * 1.7;
      bladeHot = out > 0.15;
    } else if (st === 'heavy' && f.key === 'falcon') {
      fHand = { x: 14, y: -35 + bob };
      bHand = { x: -8, y: -30 + bob };
      cannonOut = out * 6;
    } else if (st === 'heavy' && f.key === 'tiger') {
      fHand = { x: 13 + out * 7, y: -29 + bob };
      bHand = { x: -13, y: -30 + bob };
      bladeLen = 22 + out * 6;
      bladeAng = -1.9 + out * 3.0;
      bladeHot = true;
    } else if (st === 'block') {
      fHand = { x: 10, y: -33 + bob };
      bHand = { x: 5, y: -29 + bob };
      shield = true;
    } else if (st === 'hurt') {
      fHand = { x: -3, y: -31 + bob };
      bHand = { x: -11, y: -25 + bob };
    } else if (st === 'victory') {
      fHand = { x: 11, y: -50 + bob };
      bHand = { x: -9, y: -47 + bob };
      bladeAng = -1.4;
    } else if (ko) {
      fHand = { x: -1, y: -28 + bob };
      bHand = { x: -12, y: -23 + bob };
    }

    drawArm(c, p, 9, -35 + bob, fHand.x, fHand.y, false);

    // 腕炮（苍隼）
    if (f.key === 'falcon') {
      const bx = fHand.x - 1;
      const by = fHand.y - 4;
      box(c, bx, by, 9 + cannonOut, 7, p.metalDark, p.outline);
      px(c, bx + 2, by + 1, 4, 2, p.armorLight);
      px(c, bx + 1, by + 5, 6, 2, p.metal);
      if (cannonOut > 3) {
        c.save();
        c.globalCompositeOperation = 'lighter';
        c.globalAlpha = 0.85;
        px(c, bx + 9 + cannonOut, by + 1, 7, 5, p.glow);
        c.globalAlpha = 1;
        px(c, bx + 12 + cannonOut, by + 2, 5, 3, '#ffffff');
        c.restore();
      }
    }

    // 光束刃（赤虎）
    if (f.key === 'tiger') {
      const ang = st === 'light' || st === 'heavy' || st === 'victory' ? bladeAng : -0.55;
      const tx = fHand.x + Math.cos(ang) * bladeLen;
      const ty = fHand.y + Math.sin(ang) * bladeLen;
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = bladeHot ? 0.5 : 0.3;
      limb(c, fHand.x, fHand.y, tx, ty, 7, p.glow);
      c.globalAlpha = 1;
      limb(c, fHand.x, fHand.y, tx, ty, 3, bladeHot ? '#fff6cf' : p.visor);
      c.restore();
      px(c, fHand.x - 3, fHand.y - 2, 6, 4, p.metalDark);
    }

    // 护盾力场
    if (shield) {
      const lowGuard = (f.guard || 0) < 32;
      const col = lowGuard ? '#ff8b6b' : p.glow;
      const a = 0.4 + 0.14 * Math.sin(time * 12 + seed);
      c.save();
      c.globalAlpha = a;
      px(c, 17, -41 + bob, 4, 27, col);
      px(c, 21, -37 + bob, 4, 20, col);
      px(c, 24, -31 + bob, 4, 10, col);
      c.globalAlpha = Math.min(1, a + 0.35);
      px(c, 17, -41 + bob, 4, 2, '#ffffff');
      px(c, 17, -16 + bob, 4, 2, '#ffffff');
      px(c, 21, -37 + bob, 4, 2, '#ffffff');
      c.restore();
    }

    c.restore();
  }

  return { PALETTES, drawMech, drawShadow, px, box, limb };
})();
