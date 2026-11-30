// INKBLADE — Isolated Arcade Ladder Mode (5-Stage Gauntlet Wrapper)
// Strictly wraps GameEngine match lifecycle without touching combat logic, data.js, or AI tuning.
(function (root) {
  'use strict';
  const IB = (root.InkBlade = root.InkBlade || {});

  const DIFFICULTY_CURVE = ['rookie', 'rookie', 'master', 'master', 'demon'];
  const TOTAL_STAGES = 5;

  // Character-voiced stage opening taunts (8 distinct fighters)
  const OPPONENT_TAUNTS = {
    kaze: 'Steel speaks louder than titles. Draw your blade and face the gale!',
    tetsu: 'My iron club shatters steel and pride alike. Brace yourself!',
    hotaru: 'Blink once and my twin kunai already found your shadow.',
    suzaku: 'No trespasser crosses the crimson shrine gate unscathed.',
    yuki: 'Beneath falling snow, every reckless strike freezes still.',
    genjo: 'Hear the six rings chime—let this staff test the stillness of your mind.',
    tsubaki: 'Mind the iron ribs behind the silk—one flick of my fan turns the gale.',
    gin: 'Step within bowshot and the silver moon has already claimed your mark.',
  };

  // Exclusive champion epilogue quotes shown on the 制覇 Ladder Clear screen
  const CHAMPION_EPILOGUES = {
    kaze: {
      en: 'The gale settles, yet the ronin road never ends. Onward, wind and steel.',
      jp: '風は止まず、墨刃の旅路はなお続く。',
    },
    tetsu: {
      en: 'Five trials, five shattered guards. Not even demons move an iron mountain.',
      jp: '五戦完勝、鬼神も不動の鉄山を揺らせず。',
    },
    hotaru: {
      en: 'Five masters felled before the lantern wax cooled. Shadow always strikes first.',
      jp: '灯火の揺らぐ間に五関制覇。影は常に先をゆく。',
    },
    suzaku: {
      en: 'Order returns to all four sanctuaries. None shall breach the ward again.',
      jp: '四社の結界ここに全し。神域の静寂は守られた。',
    },
    yuki: {
      en: 'When the blizzard clears, only pure bladework remains across the white field.',
      jp: '吹雪晴れて白銀のみ残る。氷月の極み、ここに成れり。',
    },
    genjo: {
      en: 'Six bronze rings fall silent across the sanctuaries. Clarity outlasts every storm.',
      jp: '六環静まりて心鏡澄む。金剛の禅、ここに極まれり。',
    },
    tsubaki: {
      en: 'With a snap of iron ribs, every storm bows like petals before the court.',
      jp: '鉄扇一閃、五関の嵐も椿の花吹雪に伏す。',
    },
    gin: {
      en: 'Five challengers, five unbroken strings. Beneath the silver moon, no arrow strays.',
      jp: '五関を貫き弦音静まる。銀月の弓、一矢の迷いもなし。',
    },
  };

  class LadderController {
    constructor(game) {
      this.game = game;
      this.active = false;
      this.completed = false;
      this.playerIdx = 0;
      this.stageIndex = 0; // 0..4
      this.roster = [];
      this.startTimeMs = 0;
      this.elapsedMs = 0;
      this.totalRoundsWon = 0;
      this.totalRoundsLost = 0;
      this.retries = 0;
      this.stageResults = [];
      this._stageRecorded = false;
    }

    buildRoster(playerIdx) {
      const fighterCount = IB.FIGHTERS.length;
      const stageCount = IB.STAGES.length;
      const others = [];
      for (let offset = 1; offset < fighterCount; offset++) {
        others.push((playerIdx + offset) % fighterCount);
      }
      // 5-stage Ladder from 8-fighter roster (zero duplicate opponents):
      // Stages 1-3: first 3 distinct rivals (playerIdx+1, +2, +3 mod 8);
      // Stage 4: Shadow Mirror Trial (player's own style, ink-shadowed P2);
      // Stage 5: Final Boss rival (playerIdx+4 mod 8, Demon AI @ Frostbound Torii).
      const opponentOrder =
        others.length >= 4
          ? [others[0], others[1], others[2], playerIdx, others[3]]
          : [others[0], others[1], others[2], others[0], others[2]];
      const stageOrder =
        stageCount >= 4
          ? [0, 1, 2, 0, 3]
          : [0, 1 % stageCount, 2 % stageCount, 0, 1 % stageCount];
      const titles = ['FIRST TRIAL', 'SECOND TRIAL', 'THIRD TRIAL', 'SHADOW MIRROR', 'FINAL BOSS'];
      return opponentOrder.map((oppIdx, i) => {
        const opp = IB.FIGHTERS[oppIdx] || IB.FIGHTERS[0];
        const isMirror = i === 3 && oppIdx === playerIdx;
        return {
          stageNum: i + 1,
          totalStages: TOTAL_STAGES,
          opponentIdx: oppIdx,
          stageIdx: stageOrder[i],
          difficulty: DIFFICULTY_CURVE[i],
          title: titles[i],
          isMirror,
          taunt: isMirror
            ? `I am the ink shadow of ${opp.name}. Surpass yourself or fall!`
            : OPPONENT_TAUNTS[opp.id] || 'Show me the edge of your blade!',
        };
      });
    }

    getCurrentEntry() {
      if (!this.active || !this.roster.length) return null;
      return this.roster[this.stageIndex] || null;
    }

    getNextEntry() {
      if (!this.active || this.stageIndex + 1 >= this.roster.length) return null;
      return this.roster[this.stageIndex + 1];
    }

    getHudStatus() {
      if (!this.active) return null;
      const entry = this.getCurrentEntry();
      if (!entry) return null;
      return {
        active: true,
        stageNum: entry.stageNum,
        totalStages: TOTAL_STAGES,
        difficulty: entry.difficulty,
        title: entry.title,
        opponentIdx: entry.opponentIdx,
        isMirror: !!entry.isMirror,
        taunt: entry.taunt,
      };
    }

    start(playerIdx) {
      this.playerIdx = typeof playerIdx === 'number' ? playerIdx : 0;
      this.active = true;
      this.completed = false;
      this.stageIndex = 0;
      this.roster = this.buildRoster(this.playerIdx);
      this.startTimeMs = performance.now();
      this.elapsedMs = 0;
      this.totalRoundsWon = 0;
      this.totalRoundsLost = 0;
      this.retries = 0;
      this.stageResults = [];
      this._stageRecorded = false;
      this.launchCurrentStage();
    }

    launchCurrentStage() {
      const entry = this.getCurrentEntry();
      if (!entry) return;
      this._stageRecorded = false;

      const g = this.game;
      // Ensure zero cross-match residual state before launching fresh Bo3
      g.keysDown.clear();
      g.prevInput = [{}, {}];
      g.accumulator = 0;
      g.lastTime = performance.now();
      if (IB.sound && IB.sound.setPaused) IB.sound.setPaused(false);
      if (g.renderer) {
        g.renderer.camZoom = 1;
        g.renderer.camX = IB.CONFIG.STAGE_W * 0.5;
        g.renderer.camY = IB.CONFIG.STAGE_H * 0.5;
      }

      g.ladderStatus = this.getHudStatus();
      g.startMatch('cpu', this.playerIdx, entry.opponentIdx, entry.stageIdx, entry.difficulty);
    }

    handleMatchOver(g) {
      if (!this.active) return null;
      const entry = this.getCurrentEntry();
      if (!entry) return null;

      const playerWon = g.winnerIdx === 0;
      const p1Wins = g.wins[0];
      const p2Wins = g.wins[1];

      if (playerWon) {
        if (!this._stageRecorded) {
          this._stageRecorded = true;
          this.totalRoundsWon += p1Wins;
          this.totalRoundsLost += p2Wins;
          this.stageResults.push({
            stageNum: entry.stageNum,
            opponentIdx: entry.opponentIdx,
            stageIdx: entry.stageIdx,
            difficulty: entry.difficulty,
            p1Wins,
            p2Wins,
          });
        }

        if (this.stageIndex >= TOTAL_STAGES - 1) {
          this.completed = true;
          this.elapsedMs = Math.max(0, performance.now() - this.startTimeMs);
          g.ladderStatus = this.getHudStatus();
          const champ = IB.FIGHTERS[this.playerIdx] || IB.FIGHTERS[0];
          const epi = CHAMPION_EPILOGUES[champ.id] || {
            en: 'Five challengers vanquished. The legend of Inkblade endures.',
            jp: '五関制覇、墨刃の伝説はここに極まる。',
          };
          return {
            type: 'ladderClear',
            playerIdx: this.playerIdx,
            elapsedMs: this.elapsedMs,
            totalRoundsWon: this.totalRoundsWon,
            totalRoundsLost: this.totalRoundsLost,
            retries: this.retries,
            stageResults: this.stageResults.slice(),
            rank: this.retries === 0 ? '極 S' : this.retries <= 2 ? '優 A' : '良 B',
            epilogue: epi.en,
            epilogueJp: epi.jp,
          };
        }

        return {
          type: 'stageWin',
          entry,
          nextEntry: this.getNextEntry(),
          p1Wins,
          p2Wins,
        };
      }

      return {
        type: 'stageLoss',
        entry,
        p1Wins,
        p2Wins,
      };
    }

    nextStage() {
      if (!this.active || this.completed) return false;
      if (this.stageIndex >= TOTAL_STAGES - 1) return false;
      this.stageIndex++;
      this.launchCurrentStage();
      return true;
    }

    retryStage() {
      if (!this.active) return false;
      this.retries++;
      this.launchCurrentStage();
      return true;
    }

    abort() {
      this.active = false;
      this.completed = false;
      this.stageIndex = 0;
      this.roster = [];
      this.stageResults = [];
      this._stageRecorded = false;
      if (this.game) {
        this.game.ladderStatus = null;
      }
    }

    static formatElapsed(ms) {
      const totalSec = Math.max(0, Math.floor((ms || 0) / 1000));
      const mins = Math.floor(totalSec / 60);
      const secs = totalSec % 60;
      return String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
    }
  }

  IB.LadderController = LadderController;
})(window);
