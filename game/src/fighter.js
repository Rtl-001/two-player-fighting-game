// INKBLADE — Fighter State Machine, Cloth Physics, Combos, Parry & Hitboxes
(function (root) {
  'use strict';
  const IB = (root.InkBlade = root.InkBlade || {});

  class Fighter {
    constructor(playerIndex, fighterData, startX, facing) {
      this.playerIndex = playerIndex; // 0 = P1, 1 = P2
      this.data = fighterData;
      this.reset(startX, facing);
    }

    reset(startX, facing) {
      this.x = startX;
      this.y = IB.CONFIG.GROUND_Y;
      this.vx = 0;
      this.vy = 0;
      this.facing = facing; // 1 right, -1 left
      this.grounded = true;
      this.jumpsLeft = this.data.doubleJump ? 2 : 1;

      this.hp = this.data.maxHp;
      this.displayHp = this.data.maxHp; // delayed damage drain bar
      this.meter = 25; // start each round with 25% Spirit so players feel meter building fast
      this.guard = IB.CONFIG.MAX_GUARD;

      this.state = 'idle';
      this.stateTimer = 0;
      this.crouching = false;

      // Active attack tracking
      this.currentMoveKey = null;
      this.currentMove = null;
      this.moveFrame = 0;
      this.moveHasHit = false;
      this.moveWasBlocked = false;
      this.moveSpawnedProj = false;
      this.moveDidTeleport = false;

      // Stun, invulnerability & defense
      this.hitstun = 0;
      this.blockstun = 0;
      this.knockdownTimer = 0;
      this.invulnFrames = 0;
      this.flashFrames = 0;
      this.parryTimer = 0; // active Just-Guard window
      this.guardBreakTimer = 0;
      this.superFreezeAura = 0;

      // Combo tracking (applied when opponent hits us)
      this.comboCount = 0;
      this.comboTimer = 0;
      this.comboDamage = 0;

      // Double-tap dash & input buffer
      this.lastTapDir = 0;
      this.lastTapTimer = 0;
      this.dashDir = 0;
      this.dashTimer = 0;
      this.buffer = {}; // { action: framesLeft }

      // Cloth / scarf / headband Verlet chain (6 segments)
      this.cloth = [];
      for (let i = 0; i < 6; i++) {
        this.cloth.push({ x: startX - facing * i * 9, y: IB.CONFIG.GROUND_Y - 115 + i * 2 });
      }
      this.animTime = Math.random() * 60;
    }

    getHurtbox() {
      const s = this.data.scale;
      const w = 52 * s;
      const h = this.crouching ? 84 * s : 128 * s;
      return {
        x: this.x - w / 2,
        y: this.y - h,
        w,
        h,
      };
    }

    getHitbox() {
      if (this.state !== 'attack' || !this.currentMove) return null;
      const m = this.currentMove;
      if (m.projectile) return null; // projectile carries its own hitbox
      if (this.moveFrame < m.startup || this.moveFrame >= m.startup + m.active) return null;
      const s = this.data.scale;
      const range = m.range * s;
      const h = m.boxH * s;
      const y = this.y + m.boxY * s - h * 0.5;
      const startOffset = 14 * s;
      const x = this.facing === 1 ? this.x + startOffset : this.x - startOffset - range;
      return { x, y, w: range, h };
    }

    canAct() {
      return this.state === 'idle' || this.state === 'walk' || this.state === 'crouch' || this.state === 'jump';
    }

    isBlocking(incomingType, input) {
      if (this.state === 'hitstun' || this.state === 'knockdown' || this.state === 'attack' || this.state === 'ko' || this.guardBreakTimer > 0) {
        return false;
      }
      if (!this.grounded) return false;
      if (incomingType === 'unblockable') return false;

      const holdingBlockBtn = input.block;
      const holdingBack = (this.facing === 1 && input.left) || (this.facing === -1 && input.right);
      if (!holdingBlockBtn && !holdingBack && this.state !== 'block') return false;

      const isLowGuard = input.down;
      if (incomingType === 'low' && !isLowGuard) return false;
      if (incomingType === 'overhead' && isLowGuard) return false;
      return true;
    }

    updateBuffer(input) {
      // Tick down existing buffer
      for (const k of Object.keys(this.buffer)) {
        this.buffer[k]--;
        if (this.buffer[k] <= 0) delete this.buffer[k];
      }
      if (input.lightPressed) this.buffer.light = IB.CONFIG.INPUT_BUFFER;
      if (input.heavyPressed) this.buffer.heavy = IB.CONFIG.INPUT_BUFFER;
      if (input.specialPressed) this.buffer.special = IB.CONFIG.INPUT_BUFFER;
      if (input.upPressed) this.buffer.jump = IB.CONFIG.INPUT_BUFFER;
      if (input.blockPressed) {
        this.parryTimer = IB.CONFIG.PARRY_WINDOW;
      }
      // Throw shortcut: Light + Heavy together within 3 frames
      if (
        (input.lightPressed && (input.heavy || this.buffer.heavy >= IB.CONFIG.INPUT_BUFFER - 3)) ||
        (input.heavyPressed && (input.light || this.buffer.light >= IB.CONFIG.INPUT_BUFFER - 3))
      ) {
        this.buffer.throwMove = IB.CONFIG.INPUT_BUFFER;
        delete this.buffer.light;
        delete this.buffer.heavy;
      }
      // Super shortcut: Heavy + Special together when meter full
      if (
        this.meter >= IB.CONFIG.MAX_METER &&
        ((input.specialPressed && input.heavy) || (input.heavyPressed && input.special))
      ) {
        this.buffer.super = IB.CONFIG.INPUT_BUFFER;
      }
    }

    startMove(moveKey, opponent, game) {
      const m = this.data.moves[moveKey];
      if (!m) return false;
      if (m.meterCost && this.meter < m.meterCost) return false;

      if (m.meterCost) this.meter -= m.meterCost;
      this.state = 'attack';
      this.currentMoveKey = moveKey;
      this.currentMove = m;
      this.moveFrame = 0;
      this.moveHasHit = false;
      this.moveWasBlocked = false;
      this.moveSpawnedProj = false;
      this.moveDidTeleport = false;
      this.stateTimer = 0;

      if (m.invulnStartup) {
        this.invulnFrames = Math.max(this.invulnFrames, m.invulnStartup);
      }
      if (m.moveForward) {
        this.vx = this.facing * m.moveForward;
      }
      if (m.dashVelX && !m.teleportBehind) {
        this.vx = this.facing * m.dashVelX;
      }
      if (m.riseVelY) {
        this.vy = m.riseVelY;
        this.grounded = false;
      }
      if (m.isSuper) {
        this.superFreezeAura = 26;
        game.triggerSuperFlash(this, m);
      } else {
        IB.sound.whoosh(m.heavy);
      }

      // Clear consumed buffers
      delete this.buffer.light;
      delete this.buffer.heavy;
      delete this.buffer.special;
      delete this.buffer.throwMove;
      delete this.buffer.super;
      return true;
    }

    tryAttackFromBuffer(input, opponent, game, allowCancel) {
      const wantSuper =
        this.meter >= IB.CONFIG.MAX_METER &&
        (this.buffer.super || (this.buffer.special && input.down && this.grounded));

      let desired = null;
      if (wantSuper) {
        desired = 'super';
      } else if (this.buffer.throwMove && this.grounded) {
        desired = 'throwMove';
      } else if (this.buffer.special) {
        const holdingFwd = (this.facing === 1 && input.right) || (this.facing === -1 && input.left);
        if (input.up) desired = 'specialU';
        else if (holdingFwd) desired = 'specialF';
        else desired = 'specialN';
      } else if (this.buffer.heavy) {
        if (!this.grounded) desired = 'airHeavy';
        else if (input.down) desired = 'crouchHeavy';
        else desired = 'heavy';
      } else if (this.buffer.light) {
        if (!this.grounded) desired = 'airLight';
        else if (input.down) desired = 'crouchLight';
        else if (allowCancel && this.currentMoveKey === 'light') desired = 'light2';
        else desired = 'light';
      }

      if (!desired) return false;
      if (allowCancel) {
        if (!this.currentMove || !this.currentMove.cancelInto) return false;
        if (this.currentMove.cancelInto.indexOf(desired) === -1) return false;
      }
      return this.startMove(desired, opponent, game);
    }

    update(input, opponent, game, canControl) {
      this.animTime++;
      if (this.invulnFrames > 0) this.invulnFrames--;
      if (this.flashFrames > 0) this.flashFrames--;
      if (this.parryTimer > 0) this.parryTimer--;
      if (this.superFreezeAura > 0) this.superFreezeAura--;
      if (this.lastTapTimer > 0) this.lastTapTimer--;

      // Smoothly drain delayed white/red damage bar
      if (this.displayHp > this.hp) {
        if (this.state !== 'hitstun') {
          this.displayHp = Math.max(this.hp, this.displayHp - 6.5);
        }
      } else {
        this.displayHp = this.hp;
      }

      // Combo display decay
      if (this.comboTimer > 0) {
        this.comboTimer--;
        if (this.comboTimer === 0 && this.state !== 'hitstun') {
          this.comboCount = 0;
          this.comboDamage = 0;
        }
      }

      // Passive guard gauge recovery when not blocking
      if (this.state !== 'block' && this.guardBreakTimer <= 0 && this.guard < IB.CONFIG.MAX_GUARD) {
        this.guard = Math.min(IB.CONFIG.MAX_GUARD, this.guard + 0.34);
      }

      if (canControl) {
        this.updateBuffer(input);
      } else {
        this.buffer = {};
      }

      // Auto-face opponent when neutral on ground
      if (
        this.grounded &&
        (this.state === 'idle' || this.state === 'walk' || this.state === 'crouch' || this.state === 'block')
      ) {
        if (opponent.x > this.x + 6) this.facing = 1;
        else if (opponent.x < this.x - 6) this.facing = -1;
      }

      this.stateTimer++;

      // === STATE UPDATES ===
      if (this.state === 'ko') {
        this.vx *= 0.92;
        this.applyPhysics();
        this.updateCloth();
        return;
      }

      if (this.state === 'victory') {
        this.vx *= 0.82;
        this.crouching = false;
        this.applyPhysics();
        this.updateCloth();
        return;
      }

      if (this.guardBreakTimer > 0) {
        this.guardBreakTimer--;
        this.vx *= 0.85;
        this.crouching = false;
        if (this.guardBreakTimer === 0) {
          this.guard = IB.CONFIG.MAX_GUARD * 0.7;
          this.state = 'idle';
        }
        this.applyPhysics();
        this.updateCloth();
        return;
      }

      if (this.state === 'hitstun') {
        this.hitstun--;
        this.vx *= this.grounded ? 0.84 : 0.97;
        this.applyPhysics();
        if (this.hitstun <= 0 && this.grounded) {
          this.state = 'idle';
          this.comboCount = 0;
          this.comboDamage = 0;
        }
        this.updateCloth();
        return;
      }

      if (this.state === 'knockdown') {
        this.vx *= this.grounded ? 0.82 : 0.985;
        this.applyPhysics();
        if (this.grounded) {
          this.knockdownTimer--;
          if (this.knockdownTimer <= 0) {
            this.state = 'wakeup';
            this.stateTimer = 0;
            this.invulnFrames = 14;
            this.comboCount = 0;
            this.comboDamage = 0;
          }
        }
        this.updateCloth();
        return;
      }

      if (this.state === 'wakeup') {
        this.vx *= 0.8;
        this.applyPhysics();
        if (this.stateTimer >= 12) {
          this.state = 'idle';
        }
        this.updateCloth();
        return;
      }

      if (this.state === 'block') {
        this.blockstun--;
        this.vx *= 0.82;
        this.crouching = input.down;
        this.applyPhysics();
        if (this.blockstun <= 0) {
          this.state = input.down ? 'crouch' : 'idle';
        }
        this.updateCloth();
        return;
      }

      if (this.state === 'dash') {
        this.dashTimer--;
        this.vx = this.dashDir * this.data.dashSpeed;
        if (this.dashTimer % 3 === 0) {
          IB.vfx.spawnGhost(this, this.data.palette.primary);
        }
        if (canControl && this.tryAttackFromBuffer(input, opponent, game, false)) {
          this.applyPhysics();
          this.updateCloth();
          return;
        }
        if (this.dashTimer <= 0) {
          this.state = 'idle';
          this.vx *= 0.5;
        }
        this.applyPhysics();
        this.updateCloth();
        return;
      }

      if (this.state === 'attack') {
        this.moveFrame++;
        const m = this.currentMove;

        // Smoke Ambush teleport behind opponent on frame 5
        if (m.teleportBehind && !this.moveDidTeleport && this.moveFrame === 5) {
          this.moveDidTeleport = true;
          IB.vfx.spawnSmokeTeleport(this.x, this.y);
          const targetX = opponent.x + opponent.facing * -78;
          this.x = Math.max(IB.CONFIG.STAGE_LEFT + 30, Math.min(IB.CONFIG.STAGE_RIGHT - 30, targetX));
          this.facing = opponent.x >= this.x ? 1 : -1;
          IB.vfx.spawnSmokeTeleport(this.x, this.y);
          IB.sound.dash();
        }

        // Spawn projectile at startup frame
        if (m.projectile && !this.moveSpawnedProj && this.moveFrame === m.startup) {
          this.moveSpawnedProj = true;
          game.spawnProjectile(this, m);
          IB.sound.projectile();
        }

        // Spawn calligraphic slash VFX at startup frame
        if (!m.projectile && this.moveFrame === m.startup) {
          const s = this.data.scale;
          const style =
            this.currentMoveKey === 'crouchHeavy'
              ? 'low'
              : this.currentMoveKey === 'specialU'
              ? 'rising'
              : m.isSuper
              ? 'super'
              : 'horizontal';
          IB.vfx.spawnSlash(
            this.x + this.facing * 26 * s,
            this.y + m.boxY * s,
            this.facing,
            m.range * s * 0.92,
            m.isSuper ? '#E8B84B' : this.data.palette.ink,
            style,
            m.heavy
          );
        }

        if (m.isSuper && this.moveFrame % 2 === 0 && this.moveFrame < m.startup + m.active) {
          IB.vfx.spawnGhost(this, '#C82820');
        }

        // Allow hit/block cancel into combo routes!
        if (
          canControl &&
          (this.moveHasHit || this.moveWasBlocked) &&
          this.moveFrame >= m.startup &&
          this.moveFrame < m.startup + m.active + 8
        ) {
          if (this.tryAttackFromBuffer(input, opponent, game, true)) {
            this.applyPhysics();
            this.updateCloth();
            return;
          }
        }

        // Friction during attack
        if (this.grounded) {
          this.vx *= m.dashVelX && this.moveFrame < m.startup + m.active ? 0.9 : 0.78;
        }

        // End of attack
        const total = m.startup + m.active + m.recovery;
        const wasAirAttack = this.currentMoveKey === 'airLight' || this.currentMoveKey === 'airHeavy';
        const prevGrounded = this.grounded;
        this.applyPhysics();
        // Air attacks auto-cancel smoothly on landing
        if (wasAirAttack && !prevGrounded && this.grounded) {
          this.state = 'idle';
          this.currentMove = null;
          this.currentMoveKey = null;
        } else if (this.moveFrame >= total) {
          this.state = this.grounded ? (input.down ? 'crouch' : 'idle') : 'jump';
          this.currentMove = null;
          this.currentMoveKey = null;
        }
        this.updateCloth();
        return;
      }

      // === NEUTRAL / MOVEMENT CONTROL ===
      if (canControl) {
        // Check attacks first
        if (this.tryAttackFromBuffer(input, opponent, game, false)) {
          this.applyPhysics();
          this.updateCloth();
          return;
        }

        // Double-tap Dash detection
        if (this.grounded && (input.leftPressed || input.rightPressed)) {
          const dir = input.rightPressed ? 1 : -1;
          if (this.lastTapDir === dir && this.lastTapTimer > 0) {
            this.state = 'dash';
            this.dashDir = dir;
            this.dashTimer = dir === this.facing ? 11 : 10;
            this.crouching = false;
            if (dir !== this.facing) {
              // Backdash has crisp brief invulnerability!
              this.invulnFrames = 8;
            }
            IB.sound.dash();
            IB.vfx.spawnDust(this.x, this.y, -dir, 8);
            this.lastTapTimer = 0;
            this.applyPhysics();
            this.updateCloth();
            return;
          } else {
            this.lastTapDir = dir;
            this.lastTapTimer = 14;
          }
        }

        // Jump / Double Jump
        if (this.buffer.jump && this.jumpsLeft > 0) {
          delete this.buffer.jump;
          this.vy = this.data.jumpVel * (this.grounded ? 1 : 0.9);
          this.grounded = false;
          this.crouching = false;
          this.jumpsLeft--;
          this.state = 'jump';
          const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
          if (moveDir !== 0) this.vx = moveDir * this.data.walkSpeed * 1.05;
          IB.sound.jump();
          IB.vfx.spawnDust(this.x, this.y, 0, 6);
          this.applyPhysics();
          this.updateCloth();
          return;
        }

        if (this.grounded) {
          if (input.block) {
            this.crouching = !!input.down;
            this.vx *= 0.65;
            this.state = this.crouching ? 'crouch' : 'idle';
          } else if (input.down) {
            this.crouching = true;
            this.vx *= 0.65;
            this.state = 'crouch';
          } else {
            this.crouching = false;
            const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
            if (moveDir !== 0) {
              const spd = moveDir === this.facing ? this.data.walkSpeed : this.data.backSpeed;
              this.vx = moveDir * spd;
              this.state = 'walk';
            } else {
              this.vx *= 0.7;
              if (Math.abs(this.vx) < 0.2) this.vx = 0;
              this.state = 'idle';
            }
          }
        } else {
          // Mild air drift control
          const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
          this.vx += moveDir * 0.24;
          const maxAir = this.data.walkSpeed * 1.2;
          if (this.vx > maxAir) this.vx = maxAir;
          if (this.vx < -maxAir) this.vx = -maxAir;
          this.state = 'jump';
        }
      } else {
        this.vx *= 0.78;
        if (this.grounded) this.state = 'idle';
      }

      this.applyPhysics();
      this.updateCloth();
    }

    applyPhysics() {
      const wasGrounded = this.grounded;
      if (!this.grounded) {
        this.vy += IB.CONFIG.GRAVITY;
      }
      this.x += this.vx;
      this.y += this.vy;

      // Ground landing
      if (this.y >= IB.CONFIG.GROUND_Y) {
        this.y = IB.CONFIG.GROUND_Y;
        if (!wasGrounded) {
          this.grounded = true;
          this.jumpsLeft = this.data.doubleJump ? 2 : 1;
          if (this.vy > 7) {
            IB.sound.land();
            IB.vfx.spawnDust(this.x, this.y, 0, 5);
          }
          if (this.state === 'jump') {
            this.state = 'idle';
          }
        }
        this.vy = 0;
      }

      // Stage walls
      if (this.x < IB.CONFIG.STAGE_LEFT) {
        this.x = IB.CONFIG.STAGE_LEFT;
        if (this.vx < 0) this.vx = 0;
      }
      if (this.x > IB.CONFIG.STAGE_RIGHT) {
        this.x = IB.CONFIG.STAGE_RIGHT;
        if (this.vx > 0) this.vx = 0;
      }
    }

    updateCloth() {
      const s = this.data.scale;
      const headOffsetY = this.crouching ? -72 * s : -112 * s;
      const anchorX = this.x - this.facing * 8 * s;
      const anchorY = this.y + headOffsetY;
      this.cloth[0].x = anchorX;
      this.cloth[0].y = anchorY;
      const segLen = 9 * s;
      const windX = -this.facing * 1.4 - this.vx * 0.35 + Math.sin(this.animTime * 0.09) * 0.9;
      for (let i = 1; i < this.cloth.length; i++) {
        const prev = this.cloth[i - 1];
        const cur = this.cloth[i];
        cur.x += windX * (0.45 + i * 0.08);
        cur.y += 0.9 + Math.cos(this.animTime * 0.11 + i) * 0.45;
        const dx = cur.x - prev.x;
        const dy = cur.y - prev.y;
        const dist = Math.hypot(dx, dy) || 0.001;
        cur.x = prev.x + (dx / dist) * segLen;
        cur.y = prev.y + (dy / dist) * segLen;
      }
    }

    takeHit(move, attacker, impactX, impactY, isCounter) {
      // Combo damage scaling so touch-of-death loops stay balanced while rewarding combos
      const scale = Math.max(0.45, 1 - this.comboCount * 0.1);
      const counterBonus = isCounter ? 1.15 : 1.0;
      const dmg = Math.round(move.damage * scale * counterBonus);

      this.hp = Math.max(0, this.hp - dmg);
      this.meter = Math.min(IB.CONFIG.MAX_METER, this.meter + Math.round((move.meterGain || 8) * 0.65));
      this.flashFrames = 7;
      this.comboCount++;
      this.comboTimer = 65;
      this.comboDamage += dmg;

      // Cancel active move
      this.currentMove = null;
      this.currentMoveKey = null;
      this.crouching = false;

      const pushDir = attacker.x <= this.x ? 1 : -1;
      this.vx = pushDir * (move.knockback || 6);
      if (move.launchY) {
        this.vy = move.launchY;
        this.grounded = false;
      }

      if (this.hp <= 0) {
        this.state = 'ko';
        this.vx = pushDir * 12;
        this.vy = -10.5;
        this.grounded = false;
      } else if (move.knockdown) {
        this.state = 'knockdown';
        this.knockdownTimer = 26;
      } else {
        this.state = 'hitstun';
        this.hitstun = move.hitstun + (isCounter ? 4 : 0);
      }
      return dmg;
    }

    takeBlock(move, attacker, impactX, impactY) {
      const chip = move.chip || 0;
      // Chip damage cannot KO (classic fair fighting-game rule unless Super)
      if (move.isSuper) {
        this.hp = Math.max(0, this.hp - chip);
      } else {
        this.hp = Math.max(1, this.hp - chip);
      }
      this.meter = Math.min(IB.CONFIG.MAX_METER, this.meter + 5);
      this.guard = Math.max(0, this.guard - (move.guardDamage || 12));
      this.state = 'block';
      this.blockstun = move.blockstun || 12;
      const pushDir = attacker.x <= this.x ? 1 : -1;
      this.vx = pushDir * (move.knockback * 0.6);

      if (this.hp <= 0) {
        this.currentMove = null;
        this.currentMoveKey = null;
        this.crouching = false;
        this.blockstun = 0;
        this.guardBreakTimer = 0;
        this.state = 'ko';
        this.vx = pushDir * 11;
        this.vy = -9.5;
        this.grounded = false;
        this.flashFrames = 7;
        return 'ko';
      }

      if (this.guard <= 0) {
        this.guardBreakTimer = 42;
        this.state = 'hitstun';
        this.hitstun = 42;
        IB.sound.guardBreak();
        IB.vfx.spawnRing(impactX, impactY, 130, '#C82820', 8, 18);
        IB.vfx.spawnStamp(this.x, this.y - 215, '崩', 'GUARD BREAK!', '#C82820');
        return 'break';
      }
      return 'block';
    }
  }

  IB.Fighter = Fighter;
})(window);
