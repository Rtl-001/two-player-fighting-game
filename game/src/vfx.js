// INKBLADE — Procedural Sumi-e VFX, Cel Impact Flares, Ink Splatters, Stage Weather & Paper Texture
(function (root) {
  'use strict';
  const IB = (root.InkBlade = root.InkBlade || {});

  class VFXManager {
    constructor() {
      this.particles = [];
      this.slashes = [];
      this.rings = [];
      this.flares = [];
      this.stamps = [];
      this.stains = [];
      this.ghosts = [];
      this.ambient = [];
      this.rain = [];
      this.paperPatternCanvas = null;

      // Purely visual camera micro-juice (read only by renderer.js; never touches gameplay/frame data)
      this.visualShakeX = 0;
      this.visualShakeY = 0;
      this.visualShakeMag = 0;
      this.visualShakeRot = 0;
      this.screenFlash = { alpha: 0, color: '#FFF4D4', x: 640, y: 360, radius: 520 };
    }

    reset(stage) {
      this.particles = [];
      this.slashes = [];
      this.rings = [];
      this.flares = [];
      this.stamps = [];
      this.stains = [];
      this.ghosts = [];
      this.visualShakeX = 0;
      this.visualShakeY = 0;
      this.visualShakeMag = 0;
      this.visualShakeRot = 0;
      this.screenFlash.alpha = 0;
      this.initAmbient(stage);
    }

    addVisualShake(mag, dirX, dirY, rotKick) {
      if (mag > this.visualShakeMag) {
        this.visualShakeMag = Math.min(18, mag);
      } else {
        this.visualShakeMag = Math.min(18, this.visualShakeMag + mag * 0.35);
      }
      this.visualShakeX += (dirX || 0) * mag * 0.65;
      this.visualShakeY += (dirY || 0) * mag * 0.45;
      if (rotKick) {
        this.visualShakeRot = Math.max(-0.012, Math.min(0.012, this.visualShakeRot + rotKick));
      }
    }

    triggerFlash(x, y, color, alpha, radius) {
      this.screenFlash.x = x;
      this.screenFlash.y = y;
      this.screenFlash.color = color || '#FFF5D8';
      this.screenFlash.alpha = Math.max(this.screenFlash.alpha, alpha || 0.28);
      this.screenFlash.radius = radius || 520;
    }

    getPaperCanvas() {
      if (this.paperPatternCanvas) return this.paperPatternCanvas;
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext('2d');
      ctx.fillStyle = 'rgba(244, 236, 220, 0)';
      ctx.fillRect(0, 0, 256, 256);

      // Fine washi paper fibers & woodblock grain (deterministic PRNG)
      let seed = 13379;
      const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };
      for (let i = 0; i < 720; i++) {
        const x = rand() * 256;
        const y = rand() * 256;
        const len = 3 + rand() * 15;
        const ang = (rand() - 0.5) * 0.65;
        ctx.strokeStyle = rand() > 0.5 ? 'rgba(92, 74, 54, 0.052)' : 'rgba(255, 250, 240, 0.075)';
        ctx.lineWidth = 0.55 + rand() * 0.85;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
        ctx.stroke();
      }
      for (let i = 0; i < 260; i++) {
        ctx.fillStyle = 'rgba(56, 44, 32, 0.045)';
        ctx.fillRect(rand() * 256, rand() * 256, 1.5, 1.5);
      }
      this.paperPatternCanvas = c;
      return c;
    }

    initAmbient(stage) {
      this.ambient = [];
      this.rain = [];
      const type = stage ? stage.particleType : 'maple';
      const W = IB.CONFIG.STAGE_W;
      const gy = IB.CONFIG.GROUND_Y;

      // Harbor weather is frame-driven in Renderer: layered rain, water ripples and wet-stone reflections.
      if (type === 'rain') return;

      if (type === 'maple') {
        // Layered autumn maple leaves + drifting golden dust motes
        const maplePalette = ['#C82820', '#A82018', '#D95B26', '#E08A2E', '#8F1914'];
        for (let i = 0; i < 42; i++) {
          const depth = 0.55 + Math.random() * 0.85;
          this.ambient.push({
            type: 'maple',
            sub: i < 32 ? 'leaf' : 'mote',
            x: Math.random() * (W + 160) - 60,
            y: Math.random() * gy,
            vx: (-0.55 - Math.random() * 1.15) * depth,
            vy: (0.45 + Math.random() * 0.95) * depth,
            size: (i < 32 ? 5.5 + Math.random() * 5.5 : 2 + Math.random() * 2.5) * depth,
            rot: Math.random() * Math.PI * 2,
            vrot: (Math.random() - 0.5) * 0.075,
            phase: Math.random() * Math.PI * 2,
            depth,
            color: maplePalette[i % maplePalette.length],
          });
        }
      } else if (type === 'firefly') {
        // Bamboo Moon Courtyard: glowing golden fireflies + drifting bamboo leaves + fine moonlit rain streaks
        for (let i = 0; i < 42; i++) {
          const isLeaf = i >= 28;
          const depth = 0.6 + Math.random() * 0.75;
          this.ambient.push({
            type: 'firefly',
            sub: isLeaf ? 'bambooleaf' : 'firefly',
            x: Math.random() * W,
            y: isLeaf ? Math.random() * gy : 70 + Math.random() * (gy - 90),
            vx: isLeaf ? -0.8 - Math.random() * 0.9 : (Math.random() - 0.5) * 0.55,
            vy: isLeaf ? 0.55 + Math.random() * 0.7 : (Math.random() - 0.5) * 0.4,
            size: isLeaf ? 6 + Math.random() * 5 : 3 + Math.random() * 4.5,
            rot: Math.random() * Math.PI * 2,
            vrot: (Math.random() - 0.5) * 0.05,
            phase: Math.random() * Math.PI * 2,
            depth,
          });
        }
        // Fine diagonal silver-celadon rain streaks for rich nocturnal courtyard atmosphere
        for (let i = 0; i < 64; i++) {
          const depth = 0.45 + Math.random() * 0.95;
          this.rain.push({
            x: Math.random() * (W + 260) - 80,
            y: Math.random() * (gy + 40),
            vx: -2.4 * depth,
            vy: (10.5 + Math.random() * 5.5) * depth,
            len: (16 + Math.random() * 18) * depth,
            alpha: (0.12 + Math.random() * 0.16) * depth,
            width: 0.7 + depth * 0.7,
          });
        }
      } else if (type === 'blizzard') {
        // Frostbound Torii: layered crystalline snowflakes + fine drifting powder + pale frost mist streaks
        for (let i = 0; i < 76; i++) {
          const depth = 0.48 + Math.random() * 0.96;
          const sub = i < 14 ? 'crystal' : i < 66 ? 'flake' : 'gust';
          this.ambient.push({
            type: 'blizzard',
            sub,
            x: Math.random() * (W + 240) - 80,
            y: Math.random() * gy,
            vx: (sub === 'gust' ? -3.4 - Math.random() * 1.8 : -0.95 - Math.random() * 1.25) * depth,
            vy: (sub === 'gust' ? 0.35 + Math.random() * 0.4 : 0.72 + Math.random() * 1.15) * depth,
            size:
              sub === 'crystal'
                ? (5.2 + Math.random() * 4.5) * depth
                : sub === 'gust'
                ? (28 + Math.random() * 36) * depth
                : (2.0 + Math.random() * 3.8) * depth,
            rot: Math.random() * Math.PI * 2,
            vrot: (Math.random() - 0.5) * 0.045,
            phase: Math.random() * Math.PI * 2,
            depth,
          });
        }
      } else {
        // Ash & Snow Shrine: multi-depth wind-swept snow flurries + rising glowing volcanic embers
        for (let i = 0; i < 72; i++) {
          const isEmber = i % 3 === 0;
          const depth = 0.5 + Math.random() * 0.9;
          this.ambient.push({
            type: 'snowember',
            isEmber,
            x: Math.random() * (W + 200) - 60,
            y: Math.random() * gy,
            vx: isEmber ? 0.35 + Math.random() * 0.7 : (-1.2 - Math.random() * 1.4) * depth,
            vy: isEmber ? -(1.1 + Math.random() * 1.3) * depth : (0.9 + Math.random() * 1.3) * depth,
            size: (isEmber ? 2.8 + Math.random() * 4.2 : 2.2 + Math.random() * 4.2) * depth,
            rot: Math.random() * Math.PI * 2,
            vrot: (Math.random() - 0.5) * 0.06,
            phase: Math.random() * Math.PI * 2,
            depth,
          });
        }
      }
    }

    spawnFlare(x, y, size, color, secondary, spikes, life, rot) {
      this.flares.push({
        x,
        y,
        size: size || 58,
        color: color || '#FFF8E2',
        secondary: secondary || '#E8B84B',
        spikes: spikes || 4,
        rot: rot != null ? rot : (Math.random() - 0.5) * 0.5,
        life: life || 11,
        maxLife: life || 11,
      });
    }

    spawnSlash(x, y, facing, radius, color, style, heavy) {
      const life = style === 'super' ? 16 : heavy ? 13 : 9;
      this.slashes.push({
        x,
        y,
        facing,
        radius: radius || 95,
        color: color || '#C82820',
        style: style || 'horizontal',
        heavy: !!heavy,
        life,
        maxLife: life,
      });

      // Spin off fine sumi-e ink droplets from the blade sweep
      const dropCount = style === 'super' ? 12 : heavy ? 7 : 4;
      for (let i = 0; i < dropCount; i++) {
        const ang = (Math.random() - 0.5) * 1.9;
        const r = (radius || 95) * (0.65 + Math.random() * 0.42);
        const px = x + Math.cos(ang) * r * facing;
        const py = y + Math.sin(ang) * r;
        const spd = 2.5 + Math.random() * (heavy ? 6.5 : 4);
        this.particles.push({
          x: px,
          y: py,
          vx: Math.cos(ang) * spd * facing,
          vy: Math.sin(ang) * spd - 0.6,
          gravity: 0.22,
          size: (heavy ? 3.2 : 2.2) + Math.random() * 3.5,
          color: i % 2 === 0 ? '#141210' : color || '#C82820',
          shape: 'inkdrop',
          life: 10 + Math.floor(Math.random() * 10),
          maxLife: 20,
        });
      }
    }

    spawnHitSparks(x, y, facing, color, heavy) {
      const count = heavy ? 34 : 18;
      // 1. Sharp cel-shaded impact starburst flare
      this.spawnFlare(
        x,
        y,
        heavy ? 76 : 44,
        '#FFFDF2',
        heavy ? '#E8B84B' : color || '#C82820',
        heavy ? 8 : 4,
        heavy ? 12 : 8,
        facing > 0 ? -0.18 : 0.18
      );
      if (heavy) {
        this.spawnFlare(x, y, 52, color || '#C82820', '#141210', 6, 14, 0.42);
        this.spawnRing(x, y, 68, '#141210', 6, 11);
      }

      // 2. Multi-layered razor sparks, tapered ink-splatter droplets & blazing embers
      for (let i = 0; i < count; i++) {
        const spread = (Math.random() - 0.5) * (heavy ? 2.6 : 2.1);
        const speed = (heavy ? 6.5 : 4.5) + Math.random() * (heavy ? 16 : 9.5);
        const role = i % 5;
        let shape = 'streak';
        let pCol = '#FFF6DC';
        let grav = 0.28;
        let sz = (heavy ? 3.5 : 2.3) + Math.random() * (heavy ? 6.5 : 3.8);

        if (role === 0) {
          shape = 'inkdrop';
          pCol = '#141210';
          grav = 0.42;
          sz *= 1.15;
        } else if (role === 1) {
          shape = 'inkdrop';
          pCol = color || '#C82820';
          grav = 0.36;
        } else if (role === 2) {
          shape = 'streak';
          pCol = '#FFF9E6';
          grav = 0.14;
        } else if (role === 3) {
          shape = 'streak';
          pCol = '#F4C95D';
          grav = 0.18;
        } else {
          shape = 'ember';
          pCol = i % 2 === 0 ? color || '#C82820' : '#E8B84B';
          grav = 0.24;
          sz *= 0.85;
        }

        const life = (heavy ? 14 : 10) + Math.floor(Math.random() * (heavy ? 16 : 11));
        this.particles.push({
          x: x + (Math.random() - 0.5) * 8,
          y: y + (Math.random() - 0.5) * 8,
          vx: Math.cos(spread) * speed * facing + (Math.random() - 0.5) * 3.5,
          vy: Math.sin(spread) * speed - (heavy ? 2.8 : 1.2),
          gravity: grav,
          size: sz,
          color: pCol,
          shape,
          life,
          maxLife: life,
        });
      }

      // 3. Purely visual directional kick & brief impact radial flash
      this.addVisualShake(heavy ? 6.5 : 2.6, facing, -0.35, heavy ? facing * 0.0045 : 0);
      if (heavy) {
        this.triggerFlash(x, y, '#FFF4D6', 0.24, 340);
      }

      // 4. Organic multi-blob floor ink splatters on heavy hits
      if (heavy) {
        for (let i = 0; i < 8; i++) {
          this.stains.push({
            x: x + (Math.random() - 0.5) * 115 + facing * 34,
            y: IB.CONFIG.GROUND_Y + 2 + Math.random() * 14,
            rx: 6 + Math.random() * 22,
            ry: 2.2 + Math.random() * 5,
            rot: (Math.random() - 0.5) * 0.35,
            color: i % 3 === 0 ? color : '#141210',
            life: 280 + Math.floor(Math.random() * 140),
            maxLife: 420,
          });
        }
        if (this.stains.length > 44) this.stains.splice(0, this.stains.length - 44);
      }
    }

    spawnBlockSparks(x, y, parry) {
      const count = parry ? 40 : 16;

      if (parry) {
        // MIKIRI PARRY / WEAPON CLASH: blinding twin-layered cel starburst + triple calligraphic shockwave!
        this.spawnFlare(x, y, 118, '#FFFDF5', '#E8B84B', 8, 17, 0.14);
        this.spawnFlare(x, y, 82, '#FFE082', '#C82820', 4, 15, 0.78);
        this.spawnRing(x, y, 148, '#FFF4D2', 9, 20);
        this.spawnRing(x, y, 118, '#E8B84B', 7, 18);
        this.spawnRing(x, y, 84, '#C82820', 5, 15);
        this.addVisualShake(7.5, 0, -0.6, 0.005);
        this.triggerFlash(x, y, '#FFE9A8', 0.34, 480);
      } else {
        // Standard guard steel sparks
        this.spawnFlare(x, y, 42, '#FFF9EE', '#5D8AA8', 4, 9, 0.32);
        this.spawnRing(x, y, 60, '#1E3A52', 4.5, 11);
        this.addVisualShake(2.2, 0, 0, 0);
      }

      for (let i = 0; i < count; i++) {
        const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.28;
        const spd = parry ? 5.5 + Math.random() * 14.5 : 3.2 + Math.random() * 7;
        const life = parry ? 16 + Math.floor(Math.random() * 14) : 10 + Math.floor(Math.random() * 6);
        const isInk = parry && i % 6 === 0;
        this.particles.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          gravity: isInk ? 0.32 : 0.12,
          size: parry ? 3.5 + Math.random() * 6.5 : 2.4 + Math.random() * 3.4,
          color: parry
            ? isInk
              ? '#141210'
              : i % 4 === 0
              ? '#FFFDF2'
              : i % 4 === 1
              ? '#F3C754'
              : i % 4 === 2
              ? '#E89B35'
              : '#D6382E'
            : i % 2 === 0
            ? '#F0E7D5'
            : '#6E9AB5',
          shape: isInk ? 'inkdrop' : i % 5 === 4 ? 'ember' : 'streak',
          life,
          maxLife: life,
        });
      }
    }

    spawnDust(x, y, dir, count) {
      const n = count || 8;
      for (let i = 0; i < n; i++) {
        const life = 16 + Math.floor(Math.random() * 14);
        this.particles.push({
          x: x + (Math.random() - 0.5) * 28,
          y: y - 4 - Math.random() * 8,
          vx: (dir || 0) * (1.5 + Math.random() * 3.4) + (Math.random() - 0.5) * 2.8,
          vy: -0.6 - Math.random() * 2.4,
          gravity: -0.02,
          size: 7 + Math.random() * 12,
          color: i % 3 === 0 ? 'rgba(92, 78, 62, 0.45)' : 'rgba(168, 152, 128, 0.52)',
          shape: 'smoke',
          life,
          maxLife: life,
        });
      }
    }

    spawnSmokeTeleport(x, y) {
      this.spawnRing(x, y - 55, 72, '#141210', 5, 13);
      for (let i = 0; i < 22; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 1.2 + Math.random() * 5.2;
        const life = 20 + Math.floor(Math.random() * 14);
        this.particles.push({
          x: x + (Math.random() - 0.5) * 30,
          y: y - 54 + (Math.random() - 0.5) * 76,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 0.9,
          gravity: -0.025,
          size: 12 + Math.random() * 20,
          color: i % 3 === 0 ? 'rgba(20, 18, 16, 0.78)' : 'rgba(226, 216, 198, 0.72)',
          shape: 'smoke',
          life,
          maxLife: life,
        });
      }
    }

    spawnRing(x, y, maxR, color, lineWidth, life) {
      const rMax = maxR || 90;
      const rLife = life || 14;
      this.rings.push({
        x,
        y,
        r: 12,
        maxR: rMax,
        color: color || '#C82820',
        lineWidth: lineWidth || 5,
        life: rLife,
        maxLife: rLife,
        startAng: Math.random() * Math.PI * 2,
        spin: (Math.random() > 0.5 ? 1 : -1) * (0.04 + Math.random() * 0.05),
      });

      // Dramatic Super Flash / KO shockwave auto-enhancements (purely visual)
      if (rMax >= 180) {
        const isKO = color === '#C82820';
        this.spawnFlare(x, y, isKO ? 155 : 135, '#FFFDF5', color, 8, 22, 0.2);
        this.rings.push({
          x,
          y,
          r: 8,
          maxR: rMax * 0.68,
          color: isKO ? '#141210' : '#FFF4D2',
          lineWidth: (lineWidth || 8) * 0.75,
          life: Math.max(10, rLife - 4),
          maxLife: Math.max(10, rLife - 4),
          startAng: Math.random() * Math.PI * 2,
          spin: -0.06,
        });
        this.addVisualShake(isKO ? 11 : 7, 0, -0.5, isKO ? 0.009 : 0.004);
        this.triggerFlash(x, y, isKO ? '#FFE8D8' : '#FFE8A0', isKO ? 0.42 : 0.3, 640);
      }
    }

    spawnStamp(x, y, kanji, sub, color) {
      this.stamps.push({
        x: Math.max(140, Math.min(IB.CONFIG.STAGE_W - 140, x)),
        y: Math.max(120, Math.min(IB.CONFIG.GROUND_Y - 70, y)),
        kanji,
        sub: sub || '',
        color: color || '#C82820',
        tilt: (Math.random() - 0.5) * 0.14,
        life: 44,
        maxLife: 44,
      });
    }

    spawnGhost(fighter, tint) {
      this.ghosts.push({
        x: fighter.x,
        y: fighter.y,
        facing: fighter.facing,
        state: fighter.state,
        crouch: fighter.crouching,
        scale: fighter.data.scale,
        headgear: fighter.data.headgear,
        tint: tint || fighter.data.palette.primary,
        life: 12,
        maxLife: 12,
      });
    }

    update() {
      // Decay pure-visual camera micro-juice
      if (this.visualShakeMag > 0.15) {
        this.visualShakeMag *= 0.78;
      } else {
        this.visualShakeMag = 0;
      }
      this.visualShakeX *= 0.74;
      this.visualShakeY *= 0.74;
      this.visualShakeRot *= 0.76;
      if (Math.abs(this.visualShakeX) < 0.08) this.visualShakeX = 0;
      if (Math.abs(this.visualShakeY) < 0.08) this.visualShakeY = 0;
      if (Math.abs(this.visualShakeRot) < 0.0002) this.visualShakeRot = 0;
      if (this.screenFlash.alpha > 0.01) {
        this.screenFlash.alpha *= 0.72;
      } else {
        this.screenFlash.alpha = 0;
      }

      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vy += p.gravity;
        p.vx *= p.shape === 'inkdrop' ? 0.94 : 0.96;
        p.life--;
        if (p.life <= 0) this.particles.splice(i, 1);
      }

      for (let i = this.slashes.length - 1; i >= 0; i--) {
        this.slashes[i].life--;
        if (this.slashes[i].life <= 0) this.slashes.splice(i, 1);
      }

      for (let i = this.flares.length - 1; i >= 0; i--) {
        this.flares[i].life--;
        this.flares[i].rot += 0.02;
        if (this.flares[i].life <= 0) this.flares.splice(i, 1);
      }

      for (let i = this.rings.length - 1; i >= 0; i--) {
        const r = this.rings[i];
        r.life--;
        r.startAng += r.spin || 0.04;
        const t = 1 - r.life / r.maxLife;
        r.r = 12 + (r.maxR - 12) * (1 - Math.pow(1 - t, 3));
        if (r.life <= 0) this.rings.splice(i, 1);
      }

      for (let i = this.stamps.length - 1; i >= 0; i--) {
        this.stamps[i].y -= 0.45;
        this.stamps[i].life--;
        if (this.stamps[i].life <= 0) this.stamps.splice(i, 1);
      }

      for (let i = this.stains.length - 1; i >= 0; i--) {
        this.stains[i].life--;
        if (this.stains[i].life <= 0) this.stains.splice(i, 1);
      }

      for (let i = this.ghosts.length - 1; i >= 0; i--) {
        this.ghosts[i].life--;
        if (this.ghosts[i].life <= 0) this.ghosts.splice(i, 1);
      }

      const W = IB.CONFIG.STAGE_W;
      const gy = IB.CONFIG.GROUND_Y;

      // Ambient stage weather particles
      for (let i = 0; i < this.ambient.length; i++) {
        const a = this.ambient[i];
        a.phase += 0.042;
        if (a.type === 'maple') {
          if (a.sub === 'mote') {
            a.x += a.vx * 0.45 + Math.sin(a.phase * 0.6) * 0.3;
            a.y += Math.cos(a.phase * 0.8) * 0.25 - 0.1;
            if (a.x < -30) a.x = W + 30;
            if (a.y < 20) a.y = gy - 20;
          } else {
            a.x += a.vx + Math.sin(a.phase) * 0.85;
            a.y += a.vy + Math.cos(a.phase * 0.75) * 0.35;
            a.rot += a.vrot;
            if (a.y > gy + 14 || a.x < -40) {
              a.x = Math.random() * (W + 260);
              a.y = -18;
            }
          }
        } else if (a.type === 'firefly') {
          if (a.sub === 'bambooleaf') {
            a.x += a.vx + Math.sin(a.phase) * 0.55;
            a.y += a.vy;
            a.rot += a.vrot;
            if (a.y > gy + 10 || a.x < -30) {
              a.x = Math.random() * (W + 180);
              a.y = -14;
            }
          } else {
            a.x += Math.sin(a.phase * 0.85) * 0.75;
            a.y += Math.cos(a.phase * 1.15) * 0.45;
          }
        } else if (a.type === 'blizzard') {
          if (a.sub === 'gust') {
            a.x += a.vx;
            a.y += a.vy + Math.sin(a.phase * 0.6) * 0.3;
            if (a.x < -90 || a.y > gy + 20) {
              a.x = W + 60 + Math.random() * 160;
              a.y = 40 + Math.random() * (gy - 60);
            }
          } else {
            a.x += a.vx + Math.sin(a.phase * 0.85) * 0.65;
            a.y += a.vy + Math.cos(a.phase * 0.6) * 0.2;
            a.rot += a.vrot;
            if (a.y > gy + 14 || a.x < -36) {
              a.x = Math.random() * (W + 260);
              a.y = -16;
            }
          }
        } else {
          if (a.isEmber) {
            a.x += a.vx + Math.sin(a.phase * 1.3) * 0.85;
            a.y += a.vy;
            if (a.y < -16 || a.x > W + 40) {
              a.y = gy + 6;
              a.x = Math.random() * W;
            }
          } else {
            a.x += a.vx + Math.sin(a.phase * 0.9) * 0.5;
            a.y += a.vy;
            if (a.y > gy + 12 || a.x < -30) {
              a.x = Math.random() * (W + 220);
              a.y = -14;
            }
          }
        }
      }

      // Diagonal moonlit rain streaks (Bamboo Courtyard)
      for (let i = 0; i < this.rain.length; i++) {
        const r = this.rain[i];
        r.x += r.vx;
        r.y += r.vy;
        if (r.y > gy + 10 || r.x < -40) {
          r.x = Math.random() * (W + 260);
          r.y = -24 - Math.random() * 40;
        }
      }
    }
  }

  IB.vfx = new VFXManager();
})(window);
