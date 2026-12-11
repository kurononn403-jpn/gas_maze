// 調整用の数値をここに集める（docs/DESIGN.md の数値と対応）
(function () {
  const GM = (window.GM = window.GM || {});

  GM.CONFIG = {
    TILE: 32, // 1タイルのピクセル数
    SUB: 4, // 1タイルあたりのガスセル分割数（1セル = 8px）
    VIEW_W: 960,
    VIEW_H: 640,
    SIM_HZ: 30, // ガスシミュレーションの更新頻度

    // 階層ごとの設定（最初の階層が最も深い）
    FLOORS: [
      { w: 41, h: 31, sources: 5, bursts: 0, base: 0.3 },
      { w: 47, h: 35, sources: 6, bursts: 1, base: 0.35 },
      { w: 55, h: 39, sources: 7, bursts: 2, base: 0.4 },
      { w: 63, h: 45, sources: 8, bursts: 3, base: 0.45 },
      { w: 71, h: 51, sources: 9, bursts: 4, base: 0.5 },
    ],

    MAZE: {
      loopChance: 0.1, // 迷路の壁を追加で壊して周回路を作る確率
      erosionPasses: 1, // 壁の切れ端を削る回数
      erosionChance: 0.5,
      rooms: 4, // 広間の数（階層サイズに応じて増える）
    },

    GAS: {
      diffusion: 0.18, // 1ステップあたりの拡散係数（安定のため 0.24 未満）
      diffusionIters: 2, // 1ステップの拡散回数
      decay: 0.003, // 全体の自然減衰（毎秒の割合）
      heightBeta: 0.35, // 高さによる偏り（大きいほど低地に溜まる）
      windBase: 0.25, // 洞窟全体に吹く出口向きの弱い風（セル/秒）
      windExit: 3.0, // 出口付近の風の強さ（セル/秒）
      windRange: 14, // 出口の風が届く距離（タイル）
      exitRadius: 3, // 出口でガスが抜ける範囲（タイル）
      exitDecay: 1.5, // 出口でガスが抜ける速さ（毎秒の割合）
      sourceRadius: 4, // 発生源の半径（セル）
      safeStartRadius: 5, // スタート地点の周りのガスが薄い範囲（タイル）
      burstPeriod: [9, 15], // 噴出の周期（秒）
      burstWarn: 2.0, // 噴出の前兆（秒）
      burstAmount: 6.0, // 噴出1回あたりにセルへ加える量（合計ではなく強さ）
      maxConc: 1.2,
    },

    PLAYER: {
      radius: 9,
      walkSpeed: 110, // px/秒
      runSpeed: 175,
      accelTime: 0.1, // 最高速度に達するまでの秒数（M3で肺ゲージに応じて延びる）
      decelTime: 0.08,
    },
  };
})();
