// プレイヤーの移動（慣性つき）と壁との当たり判定
(function () {
  const GM = (window.GM = window.GM || {});

  GM.Player = class {
    constructor(x, y) {
      const P = GM.CONFIG.PLAYER;
      this.x = x;
      this.y = y;
      this.vx = 0;
      this.vy = 0;
      this.radius = P.radius;
      this.running = false;
      this.facing = { x: 1, y: 0 };
      // M3 で肺ゲージなどから変更する係数
      this.accelScale = 1;
      this.speedScale = 1;
    }

    // mods: { frozen: 動けない, drift: 入力の方向のずれ（ラジアン） }
    update(dt, input, maze, mods) {
      const P = GM.CONFIG.PLAYER;
      const m = mods || {};
      let dir = m.frozen ? { x: 0, y: 0 } : input.moveVector();
      if (m.drift) {
        const c = Math.cos(m.drift), s = Math.sin(m.drift);
        dir = { x: dir.x * c - dir.y * s, y: dir.x * s + dir.y * c };
      }
      const moving = dir.x !== 0 || dir.y !== 0;
      this.running = moving && input.running();
      const maxSpeed = (this.running ? P.runSpeed : P.walkSpeed) * this.speedScale;
      const tx = dir.x * maxSpeed, ty = dir.y * maxSpeed;

      // 目標速度へ近づける。動き出し（加速）と止まる（減速）で時間を分ける
      const rate = moving ? maxSpeed / (P.accelTime * this.accelScale) : P.walkSpeed / P.decelTime;
      const dx = tx - this.vx, dy = ty - this.vy;
      const len = Math.hypot(dx, dy), step = rate * dt;
      if (len <= step) { this.vx = tx; this.vy = ty; }
      else { this.vx += (dx / len) * step; this.vy += (dy / len) * step; }
      if (moving) {
        const l = Math.hypot(dir.x, dir.y);
        this.facing = { x: dir.x / l, y: dir.y / l };
      }

      // 速いときは分割して動かし、壁をすり抜けないようにする
      const dist = Math.hypot(this.vx, this.vy) * dt;
      const steps = Math.max(1, Math.ceil(dist / (this.radius * 0.5)));
      for (let s = 0; s < steps; s++) {
        this.x += (this.vx * dt) / steps;
        this.y += (this.vy * dt) / steps;
        this.resolve(maze);
      }
    }

    // 円と壁タイルの重なりを押し戻す
    resolve(maze) {
      const T = GM.CONFIG.TILE, r = this.radius;
      for (let iter = 0; iter < 3; iter++) {
        let hit = false;
        const tx0 = Math.floor((this.x - r) / T), tx1 = Math.floor((this.x + r) / T);
        const ty0 = Math.floor((this.y - r) / T), ty1 = Math.floor((this.y + r) / T);
        for (let ty = ty0; ty <= ty1; ty++) {
          for (let tx = tx0; tx <= tx1; tx++) {
            if (!maze.isWall(tx, ty)) continue;
            const left = tx * T, top = ty * T;
            const nx = Math.max(left, Math.min(this.x, left + T));
            const ny = Math.max(top, Math.min(this.y, top + T));
            let ox = this.x - nx, oy = this.y - ny;
            const d = Math.hypot(ox, oy);
            if (d >= r) continue;
            hit = true;
            if (d > 1e-6) {
              const push = r - d;
              this.x += (ox / d) * push;
              this.y += (oy / d) * push;
              // 壁に向かう速度成分を消す
              const vn = (this.vx * ox + this.vy * oy) / d;
              if (vn < 0) { this.vx -= (vn * ox) / d; this.vy -= (vn * oy) / d; }
            } else {
              // 中心がタイル内に入った場合：最も近い辺へ押し出す
              const cands = [
                [left - r - this.x, 0], [left + T + r - this.x, 0],
                [0, top - r - this.y], [0, top + T + r - this.y],
              ];
              cands.sort((a, b) => Math.abs(a[0] + a[1]) - Math.abs(b[0] + b[1]));
              this.x += cands[0][0];
              this.y += cands[0][1];
            }
          }
        }
        if (!hit) break;
      }
    }

    tile() {
      const T = GM.CONFIG.TILE;
      return { x: Math.floor(this.x / T), y: Math.floor(this.y / T) };
    }
  };
})();
