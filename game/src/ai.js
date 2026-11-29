// INKBLADE — Reactive CPU Opponent AI (3 Difficulty Tiers: Rookie / Master / Demon)
(function (root) {
  'use strict';
  const IB = (root.InkBlade = root.InkBlade || {});

  const TIERS = {
    rookie: {
      thinkMin: 24,
      thinkMax: 42,
      blockChance: 0.16,
      parryChance: 0.02,
      antiAirChance: 0.12,
      comboChance: 0.14,
      superChance: 0.2,
      aggression: 0.42,
    },
    master: {
      thinkMin: 7,
      thinkMax: 15,
      blockChance: 0.62,
      parryChance: 0.14,
      antiAirChance: 0.52,
      comboChance: 0.68,
      superChance: 0.72,
      aggression: 0.68,
    },
    demon: {
      thinkMin: 3,
      thinkMax: 8,
      blockChance: 0.84,
      parryChance: 0.3,
      antiAirChance: 0.8,
      comboChance: 0.9,
      superChance: 0.92,
      aggression: 0.82,
    },
  };

  class CPUController {
    constructor() {
      this.difficulty = 'rookie';
      this.thinkTimer = 10;
      this.intent = 'idle';
      this.intentTimer = 0;
      this.prev = {};
    }

    setDifficulty(diff) {
      if (TIERS[diff]) this.difficulty = diff;
    }

    reset() {
      this.thinkTimer = 15;
      this.intent = 'idle';
      this.intentTimer = 0;
      this.prev = {};
    }

    getInput(me, opp, projectiles) {
      const cfg = TIERS[this.difficulty] || TIERS.rookie;
      const inp = {
        left: false,
        right: false,
        up: false,
        down: false,
        light: false,
        heavy: false,
        block: false,
        special: false,
        leftPressed: false,
        rightPressed: false,
        upPressed: false,
        lightPressed: false,
        heavyPressed: false,
        blockPressed: false,
        specialPressed: false,
      };

      const dx = opp.x - me.x;
      const dist = Math.abs(dx);
      const towardsLeft = dx < 0;

      // Check incoming danger: enemy attack close or enemy projectile nearby
      let incomingThreat = false;
      let incomingLow = false;
      let threatImminent = false;
      if (opp.state === 'attack' && opp.currentMove && dist < opp.currentMove.range + 65) {
        incomingThreat = true;
        incomingLow = opp.currentMove.type === 'low';
        // Within Mikiri parry window (PARRY_WINDOW = 7f) of active frames
        const framesToActive = opp.currentMove.startup - opp.moveFrame;
        if (framesToActive <= IB.CONFIG.PARRY_WINDOW - 1 && opp.moveFrame < opp.currentMove.startup + opp.currentMove.active) {
          threatImminent = true;
        }
      }
      for (let i = 0; i < projectiles.length; i++) {
        const p = projectiles[i];
        if (p.owner !== me && Math.abs(p.x - me.x) < 150) {
          incomingThreat = true;
          incomingLow = false;
          if (Math.abs(p.x - me.x) < 105) {
            threatImminent = true;
          }
        }
      }

      // Reactive defense (sets both block and optional blockPressed for Mikiri Parry, and preserves defend intent)
      if (incomingThreat && me.grounded && me.canAct()) {
        if (this.intent !== 'defend' && Math.random() < cfg.blockChance * 0.25) {
          this.intent = 'defend';
          this.intentTimer = 16;
          this.thinkTimer = Math.max(this.thinkTimer, 16);
          inp.block = true;
          if (incomingLow) inp.down = true;
          if (threatImminent && Math.random() < cfg.parryChance) {
            inp.blockPressed = true;
          }
          this._finalizeEdges(inp);
          return inp;
        }
      }

      // Combo extension when our own attack just landed!
      if (me.state === 'attack' && me.moveHasHit && Math.random() < cfg.comboChance * 0.35) {
        if (me.currentMoveKey === 'light') {
          inp.light = true;
          inp.lightPressed = true;
        } else if (me.currentMoveKey === 'light2') {
          inp.heavy = true;
          inp.heavyPressed = true;
        } else if (me.currentMoveKey === 'heavy') {
          if (me.meter >= IB.CONFIG.MAX_METER && Math.random() < cfg.superChance) {
            inp.down = true;
            inp.special = true;
            inp.specialPressed = true;
          } else {
            if (towardsLeft) inp.left = true;
            else inp.right = true;
            inp.special = true;
            inp.specialPressed = true;
          }
        }
        this._finalizeEdges(inp);
        return inp;
      }

      this.thinkTimer--;
      if (this.intentTimer > 0) this.intentTimer--;

      if (this.thinkTimer <= 0 || this.intentTimer <= 0) {
        this.thinkTimer = cfg.thinkMin + Math.floor(Math.random() * (cfg.thinkMax - cfg.thinkMin + 1));

        // Anti-air if enemy jumps in close
        if (!opp.grounded && dist < 175 && me.grounded && Math.random() < cfg.antiAirChance) {
          this.intent = 'antiair';
          this.intentTimer = 10;
        } else if (incomingThreat && Math.random() < cfg.blockChance) {
          this.intent = 'defend';
          this.intentTimer = 15;
          if (threatImminent && Math.random() < cfg.parryChance) {
            inp.blockPressed = true;
          }
        } else if (me.meter >= IB.CONFIG.MAX_METER && dist < 210 && Math.random() < cfg.superChance * 0.45) {
          this.intent = 'super';
          this.intentTimer = 8;
        } else if (dist > 300) {
          const r = Math.random();
          if (r < 0.32) {
            this.intent = 'projectile';
            this.intentTimer = 12;
          } else if (r < 0.55) {
            this.intent = 'dashIn';
            this.intentTimer = 10;
          } else {
            this.intent = 'approach';
            this.intentTimer = 22;
          }
        } else if (dist > 140) {
          const r = Math.random();
          if (r < cfg.aggression * 0.45) {
            this.intent = 'approach';
            this.intentTimer = 16;
          } else if (r < cfg.aggression * 0.72) {
            this.intent = 'specialFwd';
            this.intentTimer = 10;
          } else if (r < cfg.aggression * 0.9) {
            this.intent = 'jumpIn';
            this.intentTimer = 16;
          } else {
            this.intent = 'retreat';
            this.intentTimer = 14;
          }
        } else {
          // Close range footsies & mixups (Rookie pauses occasionally to give beginners counter openings)
          const r = Math.random();
          if (this.difficulty === 'rookie' && r < 0.26) {
            this.intent = 'idle';
            this.intentTimer = 18;
          } else if (opp.state === 'block' && dist < 80 && r < 0.45) {
            this.intent = 'throw';
            this.intentTimer = 8;
          } else if (r < 0.34) {
            this.intent = 'light';
            this.intentTimer = 8;
          } else if (r < 0.56) {
            this.intent = 'sweep';
            this.intentTimer = 10;
          } else if (r < 0.76) {
            this.intent = 'heavy';
            this.intentTimer = 10;
          } else if (r < 0.88) {
            this.intent = 'defend';
            this.intentTimer = 12;
          } else {
            this.intent = 'retreat';
            this.intentTimer = 12;
          }
        }
      }

      // Translate intent into inputs
      switch (this.intent) {
        case 'approach':
          if (towardsLeft) inp.left = true;
          else inp.right = true;
          break;
        case 'dashIn':
          if (this.intentTimer === 9 || this.intentTimer === 6) {
            if (towardsLeft) {
              inp.left = true;
              inp.leftPressed = true;
            } else {
              inp.right = true;
              inp.rightPressed = true;
            }
          }
          break;
        case 'retreat':
          if (towardsLeft) inp.right = true;
          else inp.left = true;
          break;
        case 'defend':
          inp.block = true;
          if (incomingLow) inp.down = true;
          break;
        case 'light':
          inp.light = true;
          inp.lightPressed = this.intentTimer === 7;
          break;
        case 'heavy':
          inp.heavy = true;
          inp.heavyPressed = this.intentTimer === 9;
          break;
        case 'sweep':
          inp.down = true;
          inp.heavy = true;
          inp.heavyPressed = this.intentTimer === 9;
          break;
        case 'throw':
          inp.light = true;
          inp.heavy = true;
          inp.lightPressed = this.intentTimer === 7;
          inp.heavyPressed = this.intentTimer === 7;
          break;
        case 'projectile':
          inp.special = true;
          inp.specialPressed = this.intentTimer === 11;
          break;
        case 'specialFwd':
          if (towardsLeft) inp.left = true;
          else inp.right = true;
          inp.special = true;
          inp.specialPressed = this.intentTimer === 9;
          break;
        case 'antiair':
          inp.up = true;
          inp.special = true;
          inp.specialPressed = this.intentTimer === 9;
          break;
        case 'super':
          inp.down = true;
          inp.special = true;
          inp.specialPressed = this.intentTimer === 7;
          break;
        case 'jumpIn':
          if (towardsLeft) inp.left = true;
          else inp.right = true;
          if (this.intentTimer === 15) {
            inp.up = true;
            inp.upPressed = true;
          }
          if (!me.grounded && me.vy > 0 && dist < 130) {
            inp.heavy = true;
            inp.heavyPressed = true;
          }
          break;
        default:
          break;
      }

      this._finalizeEdges(inp);
      return inp;
    }

    _finalizeEdges(inp) {
      // Do not auto-synthesize blockPressed from block: Mikiri parry must only fire via explicit parryChance rolls
      const keys = ['left', 'right', 'up', 'light', 'heavy', 'special'];
      for (const k of keys) {
        if (inp[k] && !this.prev[k]) {
          inp[k + 'Pressed'] = true;
        }
        this.prev[k] = !!inp[k];
      }
      this.prev.block = !!inp.block;
    }
  }

  IB.cpu = new CPUController();
})(window);
