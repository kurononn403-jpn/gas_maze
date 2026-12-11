// ゲームループ：階層の生成、更新、描画
(function () {
  const GM = (window.GM = window.GM || {});
  const C = GM.CONFIG;

  const canvas = document.getElementById('game');
  canvas.width = C.VIEW_W;
  canvas.height = C.VIEW_H;
  const ctx = canvas.getContext('2d');
  const input = new GM.Input(canvas);

  const params = new URLSearchParams(location.search);
  const state = {
    seed: params.has('seed') ? Number(params.get('seed')) >>> 0 : (Math.random() * 1e9) >>> 0,
    floorIndex: 0,
    showGas: true,
    showWind: false,
    lightOn: true,
    message: null, // { text, sub, time, then }
    cleared: false,
    camera: { x: 0, y: 0 },
    fps: 60,
  };

  function floorLabel(i) {
    const n = C.FLOORS.length - i;
    return `B${n}F`;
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
    state.simAcc = 0;
    state.time = 0;
    state.exiting = false;
    snapCamera();
    // 開いた直後からガスが動いているように、少し進めておく
    for (let i = 0; i < C.SIM_HZ * 2; i++) gas.step();
    state.gasRenderer.update();
    showMessage(floorLabel(state.floorIndex), '出口を探せ');
  }

  function showMessage(text, sub, then) {
    state.message = { text, sub, time: 0, then };
  }

  function snapCamera() {
    const p = state.player;
    state.camera.x = p.x - C.VIEW_W / 2;
    state.camera.y = p.y - C.VIEW_H / 2;
    clampCamera();
  }

  function clampCamera() {
    const mw = state.maze.w * C.TILE, mh = state.maze.h * C.TILE;
    const cam = state.camera;
    cam.x = mw <= C.VIEW_W ? (mw - C.VIEW_W) / 2 : Math.max(0, Math.min(mw - C.VIEW_W, cam.x));
    cam.y = mh <= C.VIEW_H ? (mh - C.VIEW_H) / 2 : Math.max(0, Math.min(mh - C.VIEW_H, cam.y));
  }

  function update(dt) {
    state.time += dt;

    // デバッグ操作
    if (input.wasPressed('KeyG')) state.showGas = !state.showGas;
    if (input.wasPressed('KeyF')) state.showWind = !state.showWind;
    if (input.wasPressed('KeyL')) state.lightOn = !state.lightOn;
    if (input.wasPressed('KeyR')) {
      if (state.cleared) { state.cleared = false; state.floorIndex = 0; }
      state.seed = (Math.random() * 1e9) >>> 0;
      setupFloor();
      return;
    }
    if (input.wasPressed('KeyN') && !state.cleared) { goNextFloor(); return; }

    if (state.message) {
      state.message.time += dt;
      if (state.message.time > 1.8) {
        const then = state.message.then;
        state.message = null;
        if (then) { then(); return; }
      }
    }
    if (state.cleared) return;

    if (input.wasPressed('KeyC')) {
      state.gas.addPuffPx(input.mouse.x + state.camera.x, input.mouse.y + state.camera.y, 24, 1.2);
    }

    if (!state.exiting) state.player.update(dt, input, state.maze);
    state.lantern.update(dt, state.player, input, state.camera);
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
    const p = state.player, ex = state.maze.exit;
    const d = Math.hypot(p.x - (ex.x + 0.5) * C.TILE, p.y - (ex.y + 0.5) * C.TILE);
    if (!state.exiting && d < C.TILE * 0.5) {
      state.exiting = true;
      if (state.floorIndex >= C.FLOORS.length - 1) {
        state.cleared = true;
        showMessage('地上へ脱出！', 'R キーでもう一度');
        state.message.sticky = true;
      } else {
        showMessage(`${floorLabel(state.floorIndex)} 突破`, `${floorLabel(state.floorIndex + 1)} へ`, goNextFloor);
      }
    }

    // カメラはなめらかに追う
    const cam = state.camera;
    const k = 1 - Math.exp(-dt * 8);
    cam.x += (p.x - C.VIEW_W / 2 - cam.x) * k;
    cam.y += (p.y - C.VIEW_H / 2 - cam.y) * k;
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
    ctx.fillStyle = '#0a0807';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const cam = { x: Math.round(state.camera.x), y: Math.round(state.camera.y) };
    const view = { x: cam.x, y: cam.y, w: C.VIEW_W, h: C.VIEW_H };
    const p = state.player;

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

    drawHud();
    drawMessage();
  }

  function drawHud() {
    const p = state.player;
    const conc = state.gas.sample(p.x, p.y);
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(10, 10, 260, 116);
    ctx.fillStyle = '#e8e0cc';
    ctx.font = '13px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`${floorLabel(state.floorIndex)}  seed ${state.seed}`, 20, 30);
    ctx.fillText(`足元のガス ${(conc * 100).toFixed(0).padStart(3)}%`, 20, 50);
    ctx.fillStyle = '#333';
    ctx.fillRect(150, 40, 110, 12);
    ctx.fillStyle = conc > 0.6 ? '#c9a227' : '#e8d96a';
    ctx.fillRect(150, 40, 110 * Math.min(1, conc), 12);
    ctx.fillStyle = '#e8e0cc';
    ctx.fillText(`洞窟の平均 ${(state.gas.averageConc() * 100).toFixed(1)}%`, 20, 70);
    ctx.fillText(`${p.running ? '走っている' : '歩いている'}  ${state.fps.toFixed(0)} fps`, 20, 90);
    const fuel = state.lantern.fuel / C.LIGHT.fuelMax;
    ctx.fillText(`ランタン燃料`, 20, 110);
    ctx.fillStyle = '#333';
    ctx.fillRect(150, 100, 110, 12);
    ctx.fillStyle = fuel > 0.2 ? '#e0a050' : '#c0503a';
    ctx.fillRect(150, 100, 110 * fuel, 12);

    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(10, C.VIEW_H - 30, C.VIEW_W - 20, 22);
    ctx.fillStyle = '#bdb4a0';
    ctx.font = '12px sans-serif';
    ctx.fillText(
      'WASD/矢印: 移動  Shift: 走る  マウス: ランタンの向き   [開発用] C: ガスを出す  G: ガス  L: 暗闇  F: 風  N: 次の階層  R: 作り直す',
      20, C.VIEW_H - 15,
    );
    ctx.restore();
  }

  function drawMessage() {
    const m = state.message;
    if (!m) return;
    const t = m.time;
    const a = m.sticky ? Math.min(1, t * 2) : Math.min(1, t * 3, (1.8 - t) * 3);
    ctx.save();
    ctx.globalAlpha = Math.max(0, a);
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(0, C.VIEW_H / 2 - 60, C.VIEW_W, 110);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f0e6b0';
    ctx.font = 'bold 40px serif';
    ctx.fillText(m.text, C.VIEW_W / 2, C.VIEW_H / 2);
    ctx.font = '16px sans-serif';
    ctx.fillStyle = '#cfc6a8';
    ctx.fillText(m.sub, C.VIEW_W / 2, C.VIEW_H / 2 + 32);
    ctx.restore();
    if (m.sticky) m.time = Math.min(m.time, 1);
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
  requestAnimationFrame(frame);
})();
