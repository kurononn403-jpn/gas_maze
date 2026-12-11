// 視界：ランタン（周りの光＋向いた方向への光）と暗闇
// 光は壁で遮られ、濃いガスの中では届く距離が短くなる
(function () {
  const GM = (window.GM = window.GM || {});

  const angDiff = (a, b) => {
    let d = a - b;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  };

  GM.Lantern = class {
    constructor() {
      const L = GM.CONFIG.LIGHT;
      this.fuel = L.fuelMax;
      this.aim = 0;
      this.lightScale = 1; // M3 で肺ゲージに応じて小さくする
      this.time = 0;
      this.x = 0;
      this.y = 0;
    }

    update(dt, player, input, cam) {
      const L = GM.CONFIG.LIGHT;
      this.time += dt;
      // 最近マウスを動かしていればマウスの方向、そうでなければ進む方向へ向ける
      let target;
      if (performance.now() - input.mouse.movedAt < 2500) {
        target = Math.atan2(input.mouse.y + cam.y - player.y, input.mouse.x + cam.x - player.x);
      } else {
        target = Math.atan2(player.facing.y, player.facing.x);
      }
      this.aim += angDiff(target, this.aim) * (1 - Math.exp(-dt * 12));
      this.fuel = Math.max(0, this.fuel - L.fuelDrain * dt);
      this.x = player.x + Math.cos(this.aim) * 4;
      this.y = player.y + Math.sin(this.aim) * 4;
    }

    // 現在の光の大きさ（燃料・ゆらぎ・体調を反映）
    params() {
      const L = GM.CONFIG.LIGHT;
      const fuelK = this.fuel > 0 ? 1 : L.lowFuelScale;
      const t = this.time;
      const flicker = 1 + 0.025 * Math.sin(t * 13.1) + 0.02 * Math.sin(t * 7.3 + 1.3) + (this.fuel < 15 ? 0.06 * Math.sin(t * 31) : 0);
      const k = fuelK * flicker * this.lightScale;
      return {
        x: this.x, y: this.y, aim: this.aim, half: L.coneHalf,
        ambient: L.ambient * k, length: L.coneLength * k,
      };
    }
  };

  // 光線を飛ばして、光の届く範囲の多角形を作る
  // lengthFn(角度) がその方向の最大距離
  GM.castLight = function (maze, gas, ox, oy, a0, a1, rays, lengthFn) {
    const L = GM.CONFIG.LIGHT, T = GM.CONFIG.TILE;
    const pts = [];
    const step = 6, bleed = 6;
    for (let r = 0; r <= rays; r++) {
      const a = a0 + ((a1 - a0) * r) / rays;
      const max = lengthFn(a);
      const dx = Math.cos(a), dy = Math.sin(a);
      let dist = 0, tau = 0;
      while (dist < max) {
        const nd = Math.min(max, dist + step);
        const x = ox + dx * nd, y = oy + dy * nd;
        if (maze.isWall(Math.floor(x / T), Math.floor(y / T))) {
          // 壁の表面の位置を二分探索で求め、縁がギザギザにならないようにする
          let lo = dist, hi = nd;
          for (let k = 0; k < 5; k++) {
            const mid = (lo + hi) / 2;
            if (maze.isWall(Math.floor((ox + dx * mid) / T), Math.floor((oy + dy * mid) / T))) hi = mid;
            else lo = mid;
          }
          dist = Math.min(max, hi + bleed); // 壁の表面も少し照らす
          break;
        }
        tau += gas.sample(x, y) * L.gasAbsorb * (nd - dist);
        dist = nd;
        if (tau >= L.tauMax) break;
      }
      pts.push(ox + dx * dist, oy + dy * dist);
    }
    return pts;
  };

  GM.LightLayer = class {
    constructor() {
      const C = GM.CONFIG;
      this.res = 0.5; // 半分の解像度で描いて拡大する（縁がやわらかくなる）
      this.canvas = document.createElement('canvas');
      this.canvas.width = Math.ceil(C.VIEW_W * this.res);
      this.canvas.height = Math.ceil(C.VIEW_H * this.res);
      this.ctx = this.canvas.getContext('2d');
    }

    // 多角形を、中心から外へ薄くなるグラデーションで「くり抜く」
    cut(pts, cx, cy, radius, cam, strength, closeAtCenter) {
      const ctx = this.ctx, s = this.res;
      const x = (cx - cam.x) * s, y = (cy - cam.y) * s;
      const grad = ctx.createRadialGradient(x, y, 0, x, y, Math.max(1, radius * s));
      grad.addColorStop(0, `rgba(0,0,0,${strength})`);
      grad.addColorStop(0.55, `rgba(0,0,0,${strength * 0.8})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      if (closeAtCenter) ctx.moveTo(x, y);
      for (let i = 0; i < pts.length; i += 2) {
        const px = (pts[i] - cam.x) * s, py = (pts[i + 1] - cam.y) * s;
        if (i === 0 && !closeAtCenter) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    }

    render(ctx, cam, maze, gas, lantern, enabled) {
      const C = GM.CONFIG, L = C.LIGHT;
      const lw = Math.ceil(C.VIEW_W * this.res), lh = Math.ceil(C.VIEW_H * this.res);
      if (this.canvas.width !== lw || this.canvas.height !== lh) {
        this.canvas.width = lw;
        this.canvas.height = lh;
      }
      const lc = this.ctx;
      lc.globalCompositeOperation = 'source-over';
      lc.clearRect(0, 0, this.canvas.width, this.canvas.height);
      lc.fillStyle = `rgba(3,2,2,${enabled ? L.darkness : 0})`;
      lc.fillRect(0, 0, this.canvas.width, this.canvas.height);
      lc.globalCompositeOperation = 'destination-out';

      const lp = lantern.params();
      this.lastParams = lp;

      // 周りの光
      const amb = GM.castLight(maze, gas, lp.x, lp.y, -Math.PI, Math.PI, 120, () => lp.ambient);
      this.cut(amb, lp.x, lp.y, lp.ambient, cam, 1, false);

      // ランタンの光：外側に薄い光を広めに、内側に強い光
      const coneLen = (a, widen) => {
        const d = Math.abs(angDiff(a, lp.aim)) / (lp.half * widen);
        return d >= 1 ? lp.ambient * 0.6 : lp.length * Math.sqrt(1 - d * d);
      };
      const wide = GM.castLight(maze, gas, lp.x, lp.y, lp.aim - lp.half * 1.35, lp.aim + lp.half * 1.35, 80, (a) => coneLen(a, 1.35));
      this.cut(wide, lp.x, lp.y, lp.length, cam, 0.6, true);
      const cone = GM.castLight(maze, gas, lp.x, lp.y, lp.aim - lp.half, lp.aim + lp.half, 80, (a) => coneLen(a, 1));
      this.cut(cone, lp.x, lp.y, lp.length, cam, 0.9, true);

      // 出口から差し込む光
      const ex = (maze.exit.x + 0.5) * C.TILE, ey = (maze.exit.y + 0.5) * C.TILE, er = L.exitRadius;
      if (ex > cam.x - er && ey > cam.y - er && ex < cam.x + C.VIEW_W + er && ey < cam.y + C.VIEW_H + er) {
        const pts = GM.castLight(maze, gas, ex, ey, -Math.PI, Math.PI, 90, () => er);
        this.cut(pts, ex, ey, er, cam, 0.85, false);
      }
      // 安全地帯の天井から差し込む光
      for (const z of maze.safeZones) {
        const zx = (z.x + 0.5) * C.TILE, zy = (z.y + 0.5) * C.TILE, zr = L.safeRadius;
        if (zx < cam.x - zr || zy < cam.y - zr || zx > cam.x + C.VIEW_W + zr || zy > cam.y + C.VIEW_H + zr) continue;
        const pts = GM.castLight(maze, gas, zx, zy, -Math.PI, Math.PI, 72, () => zr);
        this.cut(pts, zx, zy, zr * (z.used ? 0.75 : 1), cam, z.used ? 0.55 : 0.9, false);
      }
      this.lightPolys = [amb, wide];
      this.lightOrigin = { x: lp.x, y: lp.y };

      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.canvas, 0, 0, C.VIEW_W, C.VIEW_H);
      ctx.restore();
    }

    // ランタンのあたたかい色味（暗闇を描く前に、加算で重ねる）
    drawGlow(ctx, lantern) {
      const lp = lantern.params();
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(lp.x, lp.y, 0, lp.x, lp.y, lp.ambient * 1.4);
      g.addColorStop(0, 'rgba(255,190,110,0.16)');
      g.addColorStop(1, 'rgba(255,190,110,0)');
      ctx.fillStyle = g;
      ctx.fillRect(lp.x - lp.ambient * 1.5, lp.y - lp.ambient * 1.5, lp.ambient * 3, lp.ambient * 3);
      ctx.restore();
    }
  };
})();
