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

    // 描画（M2）
    RENDER: {
      gasScale: 4, // ガス描画の解像度（1ピクセル = 4px）
      flowScale: 4, // 見た目の流れの速さ（シミュレーションの風に対する倍率）
      flowMax: 36, // 見た目の流れの上限（px/秒）
      flowPeriod: 3, // 流れの模様を作り直す周期（秒）
      wallHaze: 0.45, // 壁の縁にかかるもやの濃さ（隣の床に対する割合）
      wallHazeInner: 0.55, // 壁の奥へ向かうときの減り方
      puffRate: 45, // 煙のかたまりが自然に湧く頻度（毎秒の試行回数）
      puffMax: 320,
    },

    LIGHT: {
      ambient: 74, // 自分の周りの光の半径
      coneLength: 300, // ランタンの光の長さ
      coneHalf: 0.62, // ランタンの光の半分の角度（ラジアン）
      darkness: 0.965, // 光の届かない場所の暗さ
      gasAbsorb: 0.02, // ガスによる光の吸収（濃度1で1pxあたり）
      tauMax: 2.4, // 吸収の合計がこの値を超えると光が届かない
      fuelMax: 100,
      fuelDrain: 100 / 300, // 毎秒（5分で切れる）
      lowFuelScale: 0.5, // 燃料切れのときの光の大きさ
      exitRadius: 130, // 出口から差し込む光
    },

    // 体の状態（M3）
    BODY: {
      restHr: 70, // 安静時の心拍数
      maxHr: 180,
      holdDrain: 100 / 12, // 息止め中に呼吸ゲージが減る速さ（毎秒、心拍90以下）
      holdHrFactor: 0.0117, // 心拍が90を超えた分だけ減りが速くなる（150bpmで1.7倍）
      breathRecover: 22, // 息止めをやめているときの回復（毎秒）
      gaspTime: 1.0, // 大きく吸い込む動作の長さ（操作できない）
      coughTime: 2.0, // その後のむせ込み（移動50%・息止め不可）
      gaspIntake: 4, // 大きく吸い込んだときの吸引量（普段の何倍か）
      gaspRefill: 45, // 吸い込んだあとの呼吸ゲージ
      gaspHr: 35, // 吸い込んだ直後の心拍の上乗せ
      releaseIntake: 1.5, // 自分で息止めをやめたときの深呼吸（止めた長さに比例して最大 +150%）
      respRate: 14, // 安静時の呼吸数（回/分）
      intake: 6, // 1回の呼吸で肺ゲージが増える量（濃度1のとき）
      harmlessConc: 0.05, // これ以下の濃度は害がない
      cleanConc: 0.12, // これ以下の濃度で呼吸すると肺が回復する
      lungRecover: 0.6, // 肺の回復速度（毎秒）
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
