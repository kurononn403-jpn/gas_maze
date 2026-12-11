// ゲームループ：画面の切り替え、階層の生成、更新、描画
(function () {
  const GM = (window.GM = window.GM || {});
  const C = GM.CONFIG;

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const input = new GM.Input(canvas);
  const hud = new GM.Hud();
  const audio = new GM.Audio();

  const params = new URLSearchParams(location.search);
  const state = {
    screen: 'title', // title / play / pause / faint / clear
    seed: params.has('seed') ? Number(params.get('seed')) >>> 0 : (Math.random() * 1e9) >>> 0,
    floorIndex: 0,
    showGas: true,
    showWind: false,
    lightOn: true,
    showDebug: false,
    message: null, // { text, sub, time, then }
    camera: { x: 0, y: 0 },
    fps: 60,
    stats: { time: 0, retries: 0, used: 0 },
    screenTime: 0,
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

  const GAME_BUTTONS = ['hold', 'run', 'map', 'pause'];

  function layoutButtons() {
    const W = C.VIEW_W, H = C.VIEW_H, base = Math.min(W, H);
    const r = Math.max(46, base * 0.085);
    const bottom = H - hud.height - 24;
    const slot = input.touchMode ? Math.max(52, base * 0.075) : 50, gap = 8;
    const slots = {};
    for (let i = 0; i < C.ITEMS.slots; i++) {
      slots['slot' + i] = {
        x: W - 14 - slot / 2 - (C.ITEMS.slots - 1 - i) * (slot + gap), y: 14 + slot / 2,
        w: slot, h: slot, click: true,
      };
    }
    input.setButtons({
      hold: { x: W - r - 28, y: bottom - r, r },
      run: { x: W - r * 2.7 - 28, y: bottom - r * 0.55, r: r * 0.72 },
      ...slots,
      map: { x: 14 + 48, y: 40 + 18, w: 96, h: 36, click: true },
      pause: { x: 14 + 96 + 10 + 22, y: 40 + 18, w: 44, h: 36, click: true },
    });
    state.uiKey = null; // 画面のボタンも作り直す
    syncButtons();
  }

  // 今の画面で使うボタンだけを有効にする
  function syncButtons() {
    const playing = state.screen === 'play';
    for (const [name, b] of Object.entries(input.buttons)) {
      if (GAME_BUTTONS.includes(name) || name.startsWith('slot')) {
        b.hidden = !playing;
        if (b.hidden) b.id = null;
      }
    }
    const key = `${state.screen}:${C.VIEW_W}x${C.VIEW_H}:${audio.enabled}`;
    if (state.uiKey === key) return;
    state.uiKey = key;
    for (const name of Object.keys(input.buttons)) if (name.startsWith('ui_')) delete input.buttons[name];
    state.uiButtons = GM.Screens.buttons(state.screen, C.VIEW_W, C.VIEW_H, { soundOn: audio.enabled });
    const layout = {};
    for (const b of state.uiButtons) layout['ui_' + b.name] = { x: b.x, y: b.y, w: b.w, h: b.h, click: true };
    input.setButtons(layout);
  }

  function setScreen(name) {
    state.screen = name;
    if (name === 'clear' || name === 'faint') state.message = null;
    state.screenTime = 0;
    syncButtons();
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
    // 最初は開けている方向を向く
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      if (!maze.isWall(maze.start.x + dx, maze.start.y + dy)) { state.player.facing = { x: dx, y: dy }; break; }
    }
    state.lantern.aim = Math.atan2(state.player.facing.y, state.player.facing.x);
    state.items = GM.placeItems(maze, fc, GM.makeRng(floorSeed ^ 0x17e5));
    state.marks = [];
    state.mapView = new GM.MapView(maze);
    state.collapse = maze.collapse ? { ...maze.collapse, state: 'idle', time: 0 } : null;
    state.rubbleRng = GM.makeRng(floorSeed ^ 0xcafe);
    state.safeZoneIn = -1;
    state.fullMsgTime = -10;
    for (const s of gas.sources) { s.prevState = s.state; s.bubbleTimer = 0; }
    // 持ち物も階層をまたいで引き継ぐ。やり直すときは階層に入ったときの状態へ戻す
    if (!state.inventory || state.floorIndex === 0) {
      state.inventory = new GM.Inventory();
      state.floorStartInventory = null;
    }
    if (state.retrying && state.floorStartInventory) {
      state.inventory.slots = state.floorStartInventory.slots.map((x) => (x ? { ...x } : null));
      state.inventory.maskOn = state.floorStartInventory.maskOn;
    } else {
      state.floorStartInventory = { slots: state.inventory.slots.map((x) => (x ? { ...x } : null)), maskOn: state.inventory.maskOn };
    }
    // 体の状態は階層をまたいで引き継ぐ（息は整えた状態から始める）
    if (!state.body || state.floorIndex === 0) state.floorStartBody = null;
    else if (!state.retrying) state.floorStartBody = state.body.snapshot();
    state.body = new GM.Body(state.floorStartBody);
    state.retrying = false;
    state.effects = new GM.Effects();
    state.simAcc = 0;
    state.time = 0;
    state.exiting = false;
    snapCamera();
    // 開いた直後からガスが動いているように、少し進めておく
    for (let i = 0; i < C.SIM_HZ * 2; i++) gas.step();
    state.gasRenderer.update();
    state.message = null;
    if (state.screen === 'play') showMessage(floorLabel(state.floorIndex), '出口を探せ');
  }

  function showMessage(text, sub, then) {
    state.message = { text, sub, time: 0, then };
  }

  function snapCamera() {
    const p = state.player;
    state.camera.x = p.x - C.VIEW_W / 2;
    state.camera.y = p.y - (C.VIEW_H - hud.height) / 2;
    clampCamera();
  }

  function clampCamera() {
    // 遊んでいる間は、HUD の分だけ下に余白を足す
    const mw = state.maze.w * C.TILE, mh = state.maze.h * C.TILE + (state.screen === 'title' ? 0 : hud.height);
    const cam = state.camera;
    cam.x = mw <= C.VIEW_W ? (mw - C.VIEW_W) / 2 : Math.max(0, Math.min(mw - C.VIEW_W, cam.x));
    cam.y = mh <= C.VIEW_H ? (mh - C.VIEW_H) / 2 : Math.max(0, Math.min(mh - C.VIEW_H, cam.y));
  }

  function startGame() {
    audio.init();
    state.floorIndex = 0;
    state.seed = params.has('seed') && !state.startedOnce ? state.seed : (Math.random() * 1e9) >>> 0;
    state.startedOnce = true;
    state.body = null;
    state.inventory = null;
    state.stats = { time: 0, retries: 0, used: 0 };
    setScreen('play');
    setupFloor();
  }

  function toTitle() {
    state.floorIndex = 0;
    state.seed = (Math.random() * 1e9) >>> 0;
    state.body = null;
    state.inventory = null;
    setScreen('title');
    setupFloor();
  }

  function retryFloor() {
    state.retrying = true;
    state.stats.retries++;
    state.lantern.fuel = Math.max(state.lantern.fuel, C.LIGHT.fuelMax * 0.5);
    setScreen('play');
    setupFloor();
  }

  // 噴出しそうな発生源が近いか
  function dangerNear() {
    const p = state.player.tile();
    return state.gas.sources.some(
      (s) => s.burst && s.state !== 'idle' && Math.hypot(s.tx - p.x, s.ty - p.y) < 6,
    );
  }

  // 自分からの距離に応じた音量
  function volAt(x, y, range) {
    const d = Math.hypot(x - state.player.x, y - state.player.y);
    return Math.max(0, 1 - d / (range || 600));
  }

  function toggleSound() {
    audio.init();
    audio.setEnabled(!audio.enabled);
    audio.play('click');
    syncButtons();
  }

  // ---- 更新 ----
  function update(dt) {
    // 初めて画面に触れたらスマホ用の配置にする
    if (input.touchMode !== state.lastTouchMode) {
      state.lastTouchMode = input.touchMode;
      layoutButtons();
    }
    syncButtons();
    state.screenTime += dt;
    const ui = (name) => input.pressedButton('ui_' + name);
    const confirmKey = input.wasPressed('Enter') || input.wasPressed('Space');

    audio.update(dt, state.screen === 'play' ? {
      playing: true,
      conc: state.gas.sample(state.player.x, state.player.y),
      lung: state.body.lung,
      moving: Math.hypot(state.player.vx, state.player.vy) > 20,
      running: state.player.running,
      speed: Math.hypot(state.player.vx, state.player.vy) / C.PLAYER.walkSpeed,
    } : { playing: false });

    if (ui('sound')) toggleSound();

    if (state.screen === 'title') {
      updateWorld(dt, false);
      updateTitleCamera(dt);
      if (ui('start') || confirmKey) { audio.init(); audio.play('click'); startGame(); }
      return;
    }
    if (state.screen === 'pause') {
      if (ui('resume') || input.wasPressed('Escape') || input.wasPressed('KeyP')) { audio.play('click'); setScreen('play'); }
      if (ui('title')) { audio.play('click'); toTitle(); }
      return;
    }
    if (state.screen === 'clear') {
      state.time += dt;
      if (ui('again') || (confirmKey && state.screenTime > 1.5)) { audio.play('click'); startGame(); }
      if (ui('title')) { audio.play('click'); toTitle(); }
      return;
    }
    if (state.screen === 'faint') {
      if (ui('retry') || (confirmKey && state.screenTime > 1.2)) { audio.play('click'); retryFloor(); return; }
      if (ui('title')) { audio.play('click'); toTitle(); return; }
    }

    if (state.screen === 'play') {
      if (input.wasPressed('Escape') || input.wasPressed('KeyP') || input.pressedButton('pause')) {
        audio.play('click');
        setScreen('pause');
        return;
      }
      state.stats.time += dt;
      // 開発用の操作
      if (input.wasPressed('KeyG')) state.showGas = !state.showGas;
      if (input.wasPressed('KeyF')) state.showWind = !state.showWind;
      if (input.wasPressed('KeyL')) state.lightOn = !state.lightOn;
      if (input.wasPressed('KeyI')) state.showDebug = !state.showDebug;
      if (input.wasPressed('KeyR')) { startGame(); return; }
      if (input.wasPressed('KeyN')) { goNextFloor(); return; }
      if (input.wasPressed('Tab') || input.wasPressed('KeyM') || input.pressedButton('map')) {
        state.mapView.open = !state.mapView.open;
        audio.play('chalk', 0.5);
      }
      if (input.wasPressed('KeyC')) {
        state.gas.addPuffPx(input.mouse.x + state.camera.x, input.mouse.y + state.camera.y, 24, 1.2);
      }
    }

    if (state.message) {
      state.message.time += dt;
      if (state.message.time > 1.8) {
        const then = state.message.then;
        state.message = null;
        if (then) { then(); return; }
      }
    }

    updatePlay(dt);
  }

  function updatePlay(dt) {
    state.time += dt;
    const body = state.body, p = state.player, inv = state.inventory;
    const conc = state.gas.sample(p.x, p.y);
    const tile = p.tile();
    const inSafe = state.maze.isSafe(tile.x, tile.y);
    updateSafeZone(tile, inSafe);

    // アイテムを使う（数字キー・枠をタップ／クリック・E でチョーク）
    if (body.state !== 'faint' && !state.exiting) {
      for (let i = 0; i < C.ITEMS.slots; i++) {
        if (input.wasPressed('Digit' + (i + 1)) || input.pressedButton('slot' + i)) useItem(i);
      }
      if (input.wasPressed('KeyE')) {
        const ci = inv.find('chalk');
        if (ci >= 0) useItem(ci);
      }
    }

    // アイテムを拾う（近づくと自動で）
    if (body.state !== 'faint') {
      for (const it of state.items) {
        if (it.taken || Math.hypot(it.x - p.x, it.y - p.y) > C.ITEMS.pickupRadius) continue;
        if (inv.add(it.kind)) {
          it.taken = true;
          state.effects.say(p, `${GM.ITEM_DEFS[it.kind].name}を拾った`, '#f0e0b0', 1.4);
          audio.play('pickup');
        } else if (state.time - state.fullMsgTime > 3) {
          state.fullMsgTime = state.time;
          state.effects.say(p, '持ちきれない', '#bbb', 1.2);
        }
      }
    }
    const broke = inv.wearMask(dt, conc);
    if (broke) { state.effects.say(p, broke.text, broke.color, 1.6); audio.play('mask'); }
    p.maskOn = inv.maskOn;

    updateCollapse(dt);

    // 体の状態
    const events = body.update(dt, {
      conc,
      holdInput: state.screen === 'play' && input.holdBreath(),
      running: p.running,
      danger: dangerNear(),
      safe: inSafe,
      mask: inv.maskOn ? C.ITEMS.maskFilter : 1,
    });
    for (const ev of events) {
      state.effects.onEvent(ev, body, p);
      if (ev === 'beat') audio.play('beat', body.hr < 85 ? 0.18 : Math.min(1, 0.25 + (body.hr - 85) / 90));
      else if (ev === 'breath') audio.play('breath', inv.maskOn ? 0.6 : 1);
      else if (ev === 'release') audio.play('release', 0.4 + (1 - body.breath / 100) * 0.6);
      else audio.play(ev);
    }
    if (events.includes('faint')) setScreen('faint');
    state.effects.update(dt);
    hud.update(dt, body);

    // 肺の汚れが動きに表れる
    const fx = body.effects();
    p.speedScale = body.speedScale();
    p.accelScale = (C.PLAYER.accelTime + fx.accelExtra) / C.PLAYER.accelTime;
    state.lantern.lightScale = fx.vision;

    if (!state.exiting) {
      p.update(dt, input, state.maze, { frozen: !body.canMove() || state.screen !== 'play', drift: state.effects.drift(body) });
    }
    state.lantern.update(dt, p, input, state.camera);
    updateWorld(dt, true);

    // 出口に着いたか
    const ex = state.maze.exit;
    const d = Math.hypot(p.x - (ex.x + 0.5) * C.TILE, p.y - (ex.y + 0.5) * C.TILE);
    if (!state.exiting && state.screen === 'play' && d < C.TILE * 0.5) {
      state.exiting = true;
      audio.play('exit');
      if (state.floorIndex >= C.FLOORS.length - 1) {
        setScreen('clear');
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

  // ガス・煙・噴出の音（タイトル画面の背景でも動かす）
  function updateWorld(dt, withSound) {
    state.smoke.update(dt, viewRect());
    state.simAcc += dt;
    let steps = 0;
    while (state.simAcc >= state.gas.dt && steps < 4) {
      state.gas.step();
      state.simAcc -= state.gas.dt;
      steps++;
    }
    if (steps >= 4) state.simAcc = 0;
    if (steps) state.gasRenderer.update();
    if (!withSound) return;
    for (const s of state.gas.sources) {
      if (!s.burst) continue;
      const x = (s.tx + 0.5) * C.TILE, y = (s.ty + 0.5) * C.TILE;
      if (s.state === 'warn') {
        s.bubbleTimer -= dt;
        if (s.bubbleTimer <= 0) { s.bubbleTimer = 0.3; audio.play('bubble', volAt(x, y, 500)); }
      }
      if (s.state === 'burst' && s.prevState !== 'burst') audio.play('burst', volAt(x, y, 650));
      s.prevState = s.state;
    }
  }

  function updateTitleCamera(dt) {
    state.time += dt;
    const mw = state.maze.w * C.TILE, mh = state.maze.h * C.TILE, t = state.time;
    const tx = mw / 2 + Math.sin(t * 0.045) * mw * 0.3 - C.VIEW_W / 2;
    const ty = mh / 2 + Math.cos(t * 0.033) * mh * 0.3 - C.VIEW_H / 2;
    const k = 1 - Math.exp(-dt * 0.8);
    state.camera.x += (tx - state.camera.x) * k;
    state.camera.y += (ty - state.camera.y) * k;
    clampCamera();
  }

  // 安全地帯：新鮮な空気で肺が回復するのは、1か所につき1回だけ
  function updateSafeZone(tile, inSafe) {
    const zones = state.maze.safeZones;
    let idx = -1;
    if (inSafe) {
      idx = zones.findIndex((z) => Math.hypot(z.x - tile.x, z.y - tile.y) <= z.r + 0.5);
      if (idx < 0) idx = 0;
    }
    if (idx >= 0 && idx !== state.safeZoneIn) {
      const z = zones[idx], p = state.player;
      if (!z.used) {
        z.used = true;
        state.body.cleanse(C.BODY.safeCleanse, C.BODY.safeCleanseTime);
        state.effects.say(p, '新鮮な空気……肺が楽になる', '#cfe6f0', 2.2);
        audio.play('cleanse');
      } else {
        state.effects.say(p, '新鮮な空気は、もう残っていない', '#9aa8b0', 1.8);
      }
    }
    state.safeZoneIn = idx;
  }

  function useItem(i) {
    const slot = state.inventory.slots[i];
    const kind = slot && slot.kind;
    const before = slot ? slot.count : 0;
    const res = state.inventory.use(i, state);
    if (!res) return;
    state.effects.say(state.player, res.text, res.color, 1.3);
    const consumed = !state.inventory.slots[i] || state.inventory.slots[i].count < before;
    if (consumed || kind === 'mask') {
      audio.play(kind);
      if (consumed) state.stats.used++;
    } else {
      audio.play('click', 0.5);
    }
  }

  // 落盤：近づくと前兆のあとに通路が崩れる
  function updateCollapse(dt) {
    const c = state.collapse;
    if (!c || c.state === 'done') return;
    const p = state.player, t = p.tile();
    if (c.state === 'idle') {
      if (state.time > C.COLLAPSE.minTime && Math.hypot(t.x - c.x, t.y - c.y) <= C.COLLAPSE.triggerDist) {
        c.state = 'warn';
        c.time = 0;
        state.effects.shake = 0.5;
        state.effects.say(p, 'ゴゴゴ…', '#d8c8a0', 1.5);
        audio.play('rumble');
      }
    } else if (c.state === 'warn') {
      c.time += dt;
      state.effects.shake = Math.max(state.effects.shake, 0.35);
      // 真下にいるときは、離れるまで待つ
      const under = Math.abs(p.x - (c.x + 0.5) * C.TILE) < C.TILE * 0.5 + p.radius &&
        Math.abs(p.y - (c.y + 0.5) * C.TILE) < C.TILE * 0.5 + p.radius;
      if (c.time >= C.COLLAPSE.warnTime && !under) {
        c.state = 'done';
        state.maze.setWall(c.x, c.y);
        state.gas.blockTile(c.x, c.y);
        state.gasRenderer.buildWallDepth();
        state.gasRenderer.buildFlow();
        state.gasRenderer.update();
        GM.drawRubble(state.mapImage, c.x, c.y, state.rubbleRng);
        state.effects.shake = 1;
        state.body.gaspBoost = Math.max(state.body.gaspBoost, 20);
        state.effects.say({ x: (c.x + 0.5) * C.TILE, y: (c.y + 0.5) * C.TILE }, 'ドドドッ！', '#e8d0a0', 1.6);
        audio.play('crash');
        for (let k = 0; k < 30; k++) {
          state.smoke.spawn((c.x + 0.5) * C.TILE, (c.y + 0.5) * C.TILE, 0.2, {
            vx: (Math.random() - 0.5) * 120, vy: (Math.random() - 0.5) * 120, r0: 8, grow: 14, life: 1.6,
          });
        }
      }
    }
  }

  function viewRect() {
    return { x: state.camera.x, y: state.camera.y, w: C.VIEW_W, h: C.VIEW_H };
  }

  function goNextFloor() {
    state.floorIndex = Math.min(C.FLOORS.length - 1, state.floorIndex + 1);
    setupFloor();
  }

  // ---- 描画 ----
  function render() {
    const W = C.VIEW_W, H = C.VIEW_H;
    const title = state.screen === 'title';
    ctx.fillStyle = '#0a0807';
    ctx.fillRect(0, 0, W, H);
    const body = state.body, fx = state.effects;
    const off = title ? { x: 0, y: 0 } : fx.cameraOffset(body);
    const cam = { x: Math.round(state.camera.x + off.x), y: Math.round(state.camera.y + off.y) };
    const view = { x: cam.x, y: cam.y, w: W, h: H };
    const p = state.player;
    const lit = state.lightOn && !title;

    // 心拍の脈動：画面全体を少し拡大する
    ctx.save();
    const z = title ? 1 : fx.zoom();
    if (z !== 1) {
      ctx.translate(W / 2, H / 2);
      ctx.scale(z, z);
      ctx.translate(-W / 2, -H / 2);
    }

    // 地形と足元のもの
    ctx.save();
    ctx.translate(-cam.x, -cam.y);
    ctx.drawImage(state.mapImage, 0, 0);
    GM.drawMarks(ctx, state.marks);
    GM.drawItems(ctx, state.items, view, state.time);
    if (state.collapse && state.collapse.state === 'warn') GM.drawCollapseWarn(ctx, state.collapse, state.time);
    GM.drawExit(ctx, state.maze, state.time);
    GM.drawSources(ctx, state.gas, state.time);
    if (!title) GM.drawPlayer(ctx, p, state.lantern);
    ctx.restore();

    // ガス（①②）
    if (state.showGas) state.gasRenderer.draw(ctx, cam, state.time, lit ? state.lantern.params() : null);

    ctx.save();
    ctx.translate(-cam.x, -cam.y);
    if (!title) {
      // ガスの中でも自分の姿がうっすら見えるように
      ctx.globalAlpha = 0.45;
      GM.drawPlayer(ctx, p, state.lantern);
      ctx.globalAlpha = 1;
    }
    // 煙のかたまり（③）
    if (state.showGas) state.smoke.draw(ctx, view);
    if (lit) state.lightLayer.drawGlow(ctx, state.lantern);
    if (state.showWind) GM.drawWind(ctx, state.gas, view);
    ctx.restore();

    if (!title) {
      // 暗闇
      state.lightLayer.render(ctx, cam, state.maze, state.gas, state.lantern, state.lightOn);
      if (state.lightOn) state.mapView.reveal(state.lightLayer.lightOrigin.x, state.lightLayer.lightOrigin.y, state.lightLayer.lightPolys);

      // 吹き出し・暗闇の中でも見えるもの
      ctx.save();
      ctx.translate(-cam.x, -cam.y);
      GM.drawSafeLight(ctx, state.maze, state.time, view);
      GM.drawItemGlints(ctx, state.items, view, state.time);
      fx.drawTexts(ctx);
      ctx.restore();
    }
    ctx.restore();

    if (title) {
      GM.Screens.drawTitle(ctx, W, H, state.time, input.touchMode);
      GM.Screens.drawButtons(ctx, state.uiButtons, input);
      return;
    }

    // 体の状態による画面効果
    fx.drawOverlay(ctx, W, H, body, { x: p.x - cam.x, y: p.y - cam.y });

    drawFloorLabel();
    if (state.showDebug) drawDebug();
    hud.draw(ctx, W, H, body, state.lantern, state.time);
    if (state.mapView.open && state.screen === 'play') {
      state.mapView.draw(ctx, W, H, { player: p, marks: state.marks, touch: input.touchMode }, state.time, hud.height);
    }
    if (state.screen === 'play') {
      hud.drawSlots(ctx, input, state.inventory, body, state.time);
      drawPauseButton();
      hud.drawTouch(ctx, input, body);
    }
    drawMessage();

    const info = {
      time: state.screenTime, time0: state.stats.time, retries: state.stats.retries,
      floor: floorLabel(state.floorIndex), lung: body.lung, used: state.stats.used,
    };
    if (state.screen === 'pause') GM.Screens.drawPause(ctx, W, H);
    if (state.screen === 'faint') GM.Screens.drawFaint(ctx, W, H, info, state.time);
    if (state.screen === 'clear') GM.Screens.drawClear(ctx, W, H, info, state.time);
    if (state.screen !== 'play' && (state.screen !== 'faint' || state.screenTime > 0.8)) {
      GM.Screens.drawButtons(ctx, state.uiButtons, input);
    }
  }

  function drawPauseButton() {
    const b = input.buttons.pause;
    ctx.save();
    ctx.fillStyle = b.id !== null ? 'rgba(255,255,255,0.18)' : 'rgba(10,8,6,0.65)';
    ctx.fillRect(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h);
    ctx.strokeStyle = 'rgba(220,200,160,0.35)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(b.x - b.w / 2 + 0.5, b.y - b.h / 2 + 0.5, b.w - 1, b.h - 1);
    ctx.fillStyle = '#e8dcb8';
    ctx.fillRect(b.x - 7, b.y - 8, 4, 16);
    ctx.fillRect(b.x + 3, b.y - 8, 4, 16);
    ctx.restore();
  }

  function drawFloorLabel() {
    ctx.save();
    ctx.fillStyle = 'rgba(232,224,204,0.75)';
    ctx.font = 'bold 18px serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(floorLabel(state.floorIndex), 14, 12);
    if (!input.touchMode && state.screen === 'play' && state.stats.time < 40) {
      ctx.font = '12px sans-serif';
      ctx.fillStyle = 'rgba(190,180,160,0.6)';
      ctx.fillText('WASD: 移動  Shift: 走る  Space(長押し): 息止め  マウス: ランタン  1〜4: アイテム  E: 印  Esc: ポーズ', 70, 16);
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
    ctx.fillRect(10, 84, 470, lines.length * 18 + 10);
    ctx.fillStyle = '#e8e0cc';
    ctx.font = '12px monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    lines.forEach((l, k) => ctx.fillText(l, 18, 90 + k * 18));
    ctx.restore();
  }

  function drawMessage() {
    const m = state.message;
    if (!m) return;
    const W = C.VIEW_W, H = C.VIEW_H;
    const t = m.time;
    const a = Math.min(1, t * 3, (1.8 - t) * 3);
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
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;
    if (dt > 0) state.fps += (1 / dt - state.fps) * 0.05;
    // エラーが起きても止まらないようにし、画面の上に内容を出す
    try {
      update(dt);
    } catch (e) {
      reportError(e);
    }
    try {
      render();
    } catch (e) {
      reportError(e);
    }
    if (state.error) drawError();
    input.endFrame();
    requestAnimationFrame(frame);
  }

  function reportError(e) {
    if (!state.error) console.error(e);
    state.error = String((e && e.message) || e);
  }

  function drawError() {
    ctx.save();
    ctx.fillStyle = 'rgba(120,20,10,0.85)';
    ctx.fillRect(0, 0, C.VIEW_W, 26);
    ctx.fillStyle = '#fff';
    ctx.font = '12px monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`エラー: ${state.error}`.slice(0, 120), 8, 13);
    ctx.restore();
  }

  setupFloor();
  GM.state = state; // デバッグ・テスト用
  GM.input = input;
  GM.audio = audio;
  GM.game = { startGame, toTitle, retryFloor, setScreen };
  requestAnimationFrame(frame);
})();
