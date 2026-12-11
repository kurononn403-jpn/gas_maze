// ガスの「もくもく」描画
//  ① 濃度ベース：シミュレーションの濃度（壁の上は周りから染み出たもや）を補間する
//  ② うねり：風に沿って流れるノイズと、その場で湧き立つノイズを掛け合わせる
//  ③ 煙のかたまり：smoke.js
(function () {
  const GM = (window.GM = window.GM || {});

  const LIGHT = [236, 222, 112]; // 薄いガス
  const DARK = [150, 126, 38]; // 濃いガス

  GM.GasRenderer = class {
    constructor(gas) {
      const C = GM.CONFIG, R = C.RENDER;
      this.gas = gas;
      this.scale = GM.gasQualityScale || R.gasScale;
      this.canvas = document.createElement('canvas');
      this.ctx = this.canvas.getContext('2d');
      this.resize();
      this.noise = GM.makeNoise(4242);

      const N = gas.GW * gas.GH;
      this.haze = new Float32Array(N);
      this.buildWallDepth();
      this.buildFlow();
      this.update();
    }

    // 画面の大きさに合わせて描画用の画像を作り直す
    resize() {
      const C = GM.CONFIG;
      this.RW = Math.ceil(C.VIEW_W / this.scale) + 2;
      this.RH = Math.ceil(C.VIEW_H / this.scale) + 2;
      this.canvas.width = this.RW;
      this.canvas.height = this.RH;
      this.image = this.ctx.createImageData(this.RW, this.RH);
    }

    // 描画が重い端末では解像度を下げる（4px → 6px → 8px）
    adaptQuality(ms) {
      this.avgMs = this.avgMs === undefined ? ms : this.avgMs * 0.95 + ms * 0.05;
      this.frames = (this.frames || 0) + 1;
      if (this.frames > 90 && this.avgMs > 8 && this.scale < 8) {
        this.scale = this.scale === 4 ? 6 : 8;
        GM.gasQualityScale = this.scale; // 次の階層でも引き継ぐ
        this.frames = 0;
        this.avgMs = undefined;
        this.resize();
      }
    }

    // 壁セルが床から何セル離れているか（1 = 床に接している、2 = その奥、3 = それより奥）
    buildWallDepth() {
      const g = this.gas, GW = g.GW, GH = g.GH;
      const depth = (this.wallDepth = new Uint8Array(GW * GH));
      const near = (i, level) => {
        const x = i % GW, y = (i / GW) | 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy;
            if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
            const j = ny * GW + nx;
            if (level === 1 ? g.open[j] : depth[j] === level - 1) return true;
          }
        return false;
      };
      for (let level = 1; level <= 2; level++)
        for (let i = 0; i < depth.length; i++)
          if (!g.open[i] && !depth[i] && near(i, level)) depth[i] = level;
      for (let i = 0; i < depth.length; i++) if (!g.open[i] && !depth[i]) depth[i] = 3;
    }

    // 見た目用の流れ：風を px/秒 にして、ぼかして滑らかにする
    buildFlow() {
      const C = GM.CONFIG, R = C.RENDER, g = this.gas, GW = g.GW, GH = g.GH, N = GW * GH;
      let fx = new Float32Array(N), fy = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        fx[i] = g.windX[i] * g.cellPx * R.flowScale;
        fy[i] = g.windY[i] * g.cellPx * R.flowScale;
      }
      for (let pass = 0; pass < 4; pass++) {
        const nx = new Float32Array(N), ny = new Float32Array(N);
        for (let y = 1; y < GH - 1; y++)
          for (let x = 1; x < GW - 1; x++) {
            const i = y * GW + x;
            nx[i] = (fx[i] * 2 + fx[i - 1] + fx[i + 1] + fx[i - GW] + fx[i + GW]) / 6;
            ny[i] = (fy[i] * 2 + fy[i - 1] + fy[i + 1] + fy[i - GW] + fy[i + GW]) / 6;
          }
        fx = nx;
        fy = ny;
      }
      for (let i = 0; i < N; i++) {
        const m = Math.hypot(fx[i], fy[i]);
        if (m > R.flowMax) { fx[i] *= R.flowMax / m; fy[i] *= R.flowMax / m; }
      }
      this.flowX = fx;
      this.flowY = fy;
    }

    // シミュレーションが進むたびに呼ぶ：壁の上のもやを周りの床から求める
    update() {
      const R = GM.CONFIG.RENDER, g = this.gas, GW = g.GW, GH = g.GH;
      const c = g.c, haze = this.haze, depth = this.wallDepth, open = g.open;
      for (let i = 0; i < haze.length; i++) haze[i] = open[i] ? c[i] : 0;
      for (let level = 1; level <= 2; level++) {
        const factor = level === 1 ? R.wallHaze : R.wallHazeInner;
        for (let y = 1; y < GH - 1; y++)
          for (let x = 1; x < GW - 1; x++) {
            const i = y * GW + x;
            if (depth[i] !== level) continue;
            let sum = 0, n = 0;
            for (let dy = -1; dy <= 1; dy++)
              for (let dx = -1; dx <= 1; dx++) {
                const j = i + dy * GW + dx;
                if (level === 1 ? open[j] : depth[j] === 1) { sum += haze[j]; n++; }
              }
            haze[i] = n ? (sum / n) * factor : 0;
          }
      }
    }

    // 画面に描く。cam は左上のワールド座標、light はランタン（ガスが光を受けて明るくなる）
    draw(ctx, cam, t, light) {
      const R = GM.CONFIG.RENDER, g = this.gas;
      const startTime = performance.now();
      if (this.RW !== Math.ceil(GM.CONFIG.VIEW_W / this.scale) + 2 || this.RH !== Math.ceil(GM.CONFIG.VIEW_H / this.scale) + 2) this.resize();
      const s = this.scale, RW = this.RW, RH = this.RH;
      const ox = Math.floor(cam.x / s) * s, oy = Math.floor(cam.y / s) * s;
      const data = this.image.data, haze = this.haze, GW = g.GW, GH = g.GH, cp = g.cellPx;
      const flowX = this.flowX, flowY = this.flowY, n = this.noise;

      const T = R.flowPeriod;
      const ph1 = (t / T) % 1, ph2 = (ph1 + 0.5) % 1;
      const w1 = 1 - Math.abs(2 * ph1 - 1);
      const o1 = ph1 * T, o2 = ph2 * T;
      const f1 = 1 / 54, f2 = 1 / 22;

      // ランタンの光（遮蔽はあとで暗闇の層が処理するので、ここでは距離と角度だけ）
      const lx = light ? light.x : 0, ly = light ? light.y : 0;
      const amb = light ? light.ambient : 1, len = light ? light.length : 1;
      const ax = light ? Math.cos(light.aim) : 1, ay = light ? Math.sin(light.aim) : 0;
      const cosHalf = light ? Math.cos(light.half) : 1;

      let p = 0;
      for (let py = 0; py < RH; py++) {
        const wy = oy + (py + 0.5) * s;
        const gyf = wy / cp - 0.5;
        const gy0 = Math.floor(gyf), fy = gyf - gy0;
        const inY = gy0 >= 0 && gy0 < GH - 1;
        for (let px = 0; px < RW; px++, p += 4) {
          const wx = ox + (px + 0.5) * s;
          const gxf = wx / cp - 0.5;
          const gx0 = Math.floor(gxf), fx = gxf - gx0;
          if (!inY || gx0 < 0 || gx0 >= GW - 1) { data[p + 3] = 0; continue; }
          const i0 = gy0 * GW + gx0;
          const d =
            (haze[i0] * (1 - fx) + haze[i0 + 1] * fx) * (1 - fy) +
            (haze[i0 + GW] * (1 - fx) + haze[i0 + GW + 1] * fx) * fy;
          if (d < 0.008) { data[p + 3] = 0; continue; }

          // ② うねり
          const ci = (fy < 0.5 ? i0 : i0 + GW) + (fx < 0.5 ? 0 : 1);
          const vx = flowX[ci], vy = flowY[ci];
          const wxw = wx + (n(wx * 0.009, wy * 0.009 + t * 0.03) - 0.5) * 64;
          const wyw = wy + (n(wx * 0.009 + 31.7, wy * 0.009 - t * 0.03) - 0.5) * 64;
          const a1 =
            n((wxw - vx * o1) * f1, (wyw - vy * o1) * f1) * 0.65 +
            n((wxw - vx * o1) * f2 + 50, (wyw - vy * o1) * f2) * 0.35;
          const a2 =
            n((wxw - vx * o2) * f1 + 17.3, (wyw - vy * o2) * f1 + 9.1) * 0.65 +
            n((wxw - vx * o2) * f2 + 71, (wyw - vy * o2) * f2 + 23) * 0.35;
          const boil = n(wx * 0.06 + t * 0.35, wy * 0.06 - t * 0.27);
          const sw = (a1 * w1 + a2 * (1 - w1)) * 0.78 + boil * 0.22; // おおよそ 0.2〜0.8

          const dd = d > 0.87 ? 1 : d * 1.15;
          let alpha = Math.pow(dd, 0.85) * (0.3 + 1.45 * (sw - 0.3));
          if (alpha > 0.94) alpha = 0.94;
          else if (alpha < 0) alpha = 0;

          // 光を受けた部分は明るく滲む
          let lit = 0;
          if (light) {
            const dx = wx - lx, dy = wy - ly;
            const dist = Math.sqrt(dx * dx + dy * dy) + 1e-3;
            const ia = 1 - dist / amb;
            const dot = (dx * ax + dy * ay) / dist;
            const cone = (dot - cosHalf) / (1 - cosHalf);
            const ic = cone > 0 ? (1 - dist / len) * Math.min(1, cone * 2.5) : 0;
            lit = Math.max(ia, ic, 0);
          }
          const shade = (sw - 0.5) * 90; // 盛り上がった所は明るく、谷は暗く
          const k = dd;
          data[p] = LIGHT[0] + (DARK[0] - LIGHT[0]) * k + shade + lit * 30;
          data[p + 1] = LIGHT[1] + (DARK[1] - LIGHT[1]) * k + shade * 0.9 + lit * 26;
          data[p + 2] = LIGHT[2] + (DARK[2] - LIGHT[2]) * k + shade * 0.5 + lit * 4;
          data[p + 3] = 255 * Math.min(0.96, alpha * (1 + lit * 0.25));
        }
      }
      this.ctx.putImageData(this.image, 0, 0);
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.canvas, ox - cam.x, oy - cam.y, RW * s, RH * s);
      ctx.restore();
      this.adaptQuality(performance.now() - startTime);
    }
  };
})();
