// 洞窟生成：穴掘り法で迷路の骨格を作り、削って洞窟らしくする
(function () {
  const GM = (window.GM = window.GM || {});
  const WALL = 1, FLOOR = 0;
  const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  function bfs(w, h, grid, sx, sy) {
    const dist = new Int32Array(w * h).fill(-1);
    const queue = new Int32Array(w * h);
    let head = 0, tail = 0;
    dist[sy * w + sx] = 0;
    queue[tail++] = sy * w + sx;
    while (head < tail) {
      const i = queue[head++];
      const x = i % w, y = (i / w) | 0;
      for (const [dx, dy] of DIRS4) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (grid[j] === WALL || dist[j] >= 0) continue;
        dist[j] = dist[i] + 1;
        queue[tail++] = j;
      }
    }
    return dist;
  }

  function farthest(w, dist) {
    let best = 0, bi = 0;
    for (let i = 0; i < dist.length; i++) if (dist[i] > best) { best = dist[i]; bi = i; }
    return { x: bi % w, y: (bi / w) | 0, d: best };
  }

  GM.generateMaze = function (floorCfg, rng, noise) {
    const cfg = GM.CONFIG.MAZE;
    const w = floorCfg.w | 1, h = floorCfg.h | 1; // 奇数にそろえる
    const grid = new Uint8Array(w * h).fill(WALL);
    const at = (x, y) => grid[y * w + x];
    const set = (x, y, v) => { grid[y * w + x] = v; };
    const inner = (x, y) => x > 0 && y > 0 && x < w - 1 && y < h - 1;

    // 1. 穴掘り法（奇数座標がセル）
    const stack = [[1, 1]];
    set(1, 1, FLOOR);
    while (stack.length) {
      const [cx, cy] = stack[stack.length - 1];
      const options = [];
      for (const [dx, dy] of DIRS4) {
        const nx = cx + dx * 2, ny = cy + dy * 2;
        if (inner(nx, ny) && at(nx, ny) === WALL) options.push([nx, ny, dx, dy]);
      }
      if (!options.length) { stack.pop(); continue; }
      const [nx, ny, dx, dy] = options[(rng() * options.length) | 0];
      set(cx + dx, cy + dy, FLOOR);
      set(nx, ny, FLOOR);
      stack.push([nx, ny]);
    }

    // 2. 周回路：2つの通路を隔てる壁を確率で壊す
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        if (at(x, y) !== WALL) continue;
        const horiz = at(x - 1, y) === FLOOR && at(x + 1, y) === FLOOR;
        const vert = at(x, y - 1) === FLOOR && at(x, y + 1) === FLOOR;
        if ((horiz || vert) && rng() < cfg.loopChance) set(x, y, FLOOR);
      }
    }

    // 3. 広間：円形に掘る
    const roomCount = cfg.rooms + Math.floor((w * h) / 900);
    for (let r = 0; r < roomCount; r++) {
      const rad = rng.range(1.6, 3.2);
      const cx = rng.int(3, w - 4), cy = rng.int(3, h - 4);
      for (let y = Math.floor(cy - rad); y <= Math.ceil(cy + rad); y++) {
        for (let x = Math.floor(cx - rad); x <= Math.ceil(cx + rad); x++) {
          if (!inner(x, y)) continue;
          const dx = x - cx, dy = y - cy;
          if (dx * dx + dy * dy <= rad * rad) set(x, y, FLOOR);
        }
      }
    }

    // 4. 侵食：床にほぼ囲まれた壁の切れ端だけを削る（迷路の形は残す）
    for (let p = 0; p < cfg.erosionPasses; p++) {
      const copy = grid.slice();
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          if (copy[y * w + x] !== WALL) continue;
          let floors = 0;
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++)
              if ((dx || dy) && copy[(y + dy) * w + x + dx] === FLOOR) floors++;
          if (floors >= 7 && rng() < cfg.erosionChance) set(x, y, FLOOR);
        }
      }
    }

    // 5. スタートと出口：互いに最も遠い2点
    const d0 = bfs(w, h, grid, 1, 1);
    const start = farthest(w, d0);
    const dStart = bfs(w, h, grid, start.x, start.y);
    const exit = farthest(w, dStart);

    // 念のため、たどり着けない床は壁に戻す
    for (let i = 0; i < grid.length; i++) if (grid[i] === FLOOR && dStart[i] < 0) grid[i] = WALL;

    const distToExit = bfs(w, h, grid, exit.x, exit.y);

    // 6. 高さ（-1〜1）：低地にガスが溜まる
    const height = new Float32Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        height[y * w + x] = noise.fbm(x / 9 + 100, y / 9 + 100, 3) * 2 - 1;

    return {
      w, h, grid, height, distToExit,
      start: { x: start.x, y: start.y },
      exit: { x: exit.x, y: exit.y },
      pathLength: exit.d,
      isWall(tx, ty) {
        if (tx < 0 || ty < 0 || tx >= w || ty >= h) return true;
        return grid[ty * w + tx] === WALL;
      },
    };
  };

  GM.WALL = WALL;
  GM.FLOOR = FLOOR;
})();
