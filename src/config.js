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
      // safe: 安全地帯の数、items: アイテムの数、burstScale: 噴出の周期の倍率（小さいほど頻繁）
      { w: 41, h: 31, sources: 5, bursts: 0, base: 0.3, safe: 2, items: 7, burstScale: 1 },
      { w: 47, h: 35, sources: 6, bursts: 1, base: 0.35, safe: 2, items: 8, burstScale: 1 },
      { w: 55, h: 39, sources: 7, bursts: 2, base: 0.4, safe: 2, items: 9, burstScale: 0.9 },
      { w: 63, h: 45, sources: 8, bursts: 3, base: 0.45, safe: 1, items: 10, burstScale: 0.8 },
      { w: 71, h: 51, sources: 9, bursts: 4, base: 0.5, safe: 1, items: 11, burstScale: 0.7 },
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
      ambient: 135, // 自分の周りの光の半径
      coneLength: 440, // ランタンの光の長さ
      coneHalf: 0.74, // ランタンの光の半分の角度（ラジアン）
      darkness: 0.94, // 光の届かない場所の暗さ
      gasAbsorb: 0.02, // ガスによる光の吸収（濃度1で1pxあたり）
      tauMax: 2.4, // 吸収の合計がこの値を超えると光が届かない
      fuelMax: 100,
      fuelDrain: 100 / 300, // 毎秒（5分で切れる）
      lowFuelScale: 0.5, // 燃料切れのときの光の大きさ
      exitRadius: 130, // 出口から差し込む光
      safeRadius: 95, // 安全地帯の天井から差し込む光
    },

    // アイテム（M4）
    ITEMS: {
      slots: 4,
      maxStack: 3,
      chalkPerPickup: 8, // チョーク1本で書ける回数
      chalkMax: 24,
      pickupRadius: 20,
      weights: { fuel: 0.2, oxygen: 0.22, salts: 0.18, mask: 0.14, chalk: 0.26 },
      maskFilter: 0.4, // マスクを着けているときの吸い込み倍率（-60%）
      maskWear: 3.0, // ガスの中でのマスクの消耗（濃度1で毎秒）
      oxygenTime: 8, // 酸素缶：息が減らず、ガスを吸わない時間（秒）
      saltsLung: 20, // 気付け薬：肺ゲージが減る量
      saltsHr: 25, // 気付け薬：心拍が落ち着く量
      fuelAmount: 60, // ランタン燃料：回復量
    },

    // 落盤（M4）
    COLLAPSE: {
      triggerDist: 4, // 近づくと崩れ始める距離（タイル）
      minTime: 15, // 階層に入ってからこの秒数までは起きない
      warnTime: 1.6, // 前兆（揺れ）の長さ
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
      intake: 5, // 1回の呼吸で肺ゲージが増える量（濃度1のとき）
      harmlessConc: 0.1, // これ以下の濃度は害がない
      cleanConc: 0.12, // これ以下の濃度で呼吸すると肺が回復する
      lungRecover: 0, // 自然な肺の回復（毎秒）。0 = 回復しない（安全地帯と気付け薬だけ）
      safeCleanse: 35, // 安全地帯の新鮮な空気で肺ゲージが減る量（1か所につき1回だけ）
      safeCleanseTime: 3, // その回復にかかる秒数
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
