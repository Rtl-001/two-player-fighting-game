// INKBLADE — Procedural Sumi-e VFX, Slash Trails, Ink Splatters & Paper Texture
(function (root) {
  'use strict';
  const IB = (root.InkBlade = root.InkBlade || {});

  class VFXManager {
    constructor() {
      this.particles = [];
      this.slashes = [];
      this.rings = [];
      this.stamps = [];
      this.stains = [];
      this.ghosts = [];
      this.ambient = [];
      this.paperPatternCanvas = null;
    }

    reset(stage) {
      this.particles = [];
      this.slashes = [];
      this.rings = [];
      this.stamps = [];
      this.stains = [];
      this.ghosts = [];
      this.initAmbient(stage);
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
      for (let i = 0; i < 650; i++) {
        const x = rand() * 256;
        const y = rand() * 256;
        const len = 3 + rand() * 14;
        const ang = (rand() - 0.5) * 0.6;
        ctx.strokeStyle = rand() > 0.5 ? 'rgba(92, 74, 54, 0.055)' : 'rgba(255, 250, 240, 0.08)';
        ctx.lineWidth = 0.6 + rand() * 0.9;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
        ctx.stroke();
      }
      for (let i = 0; i < 240; i++) {
        ctx.fillStyle = 'rgba(56, 44, 32, 0.05)';
        ctx.fillRect(rand() * 256, rand() * 256, 1.5, 1.5);
      }
      this.paperPatternCanvas = c;
      return c;
    }

    initAmbient(stage) {
      this.ambient = [];
      const type = stage ? stage.particleType : 'maple';
      const count = type === 'snowember' ? 48 : 30;
      for (let i = 0; i < count; i++) {
        this.ambient.push({
          type,
          x: Math.random() * IB.CONFIG.STAGE_W,
          y: Math.random() * IB.CONFIG.GROUND_Y,
          vx: type === 'firefly' ? (Math.random() - 0.5) * 0.6 : -0.6 - Math.random() * 1.1,
          vy: type === 'firefly' ? (Math.random() - 0.5) * 0.5 : 0.4 + Math.random() * 1.0,
          size: 3 + Math.random() * 5,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 0.06,
          phase: Math.random() * Math.PI * 2,
          isEmber: type === 'snowember' && i % 4 === 0,
        });
      }
    }

    spawnSlash(x, y, facing, radius, color, style, heavy) {
      this.slashes.push({
        x,
        y,
        facing,
        radius: radius || 95,
        color: color || '#C82820',
        style: style || 'horizontal',
        heavy: !!heavy,
        life: heavy ? 13 : 9,
        maxLife: heavy ? 13 : 9,
      });
    }

    spawnHitSparks(x, y, facing, color, heavy) {
      const count = heavy ? 22 : 12;
      for (let i = 0; i < count; i++) {
        const spread = (Math.random() - 0.5) * 2.4;
        const speed = (heavy ? 7 : 4.5) + Math.random() * (heavy ? 13 : 8);
        this.particles.push({
          x,
          y,
          vx: Math.cos(spread) * speed * facing + (Math.random() - 0.5) * 3,
          vy: Math.sin(spread) * speed - (heavy ? 2.5 : 1.0),
          gravity: 0.34,
          size: (heavy ? 4 : 2.5) + Math.random() * (heavy ? 7 : 4),
          color: i % 3 === 0 ? '#141210' : i % 3 === 1 ? color : '#F4D58D',
          shape: i % 2 === 0 ? 'streak' : 'ink',
          life: 12 + Math.floor(Math.random() * 14),
          maxLife: 26,
        });
      }
      // Floor ink splatters on heavy hits
      if (heavy) {
        for (let i = 0; i < 6; i++) {
          this.stains.push({
            x: x + (Math.random() - 0.5) * 90 + facing * 30,
            y: IB.CONFIG.GROUND_Y + 2 + Math.random() * 12,
            rx: 8 + Math.random() * 20,
            ry: 2.5 + Math.random() * 4.5,
            color: i % 2 === 0 ? '#141210' : color,
            life: 280 + Math.floor(Math.random() * 120),
            maxLife: 400,
          });
        }
        if (this.stains.length > 36) this.stains.splice(0, this.stains.length - 36);
      }
    }

    spawnBlockSparks(x, y, parry) {
      const count = parry ? 24 : 10;
      for (let i = 0; i < count; i++) {
        const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.3;
        const spd = parry ? 6 + Math.random() * 10 : 3 + Math.random() * 6;
        this.particles.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          gravity: 0.12,
          size: parry ? 4 + Math.random() * 5 : 2.5 + Math.random() * 3,
          color: parry ? (i % 2 === 0 ? '#E8B84B' : '#FFF7E0') : '#EAE0CE',
          shape: 'streak',
          life: parry ? 18 + Math.floor(Math.random() * 10) : 11,
          maxLife: 28,
        });
      }
      this.spawnRing(x, y, parry ? 118 : 54, parry ? '#E8B84B' : '#1E3A52', parry ? 7 : 4, parry ? 18 : 10);
      if (parry) {
        this.spawnRing(x, y, 76, '#C82820', 4, 14);
      }
    }

    spawnDust(x, y, dir, count) {
      const n = count || 7;
      for (let i = 0; i < n; i++) {
        this.particles.push({
          x: x + (Math.random() - 0.5) * 24,
          y: y - 4 - Math.random() * 8,
          vx: (dir || 0) * (1.5 + Math.random() * 3) + (Math.random() - 0.5) * 2.5,
          vy: -0.6 - Math.random() * 2.2,
          gravity: -0.02,
          size: 7 + Math.random() * 11,
          color: 'rgba(130, 114, 92, 0.55)',
          shape: 'smoke',
          life: 16 + Math.floor(Math.random() * 12),
          maxLife: 28,
        });
      }
    }

    spawnSmokeTeleport(x, y) {
      for (let i = 0; i < 18; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 1 + Math.random() * 4.5;
        this.particles.push({
          x: x + (Math.random() - 0.5) * 26,
          y: y - 50 + (Math.random() - 0.5) * 70,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 0.8,
          gravity: -0.02,
          size: 12 + Math.random() * 18,
          color: i % 3 === 0 ? 'rgba(20, 18, 16, 0.72)' : 'rgba(220, 210, 192, 0.72)',
          shape: 'smoke',
          life: 20 + Math.floor(Math.random() * 12),
          maxLife: 32,
        });
      }
    }

    spawnRing(x, y, maxR, color, lineWidth, life) {
      this.rings.push({
        x,
        y,
        r: 10,
        maxR: maxR || 90,
        color: color || '#C82820',
        lineWidth: lineWidth || 5,
        life: life || 14,
        maxLife: life || 14,
      });
    }

    spawnStamp(x, y, kanji, sub, color) {
      this.stamps.push({
        x: Math.max(140, Math.min(IB.CONFIG.STAGE_W - 140, x)),
        y: Math.max(120, Math.min(IB.CONFIG.GROUND_Y - 70, y)),
        kanji,
        sub: sub || '',
        color: color || '#C82820',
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
        tint: tint || fighter.data.palette.primary,
        life: 11,
        maxLife: 11,
      });
    }

    update() {
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vy += p.gravity;
        p.vx *= 0.96;
        p.life--;
        if (p.life <= 0) this.particles.splice(i, 1);
      }

      for (let i = this.slashes.length - 1; i >= 0; i--) {
        this.slashes[i].life--;
        if (this.slashes[i].life <= 0) this.slashes.splice(i, 1);
      }

      for (let i = this.rings.length - 1; i >= 0; i--) {
        const r = this.rings[i];
        r.life--;
        const t = 1 - r.life / r.maxLife;
        r.r = 10 + (r.maxR - 10) * (1 - Math.pow(1 - t, 3));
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

      // Ambient stage particles
      for (let i = 0; i < this.ambient.length; i++) {
        const a = this.ambient[i];
        a.phase += 0.04;
        if (a.type === 'maple') {
          a.x += a.vx + Math.sin(a.phase) * 0.6;
          a.y += a.vy + Math.cos(a.phase * 0.7) * 0.25;
          a.rot += a.vrot;
          if (a.y > IB.CONFIG.GROUND_Y + 12 || a.x < -20) {
            a.x = Math.random() * (IB.CONFIG.STAGE_W + 240);
            a.y = -15;
          }
        } else if (a.type === 'firefly') {
          a.x += Math.sin(a.phase * 0.9) * 0.7;
          a.y += Math.cos(a.phase * 1.1) * 0.45;
        } else {
          if (a.isEmber) {
            a.x += Math.sin(a.phase) * 0.8 + 0.4;
            a.y -= 1.2 + Math.random() * 0.4;
            if (a.y < -10) {
              a.y = IB.CONFIG.GROUND_Y;
              a.x = Math.random() * IB.CONFIG.STAGE_W;
            }
          } else {
            a.x += a.vx * 0.8 + Math.sin(a.phase) * 0.4;
            a.y += a.vy * 1.2;
            if (a.y > IB.CONFIG.GROUND_Y + 10 || a.x < -10) {
              a.x = Math.random() * (IB.CONFIG.STAGE_W + 140);
              a.y = -10;
            }
          }
        }
      }
    }
  }

  IB.vfx = new VFXManager();
})(window);
