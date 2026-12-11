// 煙のかたまり：濃い場所や発生源から、ぽこぽこ膨らみながら流れていく
(function () {
  const GM = (window.GM = window.GM || {});

  // ふくらんだ煙の形の画像を作る
  function makePuff(rgb, seed) {
    const size = 96, c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    const rng = GM.makeRng(seed);
    const [r, g, b] = rgb;
    for (let k = 0; k < 9; k++) {
      const a = rng() * Math.PI * 2, dist = rng() * size * 0.17;
      const x = size / 2 + Math.cos(a) * dist, y = size / 2 + Math.sin(a) * dist;
      const rad = size * rng.range(0.18, 0.32);
      const grad = ctx.createRadialGradient(x, y, 0, x, y, rad);
      grad.addColorStop(0, `rgba(${r},${g},${b},0.45)`);
      grad.addColorStop(0.6, `rgba(${r},${g},${b},0.18)`);
      grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    return c;
  }

  GM.Smoke = class {
    constructor(gas, renderer, rng) {
      this.gas = gas;
      this.renderer = renderer;
      this.rng = rng;
      this.particles = [];
      this.budget = 0;
      this.sprites = [
        makePuff([240, 228, 130], 11),
        makePuff([214, 192, 84], 22),
        makePuff([170, 146, 52], 33),
      ];
    }

    spawn(x, y, conc, opts) {
      const R = GM.CONFIG.RENDER;
      if (this.particles.length >= R.puffMax) return;
      const rng = this.rng;
      const o = opts || {};
      this.particles.push({
        x, y,
        vx: (o.vx || 0) + rng.range(-6, 6),
        vy: (o.vy || 0) + rng.range(-6, 6),
        r0: o.r0 || rng.range(6, 12),
        grow: o.grow || rng.range(4, 9),
        age: 0,
        life: o.life || rng.range(3, 6),
        alpha: Math.min(0.75, 0.25 + conc * 0.5) * (o.alphaScale || 1),
        rot: rng() * Math.PI * 2,
        spin: rng.range(-0.4, 0.4),
        sprite: conc > 0.75 ? 2 : conc > 0.4 ? 1 : 0,
      });
    }

    flowAt(x, y) {
      const g = this.gas, gx = Math.floor(x / g.cellPx), gy = Math.floor(y / g.cellPx);
      if (gx < 0 || gy < 0 || gx >= g.GW || gy >= g.GH) return [0, 0];
      const i = gy * g.GW + gx;
      return [this.renderer.flowX[i], this.renderer.flowY[i]];
    }

    update(dt, view) {
      const R = GM.CONFIG.RENDER, T = GM.CONFIG.TILE, g = this.gas, rng = this.rng, maze = g.maze;
      const margin = 80;

      // 濃い場所から自然に湧く
      this.budget += dt * R.puffRate;
      while (this.budget >= 1) {
        this.budget -= 1;
        const x = view.x - margin + rng() * (view.w + margin * 2);
        const y = view.y - margin + rng() * (view.h + margin * 2);
        if (maze.isWall(Math.floor(x / T), Math.floor(y / T))) continue;
        const c = g.sample(x, y);
        if (c > 0.25 && rng() < c * 0.9) this.spawn(x, y, c);
      }

      // 発生源から立ち上る
      for (const s of g.sources) {
        const sx = (s.tx + 0.5) * T, sy = (s.ty + 0.5) * T;
        if (sx < view.x - 200 || sy < view.y - 200 || sx > view.x + view.w + 200 || sy > view.y + view.h + 200) continue;
        let rate = s.burst ? 1.5 : 4;
        if (s.state === 'warn') rate = 8;
        if (s.state === 'burst') rate = 45;
        if (rng() < rate * dt) {
          const a = rng() * Math.PI * 2;
          const speed = s.state === 'burst' ? rng.range(40, 90) : rng.range(4, 14);
          this.spawn(sx + Math.cos(a) * 6, sy + Math.sin(a) * 6, 0.9, {
            vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
            r0: s.state === 'burst' ? rng.range(10, 18) : rng.range(5, 9),
            grow: s.state === 'burst' ? rng.range(10, 18) : rng.range(5, 10),
            alphaScale: s.state === 'burst' ? 1 : 0.55,
          });
        }
      }

      // 動かす
      const ps = this.particles;
      for (let k = ps.length - 1; k >= 0; k--) {
        const p = ps[k];
        p.age += dt;
        if (p.age >= p.life) { ps[k] = ps[ps.length - 1]; ps.pop(); continue; }
        const [fx, fy] = this.flowAt(p.x, p.y);
        const ease = 1 - Math.exp(-dt * 0.9);
        p.vx += (fx - p.vx) * ease;
        p.vy += (fy - p.vy) * ease;
        const nx = p.x + p.vx * dt, ny = p.y + p.vy * dt;
        if (maze.isWall(Math.floor(nx / T), Math.floor(ny / T))) {
          // 壁にぶつかったら跳ね返り、早めに消える
          p.vx *= -0.4;
          p.vy *= -0.4;
          p.life = Math.min(p.life, p.age + 0.6);
        } else {
          p.x = nx;
          p.y = ny;
        }
        p.rot += p.spin * dt;
      }
    }

    draw(ctx, view) {
      for (const p of this.particles) {
        const r = p.r0 + p.grow * p.age;
        if (p.x + r < view.x || p.y + r < view.y || p.x - r > view.x + view.w || p.y - r > view.y + view.h) continue;
        const t = p.age / p.life;
        // ふわっと現れて、ゆっくり薄れていく
        const fade = t < 0.3 ? t / 0.3 : 1 - (t - 0.3) / 0.7;
        ctx.globalAlpha = Math.max(0, Math.min(1, p.alpha * fade));
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.drawImage(this.sprites[p.sprite], -r, -r, r * 2, r * 2);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    }
  };
})();
