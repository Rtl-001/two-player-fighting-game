// INKBLADE — Core Game Loop, Input Handler, Combat Resolver & Match State Machine
(function (root) {
  'use strict';
  const IB = (root.InkBlade = root.InkBlade || {});

  function rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  class GameEngine {
    constructor(canvas, uiCallbacks) {
      this.canvas = canvas;
      this.ui = uiCallbacks || {};
      this.renderer = new IB.Renderer(canvas);

      // Game modes & selections
      this.screen = 'title'; // 'title' | 'select' | 'playing' | 'paused' | 'matchOver'
      this.mode = 'cpu'; // 'cpu' | 'versus' | 'training'
      this.p2IsCpu = true;
      this.selectedFighters = [0, 1]; // Kaze vs Tetsu by default
      this.selectedStageIdx = 0;
      this.stage = IB.STAGES[0];
      this.showHitboxes = false;

      // Match state
      this.fighters = [
        new IB.Fighter(0, IB.FIGHTERS[0], 390, 1),
        new IB.Fighter(1, IB.FIGHTERS[1], 890, -1),
      ];
      this.projectiles = [];
      this.wins = [0, 0];
      this.roundNum = 1;
      this.roundTimer = IB.CONFIG.ROUND_TIME;
      this.roundState = 'intro'; // 'intro' | 'fight' | 'roundEnd' | 'matchEnd'
      this.roundStateTimer = 0;
      this.winnerIdx = -1;

      // Game feel timers
      this.frame = 0;
      this.hitstop = 0;
      this.shake = 0;
      this.superFreeze = 0;
      this.superCaster = null;
      this.superMove = null;
      this.koSlowMo = 0;
      this.koFlash = 0;
      this.koImpactX = 640;
      this.koImpactY = 480;

      // Banner announcements
      this.bannerText = '';
      this.bannerKanji = '';
      this.bannerSub = '';
      this.bannerTimer = 0;

      // Input state
      this.keysDown = new Set();
      this.prevInput = [{}, {}];
      this.simInputOverride = [null, null]; // optional test hook

      // Fixed 60Hz loop
      this.lastTime = 0;
      this.accumulator = 0;
      this.rafId = null;

      this.bindInputs();
      IB.vfx.reset(this.stage);
    }

    bindInputs() {
      const blockedKeys = new Set([
        'ArrowUp',
        'ArrowDown',
        'ArrowLeft',
        'ArrowRight',
        'Space',
        'KeyW',
        'KeyA',
        'KeyS',
        'KeyD',
        'KeyF',
        'KeyG',
        'KeyH',
        'KeyR',
        'KeyJ',
        'KeyK',
        'KeyL',
        'KeyI',
      ]);

      window.addEventListener(
        'keydown',
        (e) => {
          IB.sound.init();
          if (blockedKeys.has(e.code)) {
            e.preventDefault();
          }

          // Global shortcuts
          if (e.code === 'Escape' && !e.repeat) {
            if (this.screen === 'playing') {
              this.pauseGame();
            } else if (this.screen === 'paused') {
              this.resumeGame();
            }
            return;
          }
          if (e.code === 'KeyB' && !e.repeat && this.screen === 'playing') {
            this.showHitboxes = !this.showHitboxes;
            IB.sound.uiClick();
          }
          if (e.code === 'KeyM' && !e.repeat) {
            const muted = IB.sound.toggleMute();
            if (this.ui.onAudioChange) this.ui.onAudioChange(muted, IB.sound.bgmEnabled);
          }

          this.keysDown.add(e.code);
        },
        { passive: false }
      );

      window.addEventListener('keyup', (e) => {
        this.keysDown.delete(e.code);
      });

      const handleFocusLoss = () => {
        this.keysDown.clear();
        this.prevInput = [{}, {}];
        if (this.screen === 'playing') {
          this.pauseGame(true);
        }
      };

      window.addEventListener('blur', handleFocusLoss);
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          handleFocusLoss();
        }
      });
    }

    readPlayerInput(idx) {
      if (this.simInputOverride[idx]) {
        return this.simInputOverride[idx];
      }
      const map = idx === 0 ? IB.CONTROLS.p1 : IB.CONTROLS.p2;
      const isDown = (codes) => codes.some((c) => this.keysDown.has(c));
      const inp = {
        left: isDown(map.left),
        right: isDown(map.right),
        up: isDown(map.up),
        down: isDown(map.down),
        light: isDown(map.light),
        heavy: isDown(map.heavy),
        block: isDown(map.block),
        special: isDown(map.special),
      };
      const prev = this.prevInput[idx];
      for (const k of ['left', 'right', 'up', 'down', 'light', 'heavy', 'block', 'special']) {
        inp[k + 'Pressed'] = !!(inp[k] && !prev[k]);
        prev[k] = inp[k];
      }
      return inp;
    }

    startLoop() {
      if (this.rafId) return;
      this.lastTime = performance.now();
      const stepMs = 1000 / 60;
      const tick = (now) => {
        const dt = Math.min(64, Math.max(0, now - this.lastTime));
        this.lastTime = now;
        this.accumulator += dt;
        while (this.accumulator >= stepMs) {
          this.fixedUpdate();
          this.accumulator -= stepMs;
        }
        this.renderer.render(this);
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    }

    startMatch(mode, p1Idx, p2Idx, stageIdx, cpuDiff) {
      this.mode = mode || this.mode;
      this.p2IsCpu = this.mode === 'cpu';
      if (typeof p1Idx === 'number') this.selectedFighters[0] = p1Idx;
      if (typeof p2Idx === 'number') this.selectedFighters[1] = p2Idx;
      if (typeof stageIdx === 'number') this.selectedStageIdx = stageIdx;
      if (cpuDiff) IB.cpu.setDifficulty(cpuDiff);

      this.stage = IB.STAGES[this.selectedStageIdx] || IB.STAGES[0];
      this.wins = [0, 0];
      this.roundNum = 1;
      this.winnerIdx = -1;
      this.showHitboxes = this.mode === 'training';
      this.screen = 'playing';

      this.fighters = [
        new IB.Fighter(0, IB.FIGHTERS[this.selectedFighters[0]], 390, 1),
        new IB.Fighter(1, IB.FIGHTERS[this.selectedFighters[1]], 890, -1),
      ];
      this.startRound();
      IB.sound.startBgm();
      if (this.ui.onScreenChange) this.ui.onScreenChange('playing', this);
    }

    startRound() {
      this.fighters[0].reset(390, 1);
      this.fighters[1].reset(890, -1);
      if (this.mode === 'training') {
        this.fighters[0].meter = IB.CONFIG.MAX_METER;
        this.fighters[1].meter = IB.CONFIG.MAX_METER;
      }
      this.projectiles = [];
      this.roundTimer = IB.CONFIG.ROUND_TIME;
      this.hitstop = 0;
      this.shake = 0;
      this.superFreeze = 0;
      this.superCaster = null;
      this.superMove = null;
      this.koSlowMo = 0;
      this.koFlash = 0;
      this.bannerTimer = 0;
      this.bannerText = '';
      this.bannerKanji = '';
      this.bannerSub = '';
      IB.vfx.reset(this.stage);
      IB.cpu.reset();

      if (this.mode === 'training') {
        this.roundState = 'fight';
        this.showBanner('DOJO TRAINING', '道場', 'PRACTICE COMBOS, PARRIES & SUPERS', 75);
      } else {
        this.roundState = 'intro';
        this.roundStateTimer = 78;
        const isFinal = this.wins[0] === 1 && this.wins[1] === 1;
        this.showBanner(isFinal ? 'FINAL ROUND' : `ROUND ${this.roundNum}`, isFinal ? '最終戦' : '一戦', 'READY YOUR BLADE', 56);
        IB.sound.roundStart();
      }
    }

    toggleP2Cpu() {
      this.p2IsCpu = !this.p2IsCpu;
      this.mode = this.p2IsCpu ? 'cpu' : 'versus';
      IB.cpu.reset();
      IB.sound.uiClick();
      return this.p2IsCpu;
    }

    pauseGame(silent) {
      if (this.screen !== 'playing') return;
      this.screen = 'paused';
      this.keysDown.clear();
      this.prevInput = [{}, {}];
      if (IB.sound.setPaused) IB.sound.setPaused(true);
      if (!silent) IB.sound.uiClick();
      if (this.ui.onScreenChange) this.ui.onScreenChange('paused', this);
    }

    resumeGame() {
      if (this.screen !== 'paused') return;
      this.screen = 'playing';
      this.keysDown.clear();
      this.prevInput = [{}, {}];
      this.accumulator = 0;
      this.lastTime = performance.now();
      if (IB.sound.setPaused) IB.sound.setPaused(false);
      IB.sound.uiClick();
      if (this.ui.onScreenChange) this.ui.onScreenChange('playing', this);
    }

    returnToMenu(screen) {
      this.screen = screen || 'title';
      this.keysDown.clear();
      this.prevInput = [{}, {}];
      this.projectiles = [];
      this.wins = [0, 0];
      this.roundNum = 1;
      this.winnerIdx = -1;
      this.roundState = 'intro';
      this.roundStateTimer = 0;
      this.roundTimer = IB.CONFIG.ROUND_TIME;
      this.hitstop = 0;
      this.shake = 0;
      this.superFreeze = 0;
      this.superCaster = null;
      this.superMove = null;
      this.koSlowMo = 0;
      this.koFlash = 0;
      this.bannerTimer = 0;
      this.bannerText = '';
      this.bannerKanji = '';
      this.bannerSub = '';
      this.fighters[0].reset(390, 1);
      this.fighters[1].reset(890, -1);
      IB.vfx.reset(this.stage);
      IB.cpu.reset();
      if (IB.sound.setPaused) IB.sound.setPaused(false);
      IB.sound.stopBgm();
      IB.sound.uiClick();
      if (this.ui.onScreenChange) this.ui.onScreenChange(this.screen, this);
    }

    showBanner(text, kanji, sub, dur) {
      this.bannerText = text;
      this.bannerKanji = kanji || '';
      this.bannerSub = sub || '';
      this.bannerTimer = dur || 60;
    }

    triggerSuperFlash(caster, move) {
      this.superFreeze = 28;
      this.superCaster = caster;
      this.superMove = move;
      this.shake = 10;
      IB.sound.superFlash();
      IB.vfx.spawnRing(caster.x, caster.y - 75, 190, '#E8B84B', 8, 22);
    }

    spawnProjectile(owner, move) {
      const cfg = move.projectile;
      const y = cfg.ground ? IB.CONFIG.GROUND_Y - 18 : owner.y - 76 * owner.data.scale;
      this.projectiles.push({
        owner,
        x: owner.x + owner.facing * 56,
        y,
        dir: owner.facing,
        vx: owner.facing * cfg.speed,
        radius: cfg.radius,
        life: cfg.life,
        style: cfg.style,
        color: owner.data.palette.primary,
        move,
      });
    }

    fixedUpdate() {
      this.frame++;

      // Idle stage preview animation when on menu screens
      if (this.screen === 'title' || this.screen === 'select') {
        IB.vfx.update();
        // Gently animate idle stances in background
        this.fighters[0].animTime++;
        this.fighters[1].animTime++;
        this.fighters[0].updateCloth();
        this.fighters[1].updateCloth();
        return;
      }

      if (this.screen === 'paused') {
        return;
      }

      if (this.shake > 0) this.shake *= 0.82;
      if (this.shake < 0.3) this.shake = 0;
      if (this.bannerTimer > 0) this.bannerTimer--;
      if (this.koFlash > 0) this.koFlash--;

      // Super freeze holds physics dramatically while VFX tick softly
      if (this.superFreeze > 0) {
        this.superFreeze--;
        IB.vfx.update();
        return;
      }

      // Hitstop freeze frames on impact
      if (this.hitstop > 0) {
        this.hitstop--;
        return;
      }

      // Dramatic KO slow motion (advance physics 1 every 4 frames)
      if (this.koSlowMo > 0) {
        this.koSlowMo--;
        if (this.koSlowMo % 4 !== 0) {
          IB.vfx.update();
          return;
        }
      }

      IB.vfx.update();

      // Round intro countdown -> FIGHT!
      const canControl = this.roundState === 'fight';
      if (this.roundState === 'intro') {
        this.roundStateTimer--;
        if (this.roundStateTimer === 22) {
          this.showBanner('FIGHT!', '勝負', '', 32);
        }
        if (this.roundStateTimer <= 0) {
          this.roundState = 'fight';
        }
      }

      // Read player / CPU inputs
      const p1 = this.fighters[0];
      const p2 = this.fighters[1];
      const inp1 = this.readPlayerInput(0);
      let inp2;
      if (this.mode === 'training') {
        // Training dummy idles and auto-blocks after 1st hit? Keeps simple idle unless P2 keys pressed
        inp2 = this.readPlayerInput(1);
      } else if (this.p2IsCpu) {
        inp2 = canControl ? IB.cpu.getInput(p2, p1, this.projectiles) : {};
      } else {
        inp2 = this.readPlayerInput(1);
      }

      p1.update(inp1, p2, this, canControl);
      p2.update(inp2, p1, this, canControl);

      // Pushbox separation so fighters don't walk through each other
      this.resolvePushbox(p1, p2);

      // Combat collision (Weapon Clash -> Melee Hits -> Projectiles)
      if (this.roundState === 'fight') {
        this.resolveCombat(p1, p2, inp1, inp2);
        this.updateProjectiles(p1, p2, inp1, inp2);

        // Training mode auto-heal + full spirit regen when not in hitstun
        if (this.mode === 'training') {
          for (const f of this.fighters) {
            if (f.state !== 'hitstun' && f.state !== 'knockdown' && f.comboTimer === 0) {
              f.hp = Math.min(f.data.maxHp, f.hp + 12);
              f.meter = Math.min(IB.CONFIG.MAX_METER, f.meter + 1.5);
            }
          }
        } else {
          // Round Timer countdown
          this.roundTimer = Math.max(0, this.roundTimer - 1 / 60);
          this.checkRoundOutcome(p1, p2);
        }
      } else if (this.roundState === 'roundEnd') {
        this.roundStateTimer--;
        if (this.roundStateTimer <= 0) {
          if (this.wins[0] >= IB.CONFIG.ROUNDS_TO_WIN || this.wins[1] >= IB.CONFIG.ROUNDS_TO_WIN) {
            this.roundState = 'matchEnd';
            this.winnerIdx = this.wins[0] >= IB.CONFIG.ROUNDS_TO_WIN ? 0 : 1;
            this.screen = 'matchOver';
            IB.sound.victory();
            if (this.ui.onScreenChange) this.ui.onScreenChange('matchOver', this);
          } else {
            this.roundNum++;
            this.startRound();
          }
        }
      }
    }

    resolvePushbox(p1, p2) {
      if (Math.abs(p1.y - p2.y) > 95) return;
      const minSep = IB.CONFIG.PUSH_RADIUS * (p1.data.scale + p2.data.scale);
      const dx = p2.x - p1.x;
      const dist = Math.abs(dx);
      if (dist < minSep) {
        const overlap = (minSep - dist) * 0.5;
        const dir = dx >= 0 ? 1 : -1;
        p1.x = Math.max(IB.CONFIG.STAGE_LEFT, Math.min(IB.CONFIG.STAGE_RIGHT, p1.x - dir * overlap));
        p2.x = Math.max(IB.CONFIG.STAGE_LEFT, Math.min(IB.CONFIG.STAGE_RIGHT, p2.x + dir * overlap));
      }
    }

    resolveCombat(p1, p2, inp1, inp2) {
      const h1 = p1.getHitbox();
      const h2 = p2.getHitbox();

      // 1. WEAPON CLASH (simultaneous active weapon hitboxes collide!)
      if (
        h1 &&
        h2 &&
        p1.currentMove &&
        p2.currentMove &&
        !p1.moveHasHit &&
        !p2.moveHasHit &&
        !p1.currentMove.isThrow &&
        !p2.currentMove.isThrow &&
        rectsOverlap(h1, h2)
      ) {
        p1.moveHasHit = true;
        p2.moveHasHit = true;
        const cx = (p1.x + p2.x) * 0.5;
        const cy = (p1.y + p2.y) * 0.5 - 110;
        p1.vx = -p1.facing * 9;
        p2.vx = -p2.facing * 9;
        p1.meter = Math.min(IB.CONFIG.MAX_METER, p1.meter + 10);
        p2.meter = Math.min(IB.CONFIG.MAX_METER, p2.meter + 10);
        this.hitstop = 11;
        this.shake = 9;
        IB.sound.clash();
        IB.vfx.spawnBlockSparks(cx, cy, true);
        IB.vfx.spawnStamp(cx, cy - 95, '鍔', 'WEAPON CLASH!', '#E8B84B');
        return;
      }

      // 2. Check P1 hitting P2 & P2 hitting P1
      // Re-verify attacker state & currentMove before second resolution so a first-pass interrupt cannot crash on null move
      if (h1 && p1.state === 'attack' && p1.currentMove && !p1.moveHasHit && !p1.moveWasBlocked) {
        this.checkHit(p1, p2, h1, p1.currentMove, inp2);
      }
      if (h2 && p2.state === 'attack' && p2.currentMove && !p2.moveHasHit && !p2.moveWasBlocked) {
        this.checkHit(p2, p1, h2, p2.currentMove, inp1);
      }
    }

    checkHit(attacker, defender, hitbox, move, defInput) {
      if (!move) return;
      if (defender.invulnFrames > 0 || defender.state === 'ko' || defender.state === 'knockdown') return;
      const hurt = defender.getHurtbox();
      if (!rectsOverlap(hitbox, hurt)) return;

      const impactX = (Math.max(hitbox.x, hurt.x) + Math.min(hitbox.x + hitbox.w, hurt.x + hurt.w)) * 0.5;
      const impactY = (Math.max(hitbox.y, hurt.y) + Math.min(hitbox.y + hitbox.h, hurt.y + hurt.h)) * 0.5;

      // Throw Tech: if both players throw at the same time
      if (move.isThrow && defender.state === 'attack' && defender.currentMove && defender.currentMove.isThrow) {
        attacker.moveHasHit = true;
        defender.moveHasHit = true;
        attacker.vx = -attacker.facing * 9;
        defender.vx = -defender.facing * 9;
        this.hitstop = 8;
        IB.sound.clash();
        IB.vfx.spawnStamp(impactX, impactY - 50, '解', 'THROW TECH!', '#1E3A52');
        return;
      }

      // Check Defense: Mikiri Just-Guard Parry vs Normal Block
      if (defender.isBlocking(move.type, defInput)) {
        attacker.moveWasBlocked = true;
        if (defender.parryTimer > 0) {
          // MIKIRI PERFECT PARRY!
          defender.parryTimer = 0;
          defender.meter = Math.min(IB.CONFIG.MAX_METER, defender.meter + 20);
          defender.guard = Math.min(IB.CONFIG.MAX_GUARD, defender.guard + 18);
          defender.blockstun = 0;
          defender.state = 'idle';
          attacker.vx = -attacker.facing * 7.5;
          this.hitstop = 12;
          this.shake = 7;
          IB.sound.parry();
          IB.vfx.spawnBlockSparks(impactX, impactY - 24, true);
          IB.vfx.spawnStamp(defender.x, defender.y - 215, '見切', 'MIKIRI PARRY!', '#E8B84B');
        } else {
          const res = defender.takeBlock(move, attacker, impactX, impactY);
          this.hitstop = Math.max(4, Math.floor(move.hitstop * 0.7));
          this.shake = move.heavy ? 5 : 2.5;
          if (res === 'ko') {
            IB.vfx.spawnBlockSparks(impactX, impactY, false);
            if (this.mode !== 'training') {
              this.triggerKO(impactX, impactY);
            } else {
              defender.hp = 1;
              defender.state = 'block';
              defender.blockstun = move.blockstun || 12;
            }
          } else if (res !== 'break') {
            IB.sound.block();
            IB.vfx.spawnBlockSparks(impactX, impactY, false);
          } else {
            this.hitstop = 14;
            this.shake = 12;
          }
        }
        return;
      }

      // Super Armor absorption (Tetsu heavy/charge absorbs 1 non-super, non-throw hit!)
      if (
        defender.state === 'attack' &&
        defender.currentMove &&
        defender.currentMove.armor &&
        !move.isSuper &&
        !move.isThrow
      ) {
        attacker.moveHasHit = true;
        defender.hp = Math.max(1, defender.hp - Math.round(move.damage * 0.5));
        defender.flashFrames = 5;
        this.hitstop = 5;
        this.shake = 4;
        IB.sound.block();
        IB.vfx.spawnBlockSparks(impactX, impactY, false);
        IB.vfx.spawnStamp(defender.x, defender.y - 215, '剛', 'ARMOR!', '#C9963B');
        return;
      }

      // CLEAN HIT!
      attacker.moveHasHit = true;
      const isCounter = defender.state === 'attack' && defender.currentMove && defender.moveFrame < defender.currentMove.startup;
      attacker.meter = Math.min(IB.CONFIG.MAX_METER, attacker.meter + (move.meterGain || 8));
      defender.takeHit(move, attacker, impactX, impactY, isCounter);

      this.hitstop = move.hitstop + (isCounter ? 4 : 0);
      this.shake = move.isSuper ? 16 : move.heavy ? 10 : 4.5;

      if (move.isSuper) IB.sound.hitSuper();
      else if (move.heavy) IB.sound.hitHeavy();
      else IB.sound.hitLight();

      IB.vfx.spawnHitSparks(impactX, impactY, attacker.facing, attacker.data.palette.primary, move.heavy || move.isSuper);
      if (move.heavy || move.isSuper) {
        IB.vfx.spawnRing(impactX, impactY, move.isSuper ? 150 : 88, attacker.data.palette.primary, 6, 14);
      }
      if (isCounter) {
        IB.vfx.spawnStamp(impactX, impactY - 56, '破', 'COUNTER!', '#C82820');
      } else if (move.isThrow) {
        IB.vfx.spawnStamp(impactX, impactY - 56, '投', 'THROW!', '#C82820');
      }

      // Dramatic KO trigger!
      if (defender.hp <= 0 && this.mode !== 'training') {
        this.triggerKO(impactX, impactY);
      }
    }

    updateProjectiles(p1, p2, inp1, inp2) {
      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        const pr = this.projectiles[i];
        pr.x += pr.vx;
        pr.life--;

        if (pr.life <= 0 || pr.x < 20 || pr.x > IB.CONFIG.STAGE_W - 20) {
          this.projectiles.splice(i, 1);
          continue;
        }

        // Projectile vs Projectile clash
        let clashed = false;
        for (let j = i - 1; j >= 0; j--) {
          const other = this.projectiles[j];
          if (other.owner !== pr.owner && Math.hypot(pr.x - other.x, pr.y - other.y) < pr.radius + other.radius) {
            IB.sound.clash();
            IB.vfx.spawnBlockSparks((pr.x + other.x) * 0.5, (pr.y + other.y) * 0.5, false);
            this.projectiles.splice(i, 1);
            this.projectiles.splice(j, 1);
            i--;
            clashed = true;
            break;
          }
        }
        if (clashed) continue;

        // Projectile vs Enemy fighter
        const target = pr.owner === p1 ? p2 : p1;
        const targetInp = pr.owner === p1 ? inp2 : inp1;
        const box = { x: pr.x - pr.radius, y: pr.y - pr.radius, w: pr.radius * 2, h: pr.radius * 2 };
        if (target.invulnFrames <= 0 && target.state !== 'ko' && rectsOverlap(box, target.getHurtbox())) {
          const prevHit = pr.owner.moveHasHit;
          const prevBlk = pr.owner.moveWasBlocked;
          this.checkHit(pr.owner, target, box, pr.move, targetInp);
          pr.owner.moveHasHit = prevHit;
          pr.owner.moveWasBlocked = prevBlk;
          this.projectiles.splice(i, 1);
        }
      }
    }

    triggerKO(ix, iy) {
      this.koFlash = 16;
      this.koSlowMo = 46;
      this.koImpactX = ix;
      this.koImpactY = iy;
      this.shake = 18;
      IB.sound.ko();
      IB.vfx.spawnRing(ix, iy, 220, '#C82820', 10, 24);
      IB.vfx.spawnStamp(ix, iy - 105, '決着', 'K.O.!', '#C82820');
    }

    checkRoundOutcome(p1, p2) {
      if (p1.hp <= 0 || p2.hp <= 0) {
        this.roundState = 'roundEnd';
        this.roundStateTimer = 115;
        if (p1.hp <= 0 && p2.hp <= 0) {
          this.showBanner('DOUBLE K.O.', '相討ち', 'DRAW ROUND', 100);
        } else if (p2.hp <= 0) {
          this.wins[0]++;
          p1.state = 'victory';
          this.showBanner('K.O.!', '決着', `${p1.data.name} WINS THE ROUND`, 105);
        } else {
          this.wins[1]++;
          p2.state = 'victory';
          this.showBanner('K.O.!', '決着', `${p2.data.name} WINS THE ROUND`, 105);
        }
      } else if (this.roundTimer <= 0) {
        this.roundState = 'roundEnd';
        this.roundStateTimer = 110;
        const r1 = p1.hp / p1.data.maxHp;
        const r2 = p2.hp / p2.data.maxHp;
        if (Math.abs(r1 - r2) < 0.001) {
          this.showBanner('TIME OVER', '時間切れ', 'DRAW ROUND', 100);
        } else if (r1 > r2) {
          this.wins[0]++;
          p1.state = 'victory';
          this.showBanner('TIME OVER', '時間切れ', `${p1.data.name} WINS BY VITALITY`, 100);
        } else {
          this.wins[1]++;
          p2.state = 'victory';
          this.showBanner('TIME OVER', '時間切れ', `${p2.data.name} WINS BY VITALITY`, 100);
        }
      }
    }
  }

  IB.GameEngine = GameEngine;
})(window);
