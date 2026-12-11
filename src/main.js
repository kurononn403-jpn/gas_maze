// ゲームループ：階層の生成、更新、描画
(function () {
  const GM = (window.GM = window.GM || {});
  const C = GM.CONFIG;

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const input = new GM.Input(canvas);
  const hud = new GM.Hud();

  const params = new URLSearchParams(location.search);
  const state = {
    seed: params.has('seed') ? Number(params.get('seed')) >>> 0 : (Math.random() * 1e9) >>> 0,
    floorIndex: 0,
    showGas: true,
    showWind: false,
    lightOn: true,
    showDebug: false,
    message: null, // { text, sub, time, then, sticky }
    cleared: false,
    camera: { x: 0, y: 0 },
    fps: 60,
  };

  // ---- 画面の大きさ：見える面積をほぼ一定にしたまま、画面の縦横比に合わせる ----
  function resizeView() {
    const aw = window.innerWidth, ah = window.innerHeight;
    const aspect = Math.max(0.4, Math.min(2.4, aw / ah));
    const area = 960 * 640;
    let W = Math.sqrt(area * aspect), H = W / aspect;
    if (H > 1150) { H = 1150; W = H * aspect; }
    C.VIEW_W = Math.round(W);
    C.VIEW_H = Math.round(H);
    canvas.width = C.VIEW_W;
    canvas.height = C.VIEW_H;
    layoutButtons();
  }

  function layoutButtons() {
    const W = C.VIEW_W, H = C.VIEW_H, base = Math.min(W, H);
    const r = Math.max(46, base * 0.085);
    const bottom = H - hud.height - 24;
    input.setButtons({
      hold: { x: W - r - 28, y: bottom - r, r },
      run: { x: W - r * 2.7 - 28, y: bottom - r * 0.55, r: r * 0.72 },
    });
  }

  window.addEventListener('resize', resizeView);
  resizeView();

  function floorLabel(i) {
    return `B${C.FLOORS.length - i}F`;
  }

  function setupFloor() {
    const fc = C.FLOORS[state.floorIndex];
    const floorSeed = (state.seed + state.floorIndex * 7919) >>> 0;
    const rng = GM.makeRng(floorSeed);
    const noise = GM.makeNoise(floorSeed);
    const maze = GM.generateMaze(fc, rng, noise);
    const gas = new GM.GasField(maze, fc, rng, noise);
    state.maze = maze;
    state.gas = gas;
    state.gasRenderer = new GM.GasRenderer(gas);
    state.smoke = new GM.Smoke(gas, state.gasRenderer, GM.makeRng(floorSeed ^ 0x5eed));
    if (!state.lantern || state.floorIndex === 0) state.lantern = new GM.Lantern();
    state.lightLayer = state.lightLayer || new GM.LightLayer();
    state.mapImage = GM.renderMapImage(maze, gas, rng);
    state.player = new GM.Player((maze.start.x + 0.5) * C.TILE, (maze.start.y + 0.5) * C.TILE);
    // 体の状態は階層をまたいで引き継ぐ（息は整えた状態から始める）
    if (!state.body || state.floorIndex === 0) state.floorStartBody = null;
    else if (!state.retrying) state.floorStartBody = state.body.snapshot();
    state.body = new GM.Body(state.floorStartBody);
    state.retrying = false;
    state.effects = new GM.Effects();
    state.simAcc = 0;
    state.time = 0;
    state.exiting = false;
    state.fainted = false;
    snapCamera();
    // 開いた直後からガスが動いているように、少し進めておく
    for (let i = 0; i < C.SIM_HZ * 2; i++) gas.step();
    state.gasRenderer.update();
    showMessage(floorLabel(state.floorIndex), '出口を探せ');
  }

  function showMessage(text, sub, then, sticky) {
    state.message = { text, sub, time: 0, then, sticky };
  }

  function snapCamera() {
    const p = state.player;
    state.camera.x = p.x - C.VIEW_W / 2;
    state.camera.y = p.y - (C.VIEW_H - hud.height) / 2;
    clampCamera();
  }

  function clampCamera() {
    const mw = state.maze.w * C.TILE, mh = state.maze.h * C.TILE + hud.height;
    const cam = state.camera;
    cam.x = mw <= C.VIEW_W ? (mw - C.VIEW_W) / 2 : Math.max(0, Math.min(mw - C.VIEW_W, cam.x));
    cam.y = mh <= C.VIEW_H ? (mh - C.VIEW_H) / 2 : Math.max(0, Math.min(mh - C.VIEW_H, cam.y));
  }

  function restartGame() {
    state.cleared = false;
    state.floorIndex = 0;
    state.seed = (Math.random() * 1e9) >>> 0;
    state.body = null;
    setupFloor();
  }

  function retryFloor() {
    state.retrying = true;
    state.lantern.fuel = Math.max(state.lantern.fuel, C.LIGHT.fuelMax * 0.5);
    setupFloor();
  }

  // 噴出しそうな発生源が近いか
  function dangerNear() {
    const p = state.player.tile();
    return state.gas.sources.some(
      (s) => s.burst && s.state !== 'idle' && Math.hypot(s.tx - p.x, s.ty - p.y) < 6,
    );
  }

  function update(dt) {
    state.time += dt;

    // 開発用の操作
    if (input.wasPressed('KeyG')) state.showGas = !state.showGas;
    if (input.wasPressed('KeyF')) state.showWind = !state.showWind;
    if (input.wasPressed('KeyL')) state.lightOn = !state.lightOn;
    if (input.wasPressed('KeyI')) state.showDebug = !state.showDebug;
    if (input.wasPressed('KeyR')) { restartGame(); return; }
    if (input.wasPressed('KeyN') && !state.cleared) { goNextFloor(); return; }
    if (input.wasPressed('KeyC')) {
      state.gas.addPuffPx(input.mouse.x + state.camera.x, input.mouse.y + state.camera.y, 24, 1.2);
    }

    if (state.message) {
      state.message.time += dt;
      if (!state.message.sticky && state.message.time > 1.8) {
        const then = state.message.then;
        state.message = null;
        if (then) { then(); return; }
      }
    }

    // クリア後・気絶後は、タップ（クリック）かキーで次へ
    if (state.cleared || state.fainted) {
      const ready = state.message && state.message.time > 1.2;
      if (ready && (input.tapped || input.wasPressed('Space') || input.wasPressed('Enter'))) {
        if (state.cleared) restartGame();
        else retryFloor();
        return;
      }
      if (state.cleared) return;
    }

    const body = state.body, p = state.player;
    const conc = state.gas.sample(p.x, p.y);

    // 体の状態
    const events = body.update(dt, {
      conc,
      holdInput: input.holdBreath(),
      running: p.running,
      danger: dangerNear(),
      safe: false,
      mask: 1,
    });
    for (const ev of events) state.effects.onEvent(ev, body, p);
    if (events.includes('faint')) {
      state.fainted = true;
      showMessage('気絶した', input.touchMode ? 'タップでこの階層からやり直す' : 'クリック / Space でこの階層からやり直す', null, true);
    }
    state.effects.update(dt);
    hud.update(dt, body);

    // 肺の汚れが動きに表れる
    const fx = body.effects();
    p.speedScale = body.speedScale();
    p.accelScale = (C.PLAYER.accelTime + fx.accelExtra) / C.PLAYER.accelTime;
    state.lantern.lightScale = fx.vision;

    if (!state.exiting) {
      p.update(dt, input, state.maze, { frozen: !body.canMove(), drift: state.effects.drift(body) });
    }
    state.lantern.update(dt, p, input, state.camera);
    state.smoke.update(dt, viewRect());

    // ガスは固定の間隔で更新する
    state.simAcc += dt;
    let steps = 0;
    while (state.simAcc >= state.gas.dt && steps < 4) {
      state.gas.step();
      state.simAcc -= state.gas.dt;
      steps++;
    }
    if (steps >= 4) state.simAcc = 0;
    if (steps) state.gasRenderer.update();

    // 出口に着いたか
    const ex = state.maze.exit;
    const d = Math.hypot(p.x - (ex.x + 0.5) * C.TILE, p.y - (ex.y + 0.5) * C.TILE);
    if (!state.exiting && !state.fainted && d < C.TILE * 0.5) {
      state.exiting = true;
      if (state.floorIndex >= C.FLOORS.length - 1) {
        state.cleared = true;
        showMessage('地上へ脱出！', input.touchMode ? 'タップでもう一度' : 'クリック / Space でもう一度', null, true);
      } else {
        showMessage(`${floorLabel(state.floorIndex)} 突破`, `${floorLabel(state.floorIndex + 1)} へ`, goNextFloor);
      }
    }

    // カメラはなめらかに追う（HUDの分だけ上に寄せる）
    const cam = state.camera;
    const k = 1 - Math.exp(-dt * 8);
    cam.x += (p.x - C.VIEW_W / 2 - cam.x) * k;
    cam.y += (p.y - (C.VIEW_H - hud.height) / 2 - cam.y) * k;
    clampCamera();
  }

  function viewRect() {
    return { x: state.camera.x, y: state.camera.y, w: C.VIEW_W, h: C.VIEW_H };
  }

  function goNextFloor() {
    state.floorIndex = Math.min(C.FLOORS.length - 1, state.floorIndex + 1);
    setupFloor();
  }

  function render() {
    const W = C.VIEW_W, H = C.VIEW_H;
    ctx.fillStyle = '#0a0807';
    ctx.fillRect(0, 0, W, H);
    const body = state.body, fx = state.effects;
    const off = fx.cameraOffset(body);
    const cam = { x: Math.round(state.camera.x + off.x), y: Math.round(state.camera.y + off.y) };
    const view = { x: cam.x, y: cam.y, w: W, h: H };
    const p = state.player;

    // 心拍の脈動：画面全体を少し拡大する
    ctx.save();
    const z = fx.zoom();
    if (z !== 1) {
      ctx.translate(W / 2, H / 2);
      ctx.scale(z, z);
      ctx.translate(-W / 2, -H / 2);
    }

    // 地形と足元のもの
    ctx.save();
    ctx.translate(-cam.x, -cam.y);
    ctx.drawImage(state.mapImage, 0, 0);
    GM.drawExit(ctx, state.maze, state.time);
    GM.drawSources(ctx, state.gas, state.time);
    GM.drawPlayer(ctx, p, state.lantern);
    ctx.restore();

    // ガス（①②）
    if (state.showGas) state.gasRenderer.draw(ctx, cam, state.time, state.lightOn ? state.lantern.params() : null);

    ctx.save();
    ctx.translate(-cam.x, -cam.y);
    // ガスの中でも自分の姿がうっすら見えるように
    ctx.globalAlpha = 0.45;
    GM.drawPlayer(ctx, p, state.lantern);
    ctx.globalAlpha = 1;
    // 煙のかたまり（③）
    if (state.showGas) state.smoke.draw(ctx, view);
    if (state.lightOn) state.lightLayer.drawGlow(ctx, state.lantern);
    if (state.showWind) GM.drawWind(ctx, state.gas, view);
    ctx.restore();

    // 暗闇
    state.lightLayer.render(ctx, cam, state.maze, state.gas, state.lantern, state.lightOn);

    // 吹き出し
    ctx.save();
    ctx.translate(-cam.x, -cam.y);
    fx.drawTexts(ctx);
    ctx.restore();
    ctx.restore();

    // 体の状態による画面効果
    fx.drawOverlay(ctx, W, H, body, { x: p.x - cam.x, y: p.y - cam.y });

    drawFloorLabel();
    if (state.showDebug) drawDebug();
    hud.draw(ctx, W, H, body, state.lantern, state.time);
    hud.drawTouch(ctx, input, body);
    drawMessage();
  }

  function drawFloorLabel() {
    ctx.save();
    ctx.fillStyle = 'rgba(232,224,204,0.75)';
    ctx.font = 'bold 18px serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(floorLabel(state.floorIndex), 14, 12);
    if (!input.touchMode) {
      ctx.font = '12px sans-serif';
      ctx.fillStyle = 'rgba(190,180,160,0.6)';
      ctx.fillText('WASD: 移動  Shift: 走る  Space(長押し): 息止め  マウス: ランタン', 70, 16);
    }
    ctx.restore();
  }

  function drawDebug() {
    const p = state.player, b = state.body;
    const conc = state.gas.sample(p.x, p.y);
    const lines = [
      `seed ${state.seed}`,
      `足元のガス ${(conc * 100).toFixed(0)}%  洞窟の平均 ${(state.gas.averageConc() * 100).toFixed(1)}%`,
      `呼吸 ${b.breath.toFixed(0)}  肺 ${b.lung.toFixed(1)}  心拍 ${b.hr.toFixed(0)}  ${b.state}`,
      `${state.fps.toFixed(0)} fps`,
      '[開発用] C: ガス  G: ガス表示  L: 暗闇  F: 風  N: 次の階層  R: 最初から  I: この表示',
    ];
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(10, 38, 470, lines.length * 18 + 10);
    ctx.fillStyle = '#e8e0cc';
    ctx.font = '12px monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    lines.forEach((l, k) => ctx.fillText(l, 18, 44 + k * 18));
    ctx.restore();
  }

  function drawMessage() {
    const m = state.message;
    if (!m) return;
    const W = C.VIEW_W, H = C.VIEW_H;
    const t = m.time;
    const a = m.sticky ? Math.min(1, t * 2) : Math.min(1, t * 3, (1.8 - t) * 3);
    ctx.save();
    ctx.globalAlpha = Math.max(0, a);
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(0, H / 2 - 70, W, 110);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f0e6b0';
    ctx.font = 'bold 40px serif';
    ctx.fillText(m.text, W / 2, H / 2 - 10);
    ctx.font = '16px sans-serif';
    ctx.fillStyle = '#cfc6a8';
    ctx.fillText(m.sub, W / 2, H / 2 + 22);
    ctx.restore();
  }

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (dt > 0) state.fps += (1 / dt - state.fps) * 0.05;
    update(dt);
    render();
    input.endFrame();
    requestAnimationFrame(frame);
  }

  setupFloor();
  GM.state = state; // デバッグ・テスト用
  GM.input = input;
  requestAnimationFrame(frame);
})();
