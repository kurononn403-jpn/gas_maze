// ガスのシミュレーション：拡散・風による流れ・発生源・減衰
(function () {
  const GM = (window.GM = window.GM || {});

  class GasField {
    constructor(maze, floorCfg, rng, noise) {
      const C = GM.CONFIG, G = C.GAS;
      const SUB = C.SUB;
      this.maze = maze;
      this.SUB = SUB;
      this.cellPx = C.TILE / SUB;
      const GW = (this.GW = maze.w * SUB);
      const GH = (this.GH = maze.h * SUB);
      const N = GW * GH;
      this.dt = 1 / C.SIM_HZ;
      this.time = 0;

      this.open = new Uint8Array(N);
      this.c = new Float32Array(N);
      this.n = new Float32Array(N);
      this.wgt = new Float32Array(N); // 高さによる重み（高い所ほど大きく、ガスが逃げる）
      this.windX = new Float32Array(N);
      this.windY = new Float32Array(N);
      this.keep = new Float32Array(N); // 1ステップ後に残る割合（減衰）

      for (let gy = 0; gy < GH; gy++) {
        for (let gx = 0; gx < GW; gx++) {
          const i = gy * GW + gx;
          const tx = (gx / SUB) | 0, ty = (gy / SUB) | 0;
          this.open[i] = maze.isWall(tx, ty) ? 0 : 1;
          // 高さはタイル中心の値を補間して滑らかにする
          const h = this.heightAt((gx + 0.5) / SUB - 0.5, (gy + 0.5) / SUB - 0.5);
          this.wgt[i] = Math.exp(G.heightBeta * h);
        }
      }
      // 拡散の安定条件に合わせて重みを正規化する（最大 1.3）
      let maxW = 0;
      for (let i = 0; i < N; i++) if (this.open[i] && this.wgt[i] > maxW) maxW = this.wgt[i];
      for (let i = 0; i < N; i++) this.wgt[i] *= 1.3 / maxW;

      this.buildWind();
      this.buildDecay();
      this.placeSources(floorCfg, rng);
      this.initialFill(floorCfg, noise);
    }

    heightAt(tx, ty) {
      const m = this.maze;
      const x0 = Math.max(0, Math.min(m.w - 1, Math.floor(tx)));
      const y0 = Math.max(0, Math.min(m.h - 1, Math.floor(ty)));
      const x1 = Math.min(m.w - 1, x0 + 1), y1 = Math.min(m.h - 1, y0 + 1);
      const fx = Math.max(0, Math.min(1, tx - x0)), fy = Math.max(0, Math.min(1, ty - y0));
      const H = m.height, w = m.w;
      const a = H[y0 * w + x0], b = H[y0 * w + x1], c = H[y1 * w + x0], d = H[y1 * w + x1];
      return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
    }

    // 出口からの距離（セル単位）を求め、その傾きに沿って出口向きの風を作る
    buildWind() {
      const G = GM.CONFIG.GAS, SUB = this.SUB, GW = this.GW, GH = this.GH;
      const N = GW * GH;
      const dist = new Int32Array(N).fill(-1);
      const queue = new Int32Array(N);
      let head = 0, tail = 0;
      const ex = this.maze.exit;
      for (let y = 0; y < SUB; y++)
        for (let x = 0; x < SUB; x++) {
          const i = (ex.y * SUB + y) * GW + ex.x * SUB + x;
          dist[i] = 0;
          queue[tail++] = i;
        }
      while (head < tail) {
        const i = queue[head++];
        for (const j of [i + 1, i - 1, i + GW, i - GW]) {
          if (j < 0 || j >= N || !this.open[j] || dist[j] >= 0) continue;
          dist[j] = dist[i] + 1;
          queue[tail++] = j;
        }
      }
      this.distExit = dist;
      const range = G.windRange * SUB;
      for (let i = 0; i < N; i++) {
        if (!this.open[i] || dist[i] <= 0) continue;
        // 距離が小さくなる方向（開いている隣のセルだけを見る）
        const d = dist[i];
        const dl = this.open[i - 1] ? dist[i - 1] : d;
        const dr = this.open[i + 1] ? dist[i + 1] : d;
        const du = this.open[i - GW] ? dist[i - GW] : d;
        const dd = this.open[i + GW] ? dist[i + GW] : d;
        let gx = dl - dr, gy = du - dd;
        const len = Math.hypot(gx, gy);
        if (len === 0) continue;
        gx /= len;
        gy /= len;
        const t = Math.max(0, 1 - d / range);
        const speed = G.windBase + G.windExit * t * t;
        this.windX[i] = gx * speed;
        this.windY[i] = gy * speed;
      }
    }

    buildDecay() {
      const G = GM.CONFIG.GAS, SUB = this.SUB, GW = this.GW;
      const ex = (this.maze.exit.x + 0.5) * SUB, ey = (this.maze.exit.y + 0.5) * SUB;
      const r = G.exitRadius * SUB;
      for (let i = 0; i < this.keep.length; i++) {
        const gx = (i % GW) + 0.5, gy = ((i / GW) | 0) + 0.5;
        const d = Math.hypot(gx - ex, gy - ey);
        const near = Math.max(0, 1 - d / r);
        let rate = G.decay + G.exitDecay * near;
        // 安全地帯：天井の穴からガスが抜けていく
        const tx = Math.floor(gx / SUB), ty = Math.floor(gy / SUB);
        if (this.maze.isSafe(tx, ty)) rate += 10;
        this.keep[i] = Math.exp(-rate * this.dt);
      }
    }

    placeSources(floorCfg, rng) {
      const G = GM.CONFIG.GAS, m = this.maze;
      this.sources = [];
      // 候補：スタートとも出口とも離れた床。低い場所ほど選ばれやすい
      const cands = [];
      for (let ty = 1; ty < m.h - 1; ty++)
        for (let tx = 1; tx < m.w - 1; tx++) {
          if (m.isWall(tx, ty)) continue;
          const ds = Math.hypot(tx - m.start.x, ty - m.start.y);
          const de = Math.hypot(tx - m.exit.x, ty - m.exit.y);
          if (ds < 9 || de < 6) continue;
          if (m.safeZones.some((z) => Math.hypot(z.x - tx, z.y - ty) < 5)) continue;
          const low = 1 - (m.height[ty * m.w + tx] + 1) / 2;
          cands.push({ tx, ty, score: rng() + low * 0.8 });
        }
      cands.sort((a, b) => b.score - a.score);
      const total = floorCfg.sources + floorCfg.bursts;
      for (const c of cands) {
        if (this.sources.length >= total) break;
        if (this.sources.some((s) => Math.hypot(s.tx - c.tx, s.ty - c.ty) < 7)) continue;
        const burst = this.sources.length >= floorCfg.sources;
        this.sources.push({
          tx: c.tx, ty: c.ty, burst,
          gx: (c.tx + 0.5) * this.SUB, gy: (c.ty + 0.5) * this.SUB,
          timer: burst ? rng.range(G.burstPeriod[0], G.burstPeriod[1]) * (floorCfg.burstScale || 1) : 0,
          period: rng.range(G.burstPeriod[0], G.burstPeriod[1]) * (floorCfg.burstScale || 1),
          state: 'idle', // 噴出型：idle → warn → burst
          stateTime: 0,
        });
      }
      // 常時型の発生量は「全体の濃度が base 付近で釣り合う」ように決める
      let openCells = 0;
      for (let i = 0; i < this.open.length; i++) openCells += this.open[i];
      const steady = this.sources.filter((s) => !s.burst).length || 1;
      const r = G.sourceRadius;
      const area = Math.PI * r * r * 0.5; // 半径内の重み付き面積のおおよそ
      this.steadyRate = (openCells * floorCfg.base * G.decay * 1.6) / steady / area;
    }

    initialFill(floorCfg, noise) {
      const G = GM.CONFIG.GAS, SUB = this.SUB, GW = this.GW, m = this.maze;
      const sx = (m.start.x + 0.5) * SUB, sy = (m.start.y + 0.5) * SUB;
      const safe = G.safeStartRadius * SUB;
      for (let i = 0; i < this.c.length; i++) {
        if (!this.open[i]) continue;
        const gx = i % GW, gy = (i / GW) | 0;
        const n = noise.fbm(gx / 22, gy / 22, 3);
        let v = floorCfg.base * (0.3 + 1.6 * n) / this.wgt[i];
        if (m.isSafe((gx / SUB) | 0, (gy / SUB) | 0)) v = 0;
        const d = Math.hypot(gx - sx, gy - sy);
        if (d < safe * 2) {
          const t = Math.max(0, d - safe) / safe;
          v *= t * t * (3 - 2 * t);
        }
        this.c[i] = Math.min(G.maxConc, v);
      }
    }

    // タイルを壁にする（落盤）。そこにあったガスは周りへ押し出す
    blockTile(tx, ty) {
      const SUB = this.SUB, GW = this.GW;
      let pushed = 0;
      for (let y = 0; y < SUB; y++)
        for (let x = 0; x < SUB; x++) {
          const i = (ty * SUB + y) * GW + tx * SUB + x;
          pushed += this.c[i];
          this.c[i] = 0;
          this.open[i] = 0;
        }
      this.windX.fill(0);
      this.windY.fill(0);
      this.buildWind();
      this.emit((tx + 0.5) * SUB, (ty + 0.5) * SUB, SUB * 1.8, pushed / (SUB * SUB * 2));
    }

    // 指定位置（セル座標）の周りにガスを加える
    emit(gx, gy, radius, amount) {
      const GW = this.GW, GH = this.GH;
      const r2 = radius * radius;
      for (let y = Math.max(1, Math.floor(gy - radius)); y <= Math.min(GH - 2, Math.ceil(gy + radius)); y++) {
        for (let x = Math.max(1, Math.floor(gx - radius)); x <= Math.min(GW - 2, Math.ceil(gx + radius)); x++) {
          const i = y * GW + x;
          if (!this.open[i]) continue;
          const d2 = (x + 0.5 - gx) ** 2 + (y + 0.5 - gy) ** 2;
          if (d2 > r2) continue;
          this.c[i] += amount * (1 - d2 / r2);
        }
      }
    }

    // ピクセル座標でガスを加える（デバッグ用）
    addPuffPx(px, py, radiusPx, amount) {
      this.emit(px / this.cellPx, py / this.cellPx, radiusPx / this.cellPx, amount);
    }

    updateSources() {
      const G = GM.CONFIG.GAS, dt = this.dt;
      for (const s of this.sources) {
        if (!s.burst) {
          this.emit(s.gx, s.gy, G.sourceRadius, this.steadyRate * dt);
          continue;
        }
        s.stateTime += dt;
        if (s.state === 'idle') {
          // 噴出型でも少しずつは漏れている
          this.emit(s.gx, s.gy, 2, this.steadyRate * 0.15 * dt);
          s.timer -= dt;
          if (s.timer <= 0) { s.state = 'warn'; s.stateTime = 0; }
        } else if (s.state === 'warn') {
          if (s.stateTime >= G.burstWarn) { s.state = 'burst'; s.stateTime = 0; }
        } else if (s.state === 'burst') {
          this.emit(s.gx, s.gy, G.sourceRadius + 3, G.burstAmount * dt);
          if (s.stateTime >= 1.0) { s.state = 'idle'; s.stateTime = 0; s.timer = s.period; }
        }
      }
    }

    step() {
      const G = GM.CONFIG.GAS, GW = this.GW, N = this.c.length;
      const open = this.open, w = this.wgt, k = G.diffusion, dt = this.dt;
      let c = this.c, n = this.n;

      // 1. 拡散：隣との「濃度×重み」の差に比例して移動（総量は保存される）
      for (let it = 0; it < G.diffusionIters; it++) {
        for (let i = GW; i < N - GW; i++) {
          if (!open[i]) { n[i] = 0; continue; }
          const ci = c[i] * w[i];
          let d = 0;
          if (open[i - 1]) d += c[i - 1] * w[i - 1] - ci;
          if (open[i + 1]) d += c[i + 1] * w[i + 1] - ci;
          if (open[i - GW]) d += c[i - GW] * w[i - GW] - ci;
          if (open[i + GW]) d += c[i + GW] * w[i + GW] - ci;
          n[i] = c[i] + k * d;
        }
        const t = c; c = n; n = t;
      }

      // 2. 風による流れ（風下の隣へ一定割合を移す）
      n.set(c);
      const wx = this.windX, wy = this.windY;
      for (let i = GW; i < N - GW; i++) {
        const v = c[i];
        if (v < 1e-5 || !open[i]) continue;
        const ax = wx[i] * dt, ay = wy[i] * dt;
        if (ax > 0 && open[i + 1]) { const a = v * Math.min(0.4, ax); n[i] -= a; n[i + 1] += a; }
        else if (ax < 0 && open[i - 1]) { const a = v * Math.min(0.4, -ax); n[i] -= a; n[i - 1] += a; }
        if (ay > 0 && open[i + GW]) { const a = v * Math.min(0.4, ay); n[i] -= a; n[i + GW] += a; }
        else if (ay < 0 && open[i - GW]) { const a = v * Math.min(0.4, -ay); n[i] -= a; n[i - GW] += a; }
      }
      this.c = n;
      this.n = c;
      c = this.c;

      // 3. 発生源
      this.updateSources();

      // 4. 減衰と上限
      const keep = this.keep, max = G.maxConc;
      for (let i = 0; i < N; i++) {
        let v = c[i] * keep[i];
        if (v > max) v = max;
        else if (v < 0) v = 0;
        c[i] = v;
      }
      this.time += dt;
    }

    // ピクセル座標の濃度（双線形補間）
    sample(px, py) {
      const gx = px / this.cellPx - 0.5, gy = py / this.cellPx - 0.5;
      const x0 = Math.floor(gx), y0 = Math.floor(gy);
      const fx = gx - x0, fy = gy - y0;
      const GW = this.GW, GH = this.GH, c = this.c;
      const get = (x, y) => (x < 0 || y < 0 || x >= GW || y >= GH ? 0 : c[y * GW + x]);
      const a = get(x0, y0), b = get(x0 + 1, y0), cc = get(x0, y0 + 1), d = get(x0 + 1, y0 + 1);
      return (a * (1 - fx) + b * fx) * (1 - fy) + (cc * (1 - fx) + d * fx) * fy;
    }

    totalMass() {
      let s = 0;
      for (let i = 0; i < this.c.length; i++) s += this.c[i];
      return s;
    }

    averageConc() {
      let s = 0, n = 0;
      for (let i = 0; i < this.c.length; i++) if (this.open[i]) { s += this.c[i]; n++; }
      return n ? s / n : 0;
    }
  }

  GM.GasField = GasField;
})();
