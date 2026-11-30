// INKBLADE — Isolated Combo Trials Mode (24 Verified Trials: 8 Fighters x 3 Tiers)
// Pure external observer/hook over GameEngine without touching combat logic, fighter.js, or game.js.
(function (root) {
  'use strict';
  const IB = (root.InkBlade = root.InkBlade || {});

  const STORAGE_KEY = 'inkblade_combo_trials_v1';

  // P1 input labels for each move key
  const MOVE_INPUT_LABELS = {
    light: 'F',
    light2: 'F',
    heavy: 'G',
    crouchLight: 'S+F',
    crouchHeavy: 'S+G',
    airLight: 'AIR+F',
    airHeavy: 'AIR+G',
    throwMove: 'F+G',
    specialN: 'R',
    specialF: 'FWD+R',
    specialU: 'W+R',
    super: 'S+R',
  };

  // 3 escalating real combos per fighter (all verified continuous hitstun combos)
  IB.COMBO_TRIALS = {
    kaze: [
      {
        id: 'kaze-1',
        num: 1,
        tier: 'BASIC',
        tierJp: '入門',
        name: 'Iaido Flash Chain',
        nameJp: '居合連斬',
        tip: 'Tap F → F cleanly, then cancel on hit into Forward + R.',
        startGap: 88,
        steps: ['light', 'light2', 'specialF'],
      },
      {
        id: 'kaze-2',
        num: 2,
        tier: 'CHAIN',
        tierJp: '熟練',
        name: 'Gale Wave Cancel',
        nameJp: '風波連破',
        tip: 'Link Quick Slash into Heavy Cleaver (F → G), then cancel into Gale Wave (R).',
        startGap: 88,
        steps: ['light', 'heavy', 'specialN'],
      },
      {
        id: 'kaze-3',
        num: 3,
        tier: 'MASTER',
        tierJp: '極意',
        name: 'Crimson Tempest Finale',
        nameJp: '紅蓮奥義連',
        tip: 'Full 4-hit chain: F → F → G, then cancel Heavy into S + R Super Art!',
        startGap: 86,
        steps: ['light', 'light2', 'heavy', 'super'],
      },
    ],
    tetsu: [
      {
        id: 'tetsu-1',
        num: 1,
        tier: 'BASIC',
        tierJp: '入門',
        name: 'Iron Bull Rush',
        nameJp: '鉄山突貫',
        tip: 'Chain two club strikes (F → F), then cancel into Bull Charge (Forward + R).',
        startGap: 92,
        steps: ['light', 'light2', 'specialF'],
      },
      {
        id: 'tetsu-2',
        num: 2,
        tier: 'CHAIN',
        tierJp: '熟練',
        name: 'Earthquake Sweep',
        nameJp: '地鳴鉄薙',
        tip: 'Two standing strikes into Iron Sweep (S + G) for a crushing knockdown.',
        startGap: 92,
        steps: ['light', 'light2', 'crouchHeavy'],
      },
      {
        id: 'tetsu-3',
        num: 3,
        tier: 'MASTER',
        tierJp: '極意',
        name: 'Mountain Breaker Art',
        nameJp: '崩山極意',
        tip: 'Chain F → F → G (Oni Smash), then unleash Mountain Breaker (S + R)!',
        startGap: 90,
        steps: ['light', 'light2', 'heavy', 'super'],
      },
    ],
    hotaru: [
      {
        id: 'hotaru-1',
        num: 1,
        tier: 'BASIC',
        tierJp: '入門',
        name: 'Kunai Fan Flurry',
        nameJp: '苦無連撃',
        tip: 'Rapid twin slashes (F → F) cancelled straight into Kunai Fan (R).',
        startGap: 84,
        steps: ['light', 'light2', 'specialN'],
      },
      {
        id: 'hotaru-2',
        num: 2,
        tier: 'CHAIN',
        tierJp: '熟練',
        name: 'Smoke Ambush Blitz',
        nameJp: '煙斬奇襲',
        tip: 'Chain F → F → G, then teleport-strike behind with Forward + R!',
        startGap: 82,
        steps: ['light', 'light2', 'heavy', 'specialF'],
      },
      {
        id: 'hotaru-3',
        num: 3,
        tier: 'MASTER',
        tierJp: '極意',
        name: 'Shadow Blossom Art',
        nameJp: '影桜奥義',
        tip: 'Full kunoichi flurry (F → F → G) cancelled into Shadow Blossom (S + R)!',
        startGap: 82,
        steps: ['light', 'light2', 'heavy', 'super'],
      },
    ],
    suzaku: [
      {
        id: 'suzaku-1',
        num: 1,
        tier: 'BASIC',
        tierJp: '入門',
        name: 'Vaulting Halberd',
        nameJp: '穿槍連撃',
        tip: 'Chain long-reach naginata pokes (F → F) into Vaulting Thrust (Forward + R).',
        startGap: 92,
        steps: ['light', 'light2', 'specialF'],
      },
      {
        id: 'suzaku-2',
        num: 2,
        tier: 'CHAIN',
        tierJp: '熟練',
        name: 'Spirit Talisman Seal',
        nameJp: '霊符封殺',
        tip: 'Cancel Reverse Cut into Spirit Talisman (R) at close range to extend hitstun.',
        startGap: 88,
        steps: ['light', 'light2', 'specialN'],
      },
      {
        id: 'suzaku-3',
        num: 3,
        tier: 'MASTER',
        tierJp: '極意',
        name: 'Phoenix Halberd Art',
        nameJp: '朱雀奥義',
        tip: 'Chain F → F → G (Crimson Halberd), then cancel into Phoenix Halberd (S + R)!',
        startGap: 90,
        steps: ['light', 'light2', 'heavy', 'super'],
      },
    ],
    yuki: [
      {
        id: 'yuki-1',
        num: 1,
        tier: 'BASIC',
        tierJp: '入門',
        name: 'Whiteout Sweep Chain',
        nameJp: '白銀連薙',
        tip: 'Link Frost Cut → Snow Arc (F → F) into Whiteout Sweep (Forward + R).',
        startGap: 92,
        steps: ['light', 'light2', 'specialF'],
      },
      {
        id: 'yuki-2',
        num: 2,
        tier: 'CHAIN',
        tierJp: '熟練',
        name: 'Blizzard Reap Sweep',
        nameJp: '吹雪刈連',
        tip: 'Chain Frost Cut → Snow Arc (F → F), then sweep low with Blizzard Reap (S + G).',
        startGap: 90,
        steps: ['light', 'light2', 'crouchHeavy'],
      },
      {
        id: 'yuki-3',
        num: 3,
        tier: 'MASTER',
        tierJp: '極意',
        name: 'Absolute Blizzard Art',
        nameJp: '白銀絶奥義',
        tip: 'Chain F → F → G, then cancel into Absolute Blizzard Super Art (S + R)!',
        startGap: 90,
        steps: ['light', 'light2', 'heavy', 'super'],
      },
    ],
    genjo: [
      {
        id: 'genjo-1',
        num: 1,
        tier: 'BASIC',
        tierJp: '入門',
        name: 'Lotus Vault Chain',
        nameJp: '蓮衝連打',
        tip: 'Strike twice with the shakujo (F → F), then lunge with Lotus Vault (Forward + R).',
        startGap: 92,
        steps: ['light', 'light2', 'specialF'],
      },
      {
        id: 'genjo-2',
        num: 2,
        tier: 'CHAIN',
        tierJp: '熟練',
        name: 'Resonant Ring Seal',
        nameJp: '響輪連封',
        tip: 'Link Staff Jab → Twin Ring Strike (F → F), then release Resonant Ring Wave (R).',
        startGap: 88,
        steps: ['light', 'light2', 'specialN'],
      },
      {
        id: 'genjo-3',
        num: 3,
        tier: 'MASTER',
        tierJp: '極意',
        name: 'Vajra Mandala Art',
        nameJp: '金剛輪奥義',
        tip: 'Full 4-hit ascetic sequence: F → F → G cancelled into Vajra Mandala (S + R)!',
        startGap: 90,
        steps: ['light', 'light2', 'heavy', 'super'],
      },
    ],
    tsubaki: [
      {
        id: 'tsubaki-1',
        num: 1,
        tier: 'BASIC',
        tierJp: '入門',
        name: 'Whirling Fan Chain',
        nameJp: '旋扇連舞',
        tip: 'Snap twice with the tessen (F → F), then dash-cancel into Whirling Fan Rush (Forward + R).',
        startGap: 88,
        steps: ['light', 'light2', 'specialF'],
      },
      {
        id: 'tsubaki-2',
        num: 2,
        tier: 'CHAIN',
        tierJp: '熟練',
        name: 'Petal Gust Cancel',
        nameJp: '花嵐連撃',
        tip: 'Link Fan Snap → Iron Fan Cleave (F → G), then cancel straight into Petal Gust (R).',
        startGap: 86,
        steps: ['light', 'heavy', 'specialN'],
      },
      {
        id: 'tsubaki-3',
        num: 3,
        tier: 'MASTER',
        tierJp: '極意',
        name: 'Camellia Vortex Art',
        nameJp: '椿嵐奥義連',
        tip: 'Weave F → F → G cleanly, then unleash Camellia Vortex Super Art (S + R)!',
        startGap: 86,
        steps: ['light', 'light2', 'heavy', 'super'],
      },
    ],
    gin: [
      {
        id: 'gin-1',
        num: 1,
        tier: 'BASIC',
        tierJp: '入門',
        name: 'Silver Arrow Chain',
        nameJp: '銀矢連射',
        tip: 'Connect Arrow Jab → Bow Limb Whip (F → F), then loose a point-blank Silver Arrow (R).',
        startGap: 88,
        steps: ['light', 'light2', 'specialN'],
      },
      {
        id: 'gin-2',
        num: 2,
        tier: 'CHAIN',
        tierJp: '熟練',
        name: 'Falcon Piercing Rush',
        nameJp: '隼貫連撃',
        tip: 'Drive F → F → G (Silver Piercer), then cancel into Falcon Piercing Lunge (Forward + R)!',
        startGap: 88,
        steps: ['light', 'light2', 'heavy', 'specialF'],
      },
      {
        id: 'gin-3',
        num: 3,
        tier: 'MASTER',
        tierJp: '極意',
        name: 'Silver Moon Art',
        nameJp: '銀月奥義連',
        tip: 'Full 4-hit marksman chain: F → F → G cancelled into Silver Moon Barrage (S + R)!',
        startGap: 88,
        steps: ['light', 'light2', 'heavy', 'super'],
      },
    ],
  };

  function describeStep(fighterData, moveKey) {
    const m = fighterData && fighterData.moves ? fighterData.moves[moveKey] : null;
    return {
      moveKey,
      input: MOVE_INPUT_LABELS[moveKey] || moveKey.toUpperCase(),
      name: m ? m.name : moveKey,
      kanji: m ? m.kanji : '技',
    };
  }

  class TrialsController {
    constructor(game, callbacks) {
      this.game = game;
      this.callbacks = callbacks || {};
      this.active = false;
      this.fighterIdx = 0;
      this.trialIdx = 0;
      this.stepIndex = 0;
      this.trialClearedNow = false;
      this.clearTimer = 0;
      this.clearDamage = 0;
      this.stepFlashTimer = 0;
      this.failFlashTimer = 0;
      this.lastCountedMoveInstance = -1;
      this.moveInstanceSeq = 0;
      this.completed = this._loadProgress();
      this._hookInstalled = false;
      this.attach(game);
    }

    _loadProgress() {
      const out = {};
      try {
        const raw = root.localStorage && root.localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            for (const k of Object.keys(parsed)) {
              if (parsed[k]) out[k] = true;
            }
          }
        }
      } catch (_e) {
        // Ignore storage restrictions in private/headless contexts
      }
      return out;
    }

    _saveProgress() {
      try {
        if (root.localStorage) {
          root.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.completed));
        }
      } catch (_e) {
        // Ignore storage errors
      }
    }

    getTrialsForFighter(fighterIdx) {
      const f = IB.FIGHTERS[fighterIdx] || IB.FIGHTERS[0];
      return IB.COMBO_TRIALS[f.id] || [];
    }

    getCurrentTrial() {
      const list = this.getTrialsForFighter(this.fighterIdx);
      return list[this.trialIdx] || list[0] || null;
    }

    isCompleted(trialId) {
      return !!this.completed[trialId];
    }

    getFighterCompletion(fighterIdx) {
      const list = this.getTrialsForFighter(fighterIdx);
      let done = 0;
      for (let i = 0; i < list.length; i++) {
        if (this.completed[list[i].id]) done++;
      }
      return { done, total: list.length };
    }

    getTotalCompletion() {
      let done = 0;
      let total = 0;
      for (let i = 0; i < IB.FIGHTERS.length; i++) {
        const c = this.getFighterCompletion(i);
        done += c.done;
        total += c.total;
      }
      return { done, total };
    }

    describeSteps(fighterIdx, trial) {
      const f = IB.FIGHTERS[fighterIdx] || IB.FIGHTERS[0];
      if (!trial) return [];
      return trial.steps.map((k) => describeStep(f, k));
    }

    getHudStatus() {
      if (!this.active) return null;
      const f = IB.FIGHTERS[this.fighterIdx] || IB.FIGHTERS[0];
      const list = this.getTrialsForFighter(this.fighterIdx);
      const trial = this.getCurrentTrial();
      if (!trial) return null;
      return {
        active: true,
        fighterIdx: this.fighterIdx,
        fighterId: f.id,
        fighterName: f.name,
        fighterKanji: f.kanji,
        trialIdx: this.trialIdx,
        trialNum: trial.num,
        trialTotal: list.length,
        trialId: trial.id,
        tier: trial.tier,
        tierJp: trial.tierJp,
        name: trial.name,
        nameJp: trial.nameJp,
        tip: trial.tip,
        steps: this.describeSteps(this.fighterIdx, trial),
        stepIndex: this.stepIndex,
        completed: !!this.completed[trial.id],
        clearedNow: this.trialClearedNow,
        clearTimer: this.clearTimer,
        clearDamage: this.clearDamage,
        stepFlashTimer: this.stepFlashTimer,
        failFlashTimer: this.failFlashTimer,
      };
    }

    attach(game) {
      if (!game || this._hookInstalled) return;
      this._hookInstalled = true;
      const self = this;
      const origFixedUpdate = game.fixedUpdate.bind(game);

      game.fixedUpdate = function () {
        if (!self.active || game.screen !== 'playing') {
          origFixedUpdate();
          return;
        }

        const p1 = game.fighters[0];
        const p2 = game.fighters[1];
        const prevCombo = p2 ? p2.comboCount : 0;
        const prevMoveKey = p1 ? p1.currentMoveKey : null;
        const prevMoveFrame = p1 ? p1.moveFrame : 0;
        let prevP1ProjCount = 0;
        for (let i = 0; i < game.projectiles.length; i++) {
          if (game.projectiles[i].owner === p1) prevP1ProjCount++;
        }

        origFixedUpdate();

        self._evaluateTick(p1, p2, prevCombo, prevMoveKey, prevMoveFrame, prevP1ProjCount);
      };
    }

    _evaluateTick(p1, p2, prevCombo, prevMoveKey, prevMoveFrame, prevP1ProjCount) {
      const trial = this.getCurrentTrial();
      if (!trial || !p1 || !p2) return;

      // Track distinct attack instances (handles same-move retries cleanly)
      if (p1.state === 'attack' && p1.currentMoveKey) {
        if (p1.currentMoveKey !== prevMoveKey || p1.moveFrame < prevMoveFrame) {
          this.moveInstanceSeq++;
        }
      }

      if (this.stepFlashTimer > 0) this.stepFlashTimer--;
      if (this.failFlashTimer > 0) this.failFlashTimer--;
      if (this.clearTimer > 0) this.clearTimer--;

      // Keep P1 Spirit topped up to 100% between attempts for instant Super trials
      if (
        this.stepIndex === 0 &&
        !this.trialClearedNow &&
        p1.state !== 'attack' &&
        p1.meter < IB.CONFIG.MAX_METER
      ) {
        p1.meter = IB.CONFIG.MAX_METER;
      }

      // Count current P1 projectiles to detect projectile hits
      let curP1ProjCount = 0;
      for (let i = 0; i < this.game.projectiles.length; i++) {
        if (this.game.projectiles[i].owner === p1) curP1ProjCount++;
      }

      // Detect a new hit landed on dummy P2
      if (p2.comboCount > prevCombo) {
        let landedKey = null;
        if (
          p1.state === 'attack' &&
          p1.currentMove &&
          !p1.currentMove.projectile &&
          p1.moveHasHit &&
          this.lastCountedMoveInstance !== this.moveInstanceSeq
        ) {
          landedKey = p1.currentMoveKey;
          this.lastCountedMoveInstance = this.moveInstanceSeq;
        } else if (curP1ProjCount < prevP1ProjCount) {
          landedKey = 'specialN';
        } else {
          landedKey = p1.currentMoveKey || prevMoveKey;
        }

        // If a previous clear just finished, allow starting a fresh replay seamlessly
        if (this.trialClearedNow && p2.comboCount === 1) {
          this.trialClearedNow = false;
          this.stepIndex = 0;
        }

        if (!this.trialClearedNow && landedKey) {
          const expected = trial.steps[this.stepIndex];
          const isContinuous = this.stepIndex === 0 || p2.comboCount >= this.stepIndex + 1;

          if (landedKey === expected && isContinuous) {
            this.stepIndex++;
            this.stepFlashTimer = 20;
            this.failFlashTimer = 0;

            if (this.stepIndex >= trial.steps.length) {
              this.trialClearedNow = true;
              this.clearTimer = 150;
              this.clearDamage = p2.comboDamage;
              this.completed[trial.id] = true;
              this._saveProgress();

              IB.sound.victory();
              IB.vfx.spawnRing(p2.x, p2.y - 75, 195, '#E8B84B', 8, 22);
              IB.vfx.spawnStamp(640, 268, '達', 'TRIAL CLEAR!', '#E8B84B');
              this.game.showBanner(
                'TRIAL CLEAR!',
                '試練達成',
                `${trial.name.toUpperCase()}  ·  ${p2.comboDamage} DMG`,
                105
              );
              if (this.callbacks.onUpdate) this.callbacks.onUpdate('clear', this.getHudStatus());
            } else {
              IB.sound.uiClick();
              if (this.callbacks.onUpdate) this.callbacks.onUpdate('step', this.getHudStatus());
            }
          } else if (landedKey === trial.steps[0] && p2.comboCount === 1) {
            this.stepIndex = 1;
            this.stepFlashTimer = 18;
            this.failFlashTimer = 0;
            IB.sound.uiClick();
          } else {
            this.stepIndex = 0;
            this.failFlashTimer = 24;
          }
        }
      }

      // Detect combo drop mid-sequence
      if (
        this.stepIndex > 0 &&
        !this.trialClearedNow &&
        p2.comboCount === 0 &&
        p2.state !== 'hitstun' &&
        p2.state !== 'knockdown'
      ) {
        this.stepIndex = 0;
        this.failFlashTimer = 26;
      }

      // Reset transient clear banner once dummy stands back up and timer finishes
      if (
        this.trialClearedNow &&
        this.clearTimer <= 0 &&
        p2.state === 'idle' &&
        p1.state === 'idle'
      ) {
        this.trialClearedNow = false;
        this.stepIndex = 0;
      }

      this.game.trialsStatus = this.getHudStatus();
    }

    startTrial(fighterIdx, trialIdx, stageIdx) {
      const fCount = IB.FIGHTERS.length;
      this.fighterIdx = ((fighterIdx || 0) % fCount + fCount) % fCount;
      const list = this.getTrialsForFighter(this.fighterIdx);
      this.trialIdx = Math.max(0, Math.min(list.length - 1, trialIdx || 0));

      const dummyIdx = (this.fighterIdx + 1) % fCount;
      const stIdx = typeof stageIdx === 'number' ? stageIdx : 1; // Default Bamboo Moon Courtyard

      this.active = true;
      this.stepIndex = 0;
      this.trialClearedNow = false;
      this.clearTimer = 0;
      this.clearDamage = 0;
      this.stepFlashTimer = 0;
      this.failFlashTimer = 0;
      this.lastCountedMoveInstance = -1;

      const g = this.game;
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

      g.startMatch('training', this.fighterIdx, dummyIdx, stIdx, 'rookie');
      // Clean showcase default in Trials (hitboxes still toggleable via B)
      g.showHitboxes = false;
      this.resetPositions(true);

      const trial = this.getCurrentTrial();
      const f = IB.FIGHTERS[this.fighterIdx];
      g.showBanner(
        `TRIAL ${trial.num}/${list.length}`,
        trial.tierJp,
        `${f.name} · ${trial.name.toUpperCase()}`,
        48
      );
      g.trialsStatus = this.getHudStatus();
      if (this.callbacks.onUpdate) this.callbacks.onUpdate('start', g.trialsStatus);
    }

    resetPositions(silent) {
      if (!this.active) return;
      const g = this.game;
      const trial = this.getCurrentTrial();
      const gap = (trial && trial.startGap) || 90;
      const p1X = Math.round(640 - gap * 0.5);
      const p2X = Math.round(640 + gap * 0.5);

      g.fighters[0].reset(p1X, 1);
      g.fighters[1].reset(p2X, -1);
      g.fighters[0].meter = IB.CONFIG.MAX_METER;
      g.fighters[1].meter = IB.CONFIG.MAX_METER;
      g.projectiles = [];
      g.hitstop = 0;
      g.superFreeze = 0;
      g.superCaster = null;
      g.superMove = null;
      g.shake = 0;
      g.keysDown.clear();
      g.prevInput = [{}, {}];

      this.stepIndex = 0;
      this.trialClearedNow = false;
      this.clearTimer = 0;
      this.stepFlashTimer = 0;
      this.failFlashTimer = 0;
      this.lastCountedMoveInstance = -1;
      g.trialsStatus = this.getHudStatus();

      if (!silent && IB.sound && IB.sound.uiClick) {
        IB.sound.uiClick();
      }
      if (this.callbacks.onUpdate) this.callbacks.onUpdate('reset', g.trialsStatus);
    }

    nextTrial(stageIdx) {
      const list = this.getTrialsForFighter(this.fighterIdx);
      if (this.trialIdx + 1 < list.length) {
        this.startTrial(this.fighterIdx, this.trialIdx + 1, stageIdx);
      } else {
        const nextFighter = (this.fighterIdx + 1) % IB.FIGHTERS.length;
        this.startTrial(nextFighter, 0, stageIdx);
      }
    }

    prevTrial(stageIdx) {
      if (this.trialIdx > 0) {
        this.startTrial(this.fighterIdx, this.trialIdx - 1, stageIdx);
      } else {
        const prevFighter = (this.fighterIdx - 1 + IB.FIGHTERS.length) % IB.FIGHTERS.length;
        const prevList = this.getTrialsForFighter(prevFighter);
        this.startTrial(prevFighter, Math.max(0, prevList.length - 1), stageIdx);
      }
    }

    abort() {
      this.active = false;
      this.stepIndex = 0;
      this.trialClearedNow = false;
      this.clearTimer = 0;
      if (this.game) {
        this.game.trialsStatus = null;
      }
      if (this.callbacks.onUpdate) this.callbacks.onUpdate('abort', null);
    }
  }

  IB.TrialsController = TrialsController;
  IB.describeTrialStep = describeStep;
})(window);
