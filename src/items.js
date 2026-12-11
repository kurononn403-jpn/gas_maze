// アイテム：配置・拾う・使う・描く（docs/DESIGN.md 7章）
(function () {
  const GM = (window.GM = window.GM || {});

  GM.ITEM_DEFS = {
    mask: { name: 'ガスマスク', short: 'マスク' },
    oxygen: { name: '酸素缶', short: '酸素' },
    salts: { name: '気付け薬', short: '気付け' },
    fuel: { name: 'ランタン燃料', short: '燃料' },
    chalk: { name: 'チョーク', short: 'チョーク' },
  };

  // アイテムの絵（中心 0,0、大きさ s）
  GM.drawItemIcon = function (ctx, kind, s) {
    ctx.save();
    ctx.lineWidth = Math.max(1, s * 0.09);
    ctx.strokeStyle = '#1a140e';
    if (kind === 'mask') {
      ctx.fillStyle = '#6f7d5e';
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 0.5, s * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#b8d0d8';
      for (const dx of [-0.2, 0.2]) {
        ctx.beginPath();
        ctx.arc(dx * s, -s * 0.08, s * 0.13, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = '#3c4434';
      ctx.beginPath();
      ctx.arc(0, s * 0.24, s * 0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (kind === 'oxygen') {
      ctx.fillStyle = '#5aa2d8';
      ctx.beginPath();
      ctx.roundRect(-s * 0.2, -s * 0.38, s * 0.4, s * 0.8, s * 0.16);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#d8e4ea';
      ctx.fillRect(-s * 0.08, -s * 0.52, s * 0.16, s * 0.16);
      ctx.strokeRect(-s * 0.08, -s * 0.52, s * 0.16, s * 0.16);
      ctx.fillStyle = '#e8f4ff';
      ctx.font = `bold ${Math.round(s * 0.26)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('O₂', 0, 0.04 * s);
    } else if (kind === 'salts') {
      ctx.fillStyle = '#c86060';
      ctx.beginPath();
      ctx.roundRect(-s * 0.24, -s * 0.18, s * 0.48, s * 0.56, s * 0.12);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#e8dcc8';
      ctx.fillRect(-s * 0.12, -s * 0.42, s * 0.24, s * 0.24);
      ctx.strokeRect(-s * 0.12, -s * 0.42, s * 0.24, s * 0.24);
      ctx.fillStyle = '#fff';
      ctx.fillRect(-s * 0.04, -s * 0.02, s * 0.08, s * 0.28);
      ctx.fillRect(-s * 0.14, s * 0.08, s * 0.28, s * 0.08);
    } else if (kind === 'fuel') {
      ctx.fillStyle = '#d98a36';
      ctx.beginPath();
      ctx.moveTo(-s * 0.3, -s * 0.3);
      ctx.lineTo(s * 0.18, -s * 0.3);
      ctx.lineTo(s * 0.3, -s * 0.16);
      ctx.lineTo(s * 0.3, s * 0.4);
      ctx.lineTo(-s * 0.3, s * 0.4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#5a3a1a';
      ctx.fillRect(-s * 0.22, -s * 0.46, s * 0.16, s * 0.16);
      ctx.fillStyle = '#ffd890';
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.08);
      ctx.quadraticCurveTo(s * 0.14, s * 0.12, 0, s * 0.24);
      ctx.quadraticCurveTo(-s * 0.14, s * 0.12, 0, -s * 0.08);
      ctx.fill();
    } else if (kind === 'chalk') {
      ctx.rotate(-0.6);
      ctx.fillStyle = '#ece8dc';
      ctx.beginPath();
      ctx.roundRect(-s * 0.42, -s * 0.11, s * 0.84, s * 0.22, s * 0.08);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#b8b2a2';
      ctx.fillRect(s * 0.22, -s * 0.11, s * 0.2, s * 0.22);
    }
    ctx.restore();
  };

  GM.placeItems = function (maze, floorCfg, rng) {
    const I = GM.CONFIG.ITEMS, T = GM.CONFIG.TILE;
    const cands = [];
    for (let ty = 1; ty < maze.h - 1; ty++)
      for (let tx = 1; tx < maze.w - 1; tx++) {
        if (maze.isWall(tx, ty)) continue;
        if (Math.hypot(tx - maze.start.x, ty - maze.start.y) < 5) continue;
        if (tx === maze.exit.x && ty === maze.exit.y) continue;
        if (maze.collapse && tx === maze.collapse.x && ty === maze.collapse.y) continue;
        cands.push([tx, ty]);
      }
    const kinds = Object.keys(I.weights);
    const pick = () => {
      let r = rng() * kinds.reduce((a, k) => a + I.weights[k], 0);
      for (const k of kinds) { r -= I.weights[k]; if (r <= 0) return k; }
      return kinds[0];
    };
    const items = [];
    const count = floorCfg.items || 6;
    for (let n = 0; n < count && cands.length; n++) {
      // 燃料は各階層に必ず1つ置く
      const kind = n === 0 ? 'fuel' : pick();
      let spot = null;
      for (let tries = 0; tries < 30 && cands.length; tries++) {
        const k = (rng() * cands.length) | 0;
        const [tx, ty] = cands[k];
        if (items.some((it) => Math.hypot(it.tx - tx, it.ty - ty) < 6)) continue;
        spot = cands.splice(k, 1)[0];
        break;
      }
      if (!spot) continue;
      items.push({
        kind, tx: spot[0], ty: spot[1],
        x: (spot[0] + 0.5) * T + rng.range(-6, 6), y: (spot[1] + 0.5) * T + rng.range(-6, 6),
        taken: false, phase: rng() * 10,
      });
    }
    return items;
  };

  // 持ち物（4枠）。同じ種類は重ねて持てる
  GM.Inventory = class {
    constructor() {
      this.slots = new Array(GM.CONFIG.ITEMS.slots).fill(null);
      this.maskOn = false;
    }

    add(kind) {
      const I = GM.CONFIG.ITEMS;
      const amount = kind === 'chalk' ? I.chalkPerPickup : 1;
      const max = kind === 'chalk' ? I.chalkMax : I.maxStack;
      const slot = this.slots.find((s) => s && s.kind === kind);
      if (slot) {
        if (slot.count >= max) return false;
        slot.count = Math.min(max, slot.count + amount);
        return true;
      }
      const free = this.slots.indexOf(null);
      if (free < 0) return false;
      this.slots[free] = { kind, count: amount, dur: kind === 'mask' ? 100 : 0 };
      return true;
    }

    find(kind) {
      return this.slots.findIndex((s) => s && s.kind === kind);
    }

    consume(i) {
      const s = this.slots[i];
      s.count--;
      if (s.count <= 0) {
        if (s.kind === 'mask') this.maskOn = false;
        this.slots[i] = null;
      }
    }

    // 使う。結果のメッセージを返す（使えなかったときは null 以外の理由）
    use(i, game) {
      const I = GM.CONFIG.ITEMS;
      const s = this.slots[i];
      if (!s) return null;
      const { body, lantern, player } = game;
      switch (s.kind) {
        case 'mask':
          this.maskOn = !this.maskOn;
          return { text: this.maskOn ? 'マスクを着けた' : 'マスクを外した', color: '#cfe0b0' };
        case 'oxygen':
          if (body.state === 'faint') return null;
          body.useOxygen(I.oxygenTime);
          this.consume(i);
          return { text: 'シューッ（酸素）', color: '#bfe2ff' };
        case 'salts':
          if (body.lung < 1) return { text: '今は必要ない', color: '#bbb' };
          body.lung = Math.max(0, body.lung - I.saltsLung);
          body.hr = Math.max(GM.CONFIG.BODY.restHr, body.hr - I.saltsHr);
          body.gaspBoost = 0;
          this.consume(i);
          return { text: '気付け薬を嗅いだ', color: '#ffb0a0' };
        case 'fuel':
          if (lantern.fuel > GM.CONFIG.LIGHT.fuelMax * 0.9) return { text: '燃料はまだ十分', color: '#bbb' };
          lantern.fuel = Math.min(GM.CONFIG.LIGHT.fuelMax, lantern.fuel + I.fuelAmount);
          this.consume(i);
          return { text: '燃料を足した', color: '#ffd090' };
        case 'chalk':
          game.marks.push({ x: player.x, y: player.y, angle: lantern.aim });
          this.consume(i);
          return { text: '印をつけた', color: '#eee' };
      }
      return null;
    }

    // マスクの消耗（ガスの中で減る）。壊れたらメッセージを返す
    wearMask(dt, conc) {
      if (!this.maskOn) return null;
      const i = this.find('mask');
      if (i < 0) { this.maskOn = false; return null; }
      const s = this.slots[i];
      s.dur -= conc * GM.CONFIG.ITEMS.maskWear * dt;
      if (s.dur <= 0) {
        this.consume(i);
        if (this.slots[i]) this.slots[i].dur = 100;
        this.maskOn = !!this.slots[i];
        return { text: 'マスクが壊れた', color: '#ff9a7a' };
      }
      return null;
    }

    maskDurability() {
      const i = this.find('mask');
      return i >= 0 ? this.slots[i].dur : 0;
    }
  };

  // 床に落ちているアイテム（暗闇の前に描く）
  GM.drawItems = function (ctx, items, view, t) {
    for (const it of items) {
      if (it.taken) continue;
      if (it.x < view.x - 30 || it.y < view.y - 30 || it.x > view.x + view.w + 30 || it.y > view.y + view.h + 30) continue;
      ctx.save();
      ctx.translate(it.x, it.y + Math.sin(t * 2 + it.phase) * 1.5);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.ellipse(0, 9, 10, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      GM.drawItemIcon(ctx, it.kind, 20);
      ctx.restore();
    }
  };

  // 暗闇の中でもときどき光ってみえる（見つけやすくするため、暗闇の後に描く）
  GM.drawItemGlints = function (ctx, items, view, t) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const it of items) {
      if (it.taken) continue;
      if (it.x < view.x || it.y < view.y || it.x > view.x + view.w || it.y > view.y + view.h) continue;
      const k = Math.max(0, Math.sin(t * 1.9 + it.phase * 3));
      const a = Math.pow(k, 8) * 0.8;
      if (a < 0.02) continue;
      const x = it.x + 5, y = it.y - 6, r = 6 + a * 4;
      ctx.strokeStyle = `rgba(255,240,190,${a})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x - r, y); ctx.lineTo(x + r, y);
      ctx.moveTo(x, y - r); ctx.lineTo(x, y + r);
      ctx.stroke();
    }
    ctx.restore();
  };

  // チョークの印：向いていた方向への矢印
  GM.drawMarks = function (ctx, marks) {
    ctx.save();
    ctx.strokeStyle = 'rgba(236,232,220,0.8)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    for (const m of marks) {
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.rotate(m.angle);
      ctx.beginPath();
      ctx.moveTo(-10, 0); ctx.lineTo(10, 0);
      ctx.moveTo(4, -6); ctx.lineTo(10, 0); ctx.lineTo(4, 6);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  };
})();
