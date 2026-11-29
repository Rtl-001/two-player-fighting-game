// INKBLADE — Sumi-e & Ukiyo-e 2D Canvas Renderer + Arcade HUD
(function (root) {
  'use strict';
  const IB = (root.InkBlade = root.InkBlade || {});

  const VISUAL_SCALE = 1.52; // Enlarges fighters visually to ~30% viewport height without altering hitboxes/hurtboxes

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.paperPattern = null;
      this.camX = IB.CONFIG.STAGE_W / 2;
      this.camY = IB.CONFIG.STAGE_H / 2;
      this.camZoom = 1.0;
    }

    ensurePaperPattern() {
      if (!this.paperPattern) {
        const pc = IB.vfx.getPaperCanvas();
        this.paperPattern = this.ctx.createPattern(pc, 'repeat');
      }
      return this.paperPattern;
    }

    render(game) {
      const ctx = this.ctx;
      const W = IB.CONFIG.STAGE_W;
      const H = IB.CONFIG.STAGE_H;
      const p1 = game.fighters[0];
      const p2 = game.fighters[1];
      const stage = game.stage;

      // Update dynamic fighting camera
      const midX = (p1.x + p2.x) * 0.5;
      const dist = Math.abs(p1.x - p2.x);
      let targetZoom = 1.0 + Math.max(0, Math.min(0.13, (460 - dist) / 2600));
      if (game.superFreeze > 0) targetZoom = 1.18;
      if (game.koSlowMo > 0) targetZoom = 1.16;

      this.camZoom += (targetZoom - this.camZoom) * 0.1;
      const halfViewW = (W * 0.5) / this.camZoom;
      const clampedMidX = Math.max(halfViewW, Math.min(W - halfViewW, midX));
      this.camX += (clampedMidX - this.camX) * 0.14;
      const targetCamY = H * 0.5 + (1 - 1 / this.camZoom) * 110;
      this.camY += (targetCamY - this.camY) * 0.12;

      // Screen shake offset
      const shakeX = game.shake > 0 ? (Math.random() - 0.5) * game.shake * 2 : 0;
      const shakeY = game.shake > 0 ? (Math.random() - 0.5) * game.shake * 1.6 : 0;

      ctx.save();
      ctx.clearRect(0, 0, W, H);

      // Apply camera transform
      ctx.translate(W * 0.5 + shakeX, H * 0.5 + shakeY);
      ctx.scale(this.camZoom, this.camZoom);
      ctx.translate(-this.camX, -this.camY);

      // 1. Background Stage (or Dramatic Super / KO Monochrome Backdrop)
      if (game.koFlash > 0) {
        this.drawDramaticBackdrop(ctx, W, H, '#F4EAD5', '#C82820', game.koImpactX, game.koImpactY);
      } else if (game.superFreeze > 0) {
        this.drawDramaticBackdrop(ctx, W, H, '#141210', '#E8B84B', game.superCaster.x, game.superCaster.y - 115);
      } else {
        this.drawStage(ctx, stage, game.frame, this.camX - W * 0.5);
      }

      // 2. Floor ink splatters
      this.drawFloorStains(ctx);

      // 3. Afterimages
      this.drawGhosts(ctx);

      // 4. Fighters (draw attacker on top)
      const first = p1.state === 'attack' && p2.state !== 'attack' ? p2 : p1;
      const second = first === p1 ? p2 : p1;
      this.drawFighter(ctx, first, game);
      this.drawFighter(ctx, second, game);

      // 5. Projectiles
      this.drawProjectiles(ctx, game.projectiles, game.frame);

      // 6. Calligraphic slash arcs, rings, particles
      this.drawSlashes(ctx);
      this.drawRings(ctx);
      this.drawParticles(ctx);

      // 6b. Near-foreground framing parallax layer (purely edge/bottom depth, never obscures combat)
      if (game.koFlash <= 0 && game.superFreeze <= 0) {
        this.drawStageForeground(ctx, stage, game.frame, this.camX - W * 0.5);
      }

      // 7. Training Hitbox / Hurtbox overlay
      if (game.showHitboxes) {
        this.drawDebugBoxes(ctx, p1, p2, game.projectiles);
      }

      // 8. Floating Kanji Stamps (world space)
      this.drawStamps(ctx);

      ctx.restore();

      // 9. Washi paper grain overlay & subtle woodblock vignette border
      this.drawPaperOverlay(ctx, W, H);

      // 10. Super Art Banner during Super Freeze
      if (game.superFreeze > 0 && game.superMove) {
        this.drawSuperBanner(ctx, W, H, game.superCaster, game.superMove);
      }

      // 11. Arcade HUD (only during match / training)
      if (game.screen === 'playing' || game.screen === 'paused' || game.screen === 'matchOver') {
        this.drawHUD(ctx, W, H, game);
      }

      // 12. Round / KO Center Callouts
      if (game.bannerTimer > 0 && game.bannerText) {
        this.drawCenterBanner(ctx, W, H, game.bannerText, game.bannerKanji, game.bannerSub, game.bannerTimer);
      }
    }

    drawDramaticBackdrop(ctx, W, H, bg, accent, fx, fy) {
      ctx.fillStyle = bg;
      ctx.fillRect(-100, -100, W + 200, H + 200);
      // Radial woodblock focus rays
      ctx.save();
      ctx.translate(fx || W * 0.5, fy || H * 0.45);
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.22;
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * 1400, Math.sin(a) * 1400);
        ctx.lineTo(Math.cos(a + 0.06) * 1400, Math.sin(a + 0.06) * 1400);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // Ground ink horizon line
      ctx.fillStyle = '#141210';
      ctx.fillRect(-100, IB.CONFIG.GROUND_Y, W + 200, H - IB.CONFIG.GROUND_Y + 120);
    }

    drawStage(ctx, stage, frame, camOffset) {
      const W = IB.CONFIG.STAGE_W;
      const H = IB.CONFIG.STAGE_H;
      const gy = IB.CONFIG.GROUND_Y;

      // Sky gradient
      const sky = ctx.createLinearGradient(0, 0, 0, gy);
      sky.addColorStop(0, stage.skyTop);
      sky.addColorStop(1, stage.skyBottom);
      ctx.fillStyle = sky;
      ctx.fillRect(-120, -120, W + 240, gy + 140);

      // Woodblock Sun / Moon disk
      const sunX = W * 0.5 - camOffset * 0.12;
      const sunY = stage.id === 'bamboo' ? 175 : 210;
      const sunR = stage.id === 'torii' ? 128 : 98;
      ctx.save();
      ctx.fillStyle = stage.sunColor;
      ctx.globalAlpha = stage.id === 'bamboo' ? 0.92 : 0.86;
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
      ctx.fill();
      // Subtle ink halo ring
      ctx.strokeStyle = stage.sunColor;
      ctx.globalAlpha = 0.18;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR + 14, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Sumi-e woodblock cloud ribbons drifting across upper sky
      this.drawSkyClouds(ctx, stage, frame, camOffset);

      // Distant sumi-e mountain ridge (parallax 0.22)
      ctx.save();
      ctx.translate(-camOffset * 0.22, 0);
      ctx.fillStyle = stage.mountainFar;
      ctx.beginPath();
      ctx.moveTo(-160, gy);
      ctx.lineTo(40, 350);
      ctx.lineTo(240, 420);
      ctx.lineTo(450, 290);
      ctx.lineTo(660, 410);
      ctx.lineTo(890, 265);
      ctx.lineTo(1110, 390);
      ctx.lineTo(1420, 310);
      ctx.lineTo(1460, gy);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Midground mountains / hills (parallax 0.45)
      ctx.save();
      ctx.translate(-camOffset * 0.45, 0);
      ctx.fillStyle = stage.mountainMid;
      ctx.beginPath();
      ctx.moveTo(-160, gy);
      ctx.lineTo(110, 440);
      ctx.lineTo(340, 495);
      ctx.lineTo(620, 415);
      ctx.lineTo(940, 480);
      ctx.lineTo(1220, 400);
      ctx.lineTo(1460, gy);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Stage-specific landmark architecture (parallax 0.72)
      ctx.save();
      ctx.translate(-camOffset * 0.28, 0);
      if (stage.id === 'torii') {
        this.drawToriiLandmark(ctx, W * 0.5, gy, frame);
      } else if (stage.id === 'bamboo') {
        this.drawBambooLandmark(ctx, W, gy, frame);
      } else {
        this.drawVolcanoLandmark(ctx, W, gy, frame);
      }
      ctx.restore();

      // Mist layer near floor
      const mist = ctx.createLinearGradient(0, gy - 90, 0, gy + 10);
      mist.addColorStop(0, 'rgba(244, 236, 220, 0)');
      mist.addColorStop(1, 'rgba(244, 236, 220, 0.45)');
      ctx.fillStyle = mist;
      ctx.fillRect(-100, gy - 90, W + 200, 100);

      // Ambient drifting particles (leaves, fireflies, snow/embers)
      this.drawAmbient(ctx);

      // Arena floor (bridge planks / temple stone / volcanic basalt)
      const floorGrad = ctx.createLinearGradient(0, gy, 0, H + 40);
      floorGrad.addColorStop(0, stage.groundTop);
      floorGrad.addColorStop(1, stage.groundBottom);
      ctx.fillStyle = floorGrad;
      ctx.fillRect(-120, gy, W + 240, H - gy + 140);

      // Crisp sumi ink ground horizon stroke
      ctx.fillStyle = '#141210';
      ctx.fillRect(-120, gy - 3, W + 240, 6);

      // Floor perspective planks / stone seams
      ctx.strokeStyle = 'rgba(242, 233, 216, 0.14)';
      ctx.lineWidth = 2;
      for (let x = 0; x <= W; x += 92) {
        ctx.beginPath();
        ctx.moveTo(x, gy + 3);
        ctx.lineTo(x + (x - W * 0.5) * 0.28, H + 40);
        ctx.stroke();
      }
      // Subtle stage boundary markers (left & right corners)
      ctx.fillStyle = '#C82820';
      ctx.fillRect(IB.CONFIG.STAGE_LEFT - 18, gy - 12, 8, 12);
      ctx.fillRect(IB.CONFIG.STAGE_RIGHT + 10, gy - 12, 8, 12);
    }

    drawSkyClouds(ctx, stage, frame, camOffset) {
      const W = IB.CONFIG.STAGE_W;
      ctx.save();
      ctx.translate(-camOffset * 0.18, 0);
      const drift = (frame * 0.18) % (W + 400);
      const isDark = stage.id === 'volcano';
      const cloudColor = isDark ? 'rgba(62, 58, 54, 0.28)' : 'rgba(255, 250, 240, 0.48)';
      const strokeColor = isDark ? 'rgba(20, 18, 16, 0.22)' : 'rgba(130, 114, 92, 0.22)';

      const bands = [
        { x: 140, y: 122, w: 310, h: 24 },
        { x: 760, y: 158, w: 360, h: 28 },
        { x: 420, y: 242, w: 280, h: 20 },
        { x: 1050, y: 110, w: 260, h: 22 },
      ];
      for (let i = 0; i < bands.length; i++) {
        const b = bands[i];
        const bx = ((b.x + drift * (0.4 + i * 0.15)) % (W + 420)) - 220;
        ctx.fillStyle = cloudColor;
        ctx.beginPath();
        ctx.roundRect(bx, b.y, b.w, b.h, b.h * 0.5);
        ctx.fill();
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(bx + 18, b.y + b.h);
        ctx.lineTo(bx + b.w - 18, b.y + b.h);
        ctx.stroke();
      }
      ctx.restore();
    }

    drawStageForeground(ctx, stage, frame, camOffset) {
      const W = IB.CONFIG.STAGE_W;
      const H = IB.CONFIG.STAGE_H;
      const gy = IB.CONFIG.GROUND_Y;
      const sway = Math.sin(frame * 0.025) * 6;

      ctx.save();
      // Stronger parallax for near-camera silhouettes
      ctx.translate(-camOffset * 1.24, 0);

      if (stage.id === 'torii') {
        // Upper-left & upper-right overhanging gnarled maple boughs (positioned cleanly below HUD name labels!)
        ctx.strokeStyle = '#181412';
        ctx.lineCap = 'round';
        ctx.lineWidth = 13;
        ctx.beginPath();
        ctx.moveTo(-70, 146);
        ctx.quadraticCurveTo(85, 174 + sway * 0.3, 230, 214 + sway * 0.5);
        ctx.moveTo(75, 170);
        ctx.quadraticCurveTo(145, 142, 208, 160 + sway * 0.4);
        ctx.stroke();

        ctx.lineWidth = 11;
        ctx.beginPath();
        ctx.moveTo(W + 70, 152);
        ctx.quadraticCurveTo(W - 95, 182 - sway * 0.3, W - 240, 220 - sway * 0.5);
        ctx.moveTo(W - 85, 176);
        ctx.quadraticCurveTo(W - 155, 148, W - 220, 168 - sway * 0.4);
        ctx.stroke();

        // Layered crimson & sumi maple foliage clusters
        const mapleClusters = [
          { x: 42, y: 168, r: 40, c: '#7D1914' },
          { x: 122, y: 192, r: 32, c: '#A8221A' },
          { x: 194, y: 210, r: 24, c: '#C82820' },
          { x: 172, y: 158, r: 22, c: '#1E1816' },
          { x: W - 42, y: 174, r: 42, c: '#7D1914' },
          { x: W - 126, y: 196, r: 34, c: '#A8221A' },
          { x: W - 204, y: 214, r: 24, c: '#C82820' },
          { x: W - 178, y: 164, r: 22, c: '#1E1816' },
        ];
        for (const cl of mapleClusters) {
          ctx.fillStyle = cl.c;
          ctx.globalAlpha = 0.86;
          ctx.beginPath();
          ctx.arc(cl.x + sway * 0.35, cl.y + sway * 0.2, cl.r, 0, Math.PI * 2);
          ctx.arc(cl.x + cl.r * 0.55 + sway * 0.35, cl.y - cl.r * 0.2, cl.r * 0.68, 0, Math.PI * 2);
          ctx.arc(cl.x - cl.r * 0.45 + sway * 0.35, cl.y + cl.r * 0.18, cl.r * 0.62, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;

        // Near-camera dark bridge corner posts at bottom edges
        ctx.fillStyle = '#14110F';
        ctx.fillRect(-36, gy + 18, 56, H - gy + 20);
        ctx.fillRect(W - 20, gy + 18, 56, H - gy + 20);
        ctx.fillStyle = '#C9963B';
        ctx.fillRect(-40, gy + 14, 64, 10);
        ctx.fillRect(W - 24, gy + 14, 64, 10);
      } else if (stage.id === 'bamboo') {
        // Overarching silhouetted temple eave + bamboo leaf fronds framing side corners below HUD
        ctx.fillStyle = '#151D17';
        ctx.beginPath();
        ctx.moveTo(-60, 128);
        ctx.quadraticCurveTo(95, 146, 225, 166);
        ctx.lineTo(208, 180);
        ctx.quadraticCurveTo(82, 164, -60, 156);
        ctx.closePath();
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(W + 60, 128);
        ctx.quadraticCurveTo(W - 95, 146, W - 225, 166);
        ctx.lineTo(W - 208, 180);
        ctx.quadraticCurveTo(W - 82, 164, W + 60, 156);
        ctx.closePath();
        ctx.fill();

        // Foreground close bamboo stalks on extreme edges
        const fgStalks = [-10, 26, W - 26, W + 10];
        for (let i = 0; i < fgStalks.length; i++) {
          const sx = fgStalks[i];
          ctx.strokeStyle = '#131A14';
          ctx.lineWidth = i === 0 || i === 3 ? 22 : 14;
          ctx.beginPath();
          ctx.moveTo(sx, H + 30);
          ctx.quadraticCurveTo(sx + sway * 0.6, H * 0.5, sx + sway * 1.1, 40);
          ctx.stroke();
        }
        // Sweeping bamboo leaf tufts
        const leafAnchors = [
          { x: 42, y: 196, dir: 1 },
          { x: 64, y: 272, dir: 1 },
          { x: W - 42, y: 204, dir: -1 },
          { x: W - 64, y: 280, dir: -1 },
        ];
        ctx.fillStyle = '#1B281E';
        for (const la of leafAnchors) {
          for (let k = -1; k <= 2; k++) {
            ctx.save();
            ctx.translate(la.x + sway * 0.5, la.y);
            ctx.rotate(la.dir * (0.25 + k * 0.24) + sway * 0.012);
            ctx.beginPath();
            ctx.ellipse(la.dir * 38, 0, 42, 6, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
      } else {
        // Ash & Snow Shrine: gnarled snow-dusted shrine pine boughs & dark volcanic rock foreground corners
        ctx.strokeStyle = '#161413';
        ctx.lineCap = 'round';
        ctx.lineWidth = 14;
        ctx.beginPath();
        ctx.moveTo(-70, 152);
        ctx.quadraticCurveTo(85, 176 + sway * 0.25, 225, 194 + sway * 0.4);
        ctx.moveTo(W + 70, 152);
        ctx.quadraticCurveTo(W - 85, 176 - sway * 0.25, W - 225, 194 - sway * 0.4);
        ctx.stroke();

        // Pine needle pads with crisp snow crust on top
        const pads = [
          { x: 62, y: 168, rx: 62, ry: 20 },
          { x: 170, y: 188, rx: 46, ry: 16 },
          { x: W - 62, y: 168, rx: 62, ry: 20 },
          { x: W - 170, y: 188, rx: 46, ry: 16 },
        ];
        for (const p of pads) {
          ctx.fillStyle = '#1A1A18';
          ctx.beginPath();
          ctx.ellipse(p.x + sway * 0.25, p.y, p.rx, p.ry, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#EFECE4';
          ctx.beginPath();
          ctx.ellipse(p.x + sway * 0.25, p.y - p.ry * 0.48, p.rx * 0.82, p.ry * 0.42, 0, Math.PI, Math.PI * 2);
          ctx.fill();
        }

        // Foreground basalt rock outcrops at bottom corners
        ctx.fillStyle = '#11100F';
        ctx.beginPath();
        ctx.moveTo(-80, H + 40);
        ctx.lineTo(-40, gy + 24);
        ctx.lineTo(48, gy + 44);
        ctx.lineTo(95, H + 40);
        ctx.closePath();
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(W + 80, H + 40);
        ctx.lineTo(W + 40, gy + 24);
        ctx.lineTo(W - 48, gy + 44);
        ctx.lineTo(W - 95, H + 40);
        ctx.closePath();
        ctx.fill();
      }

      // Subtle dark ink-wash bottom rim vignette framing the foreground floor
      const rim = ctx.createLinearGradient(0, H - 56, 0, H + 20);
      rim.addColorStop(0, 'rgba(14, 12, 10, 0)');
      rim.addColorStop(1, 'rgba(14, 12, 10, 0.52)');
      ctx.fillStyle = rim;
      ctx.fillRect(-160, H - 56, W + 320, 80);

      ctx.restore();
    }

    drawToriiLandmark(ctx, cx, gy, frame) {
      // Iconic Vermilion Torii Gate
      ctx.fillStyle = '#B8261E';
      ctx.strokeStyle = '#141210';
      ctx.lineWidth = 4;
      // Pillars
      ctx.fillRect(cx - 175, gy - 340, 28, 340);
      ctx.strokeRect(cx - 175, gy - 340, 28, 340);
      ctx.fillRect(cx + 147, gy - 340, 28, 340);
      ctx.strokeRect(cx + 147, gy - 340, 28, 340);
      // Pillar bases
      ctx.fillStyle = '#1C1917';
      ctx.fillRect(cx - 182, gy - 44, 42, 44);
      ctx.fillRect(cx + 140, gy - 44, 42, 44);
      // Lower lintel (nuki)
      ctx.fillStyle = '#B8261E';
      ctx.fillRect(cx - 225, gy - 285, 450, 22);
      ctx.strokeRect(cx - 225, gy - 285, 450, 22);
      // Curved top lintel (kasagi)
      ctx.beginPath();
      ctx.moveTo(cx - 265, gy - 355);
      ctx.quadraticCurveTo(cx, gy - 322, cx + 265, gy - 355);
      ctx.lineTo(cx + 252, gy - 325);
      ctx.quadraticCurveTo(cx, gy - 300, cx - 252, gy - 325);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Top dark cap
      ctx.fillStyle = '#1A1715';
      ctx.beginPath();
      ctx.moveTo(cx - 270, gy - 364);
      ctx.quadraticCurveTo(cx, gy - 332, cx + 270, gy - 364);
      ctx.lineTo(cx + 265, gy - 352);
      ctx.quadraticCurveTo(cx, gy - 321, cx - 265, gy - 352);
      ctx.closePath();
      ctx.fill();
      // Center plaque
      ctx.fillStyle = '#1A1715';
      ctx.fillRect(cx - 20, gy - 326, 40, 56);
      ctx.fillStyle = '#E8B84B';
      ctx.font = 'bold 26px serif';
      ctx.textAlign = 'center';
      ctx.fillText('墨', cx, gy - 289);

      // Bridge railings & swaying paper lanterns
      ctx.fillStyle = '#4A2C22';
      ctx.fillRect(40, gy - 68, 1200, 10);
      const posts = [140, 320, 960, 1140];
      for (const px of posts) {
        ctx.fillStyle = '#3B231B';
        ctx.fillRect(px - 8, gy - 84, 16, 84);
        // Swaying warm chochin lantern
        const sway = Math.sin(frame * 0.04 + px) * 5;
        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(px, gy - 84);
        ctx.lineTo(px + sway, gy - 116);
        ctx.stroke();
        ctx.fillStyle = '#F3C669';
        ctx.beginPath();
        ctx.ellipse(px + sway, gy - 130, 13, 18, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    drawBambooLandmark(ctx, W, gy, frame) {
      const stalks = [95, 150, 215, 310, 960, 1040, 1110, 1185];
      for (let i = 0; i < stalks.length; i++) {
        const bx = stalks[i];
        const sway = Math.sin(frame * 0.025 + i * 1.3) * 12;
        ctx.strokeStyle = i % 2 === 0 ? '#2D3F32' : '#1E2B22';
        ctx.lineWidth = i % 2 === 0 ? 11 : 8;
        ctx.beginPath();
        ctx.moveTo(bx, gy);
        ctx.quadraticCurveTo(bx + sway * 0.5, gy - 260, bx + sway, 40);
        ctx.stroke();
        // Bamboo nodes
        ctx.strokeStyle = '#DCE3D5';
        ctx.lineWidth = 2;
        for (let y = gy - 75; y > 80; y -= 82) {
          const t = (gy - y) / (gy - 40);
          const nx = bx + sway * t;
          ctx.beginPath();
          ctx.moveTo(nx - 6, y);
          ctx.lineTo(nx + 6, y);
          ctx.stroke();
        }
      }
      // Stone garden lantern in center-back
      const lx = W * 0.5;
      ctx.fillStyle = '#4B4B44';
      ctx.fillRect(lx - 14, gy - 145, 28, 145);
      ctx.fillRect(lx - 32, gy - 175, 64, 30);
      ctx.fillStyle = '#F7DA8C';
      ctx.fillRect(lx - 14, gy - 168, 28, 18);
      ctx.fillStyle = '#2F302C';
      ctx.beginPath();
      ctx.moveTo(lx - 48, gy - 175);
      ctx.lineTo(lx, gy - 212);
      ctx.lineTo(lx + 48, gy - 175);
      ctx.closePath();
      ctx.fill();
    }

    drawVolcanoLandmark(ctx, W, gy, frame) {
      // Twin shrine obsidian pillars + sacred shimenawa rope
      const leftX = 360;
      const rightX = 920;
      ctx.fillStyle = '#1E1C1A';
      ctx.fillRect(leftX - 18, gy - 270, 36, 270);
      ctx.fillRect(rightX - 18, gy - 270, 36, 270);
      // Snow caps
      ctx.fillStyle = '#F2EDE2';
      ctx.fillRect(leftX - 24, gy - 276, 48, 12);
      ctx.fillRect(rightX - 24, gy - 276, 48, 12);
      // Shimenawa braided rope & paper zigzags (shide)
      ctx.strokeStyle = '#C9963B';
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(leftX, gy - 235);
      ctx.quadraticCurveTo(W * 0.5, gy - 185 + Math.sin(frame * 0.04) * 4, rightX, gy - 235);
      ctx.stroke();
      for (let i = 1; i <= 5; i++) {
        const t = i / 6;
        const sx = leftX + (rightX - leftX) * t;
        const sy = gy - 235 + 4 * t * (1 - t) * 28;
        ctx.fillStyle = '#F4EFE4';
        ctx.fillRect(sx - 5, sy, 10, 26);
      }
    }

    drawAmbient(ctx) {
      for (let i = 0; i < IB.vfx.ambient.length; i++) {
        const a = IB.vfx.ambient[i];
        ctx.save();
        ctx.translate(a.x, a.y);
        if (a.type === 'maple') {
          ctx.rotate(a.rot);
          ctx.fillStyle = '#C82820';
          ctx.globalAlpha = 0.78;
          ctx.beginPath();
          ctx.moveTo(0, -a.size);
          ctx.lineTo(a.size * 0.7, 0);
          ctx.lineTo(0, a.size * 0.9);
          ctx.lineTo(-a.size * 0.7, 0);
          ctx.closePath();
          ctx.fill();
        } else if (a.type === 'firefly') {
          ctx.fillStyle = '#F5D67B';
          ctx.globalAlpha = 0.35 + 0.55 * (0.5 + 0.5 * Math.sin(a.phase * 2));
          ctx.beginPath();
          ctx.arc(0, 0, a.size * 0.55, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = a.isEmber ? '#E04826' : '#F8F5EE';
          ctx.globalAlpha = a.isEmber ? 0.85 : 0.75;
          ctx.beginPath();
          ctx.arc(0, 0, a.isEmber ? a.size * 0.5 : a.size * 0.45, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    drawFloorStains(ctx) {
      for (let i = 0; i < IB.vfx.stains.length; i++) {
        const st = IB.vfx.stains[i];
        const alpha = Math.min(0.62, (st.life / st.maxLife) * 0.85);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = st.color;
        ctx.beginPath();
        ctx.ellipse(st.x, st.y, st.rx, st.ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    drawGhosts(ctx) {
      for (let i = 0; i < IB.vfx.ghosts.length; i++) {
        const g = IB.vfx.ghosts[i];
        const alpha = (g.life / g.maxLife) * 0.38;
        const gs = g.scale * VISUAL_SCALE;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(g.x, g.y);
        ctx.scale(g.facing * gs, gs);
        ctx.fillStyle = g.tint;
        const h = g.crouch ? 78 : 118;
        ctx.beginPath();
        ctx.ellipse(0, -h * 0.5, 24, h * 0.48, -0.14, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    drawFighter(ctx, f, game) {
      const s = f.data.scale;
      const vs = s * VISUAL_SCALE;
      const pal = f.data.palette;

      // Ground contact shadow
      const alt = Math.max(0, IB.CONFIG.GROUND_Y - f.y);
      const shadowScale = Math.max(0.35, 1 - alt / 320);
      ctx.save();
      ctx.fillStyle = 'rgba(20, 18, 16, 0.38)';
      ctx.beginPath();
      ctx.ellipse(f.x, IB.CONFIG.GROUND_Y + 5, 44 * vs * shadowScale, 10 * shadowScale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Flowing cloth ribbon / headband / scarf (world coordinates, scaled visually around feet)
      this.drawCloth(ctx, f);

      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.scale(f.facing * vs, vs);

      // Subtle blink during wakeup invulnerability
      if (f.invulnFrames > 0 && f.state === 'wakeup' && Math.floor(game.frame / 2) % 2 === 0) {
        ctx.globalAlpha = 0.65;
      }

      // Compute expressive pose angles based on state
      const t = f.animTime;
      const breath = Math.sin(t * 0.1) * 2.5;
      let torsoLean = 0.08;
      let torsoY = -68 + breath;
      let legStride = 16;
      let armAngle = -0.35;
      let weaponAngle = -0.55;
      let bodyRot = 0;

      if (f.state === 'walk') {
        const w = Math.sin(t * 0.28);
        legStride = 22 * w;
        torsoY = -68 - Math.abs(w) * 4;
        torsoLean = 0.18;
        armAngle = -0.25 + w * 0.25;
      } else if (f.state === 'crouch') {
        torsoY = -44;
        torsoLean = 0.26;
        legStride = 22;
        armAngle = 0.1;
      } else if (f.state === 'jump') {
        torsoY = -74;
        torsoLean = f.vy < 0 ? 0.12 : 0.28;
        legStride = 14;
        armAngle = -0.7;
      } else if (f.state === 'dash') {
        torsoY = -60;
        torsoLean = f.dashDir === f.facing ? 0.45 : -0.28;
        legStride = 28;
      } else if (f.state === 'block') {
        torsoY = f.crouching ? -44 : -64;
        torsoLean = -0.14;
        armAngle = -1.05;
        weaponAngle = -1.35;
      } else if (f.state === 'hitstun') {
        torsoY = -66;
        torsoLean = -0.42;
        armAngle = -1.4;
      } else if (f.state === 'knockdown' || f.state === 'ko') {
        bodyRot = -Math.PI * 0.48;
        torsoY = -20;
      } else if (f.state === 'victory') {
        torsoY = -72 + breath;
        torsoLean = -0.06;
        armAngle = -1.95;
        weaponAngle = -2.2;
      } else if (f.state === 'attack' && f.currentMove) {
        const m = f.currentMove;
        const mf = f.moveFrame;
        if (mf < m.startup) {
          // Anticipation wind-up
          const p = mf / Math.max(1, m.startup);
          torsoLean = -0.25 * p;
          armAngle = -1.9 - p * 0.5;
          weaponAngle = -2.3;
          if (f.crouching || f.currentMoveKey === 'crouchHeavy' || f.currentMoveKey === 'crouchLight') {
            torsoY = -44;
          }
        } else if (mf < m.startup + m.active) {
          // Explosive strike extension!
          torsoLean = 0.42;
          armAngle = f.currentMoveKey === 'specialU' ? -1.45 : 0.15;
          weaponAngle = f.currentMoveKey === 'specialU' ? -1.55 : f.currentMoveKey === 'crouchHeavy' ? 0.48 : 0.08;
          if (f.currentMoveKey === 'crouchHeavy' || f.currentMoveKey === 'crouchLight') {
            torsoY = -42;
          }
        } else {
          // Follow-through recovery
          const recP = (mf - m.startup - m.active) / Math.max(1, m.recovery);
          torsoLean = 0.35 * (1 - recP);
          armAngle = 0.35 * (1 - recP) - 0.35 * recP;
          weaponAngle = 0.4 * (1 - recP) - 0.55 * recP;
          if (f.currentMoveKey === 'crouchHeavy' || f.currentMoveKey === 'crouchLight') {
            torsoY = -44 - 20 * recP;
          }
        }
      }

      if (bodyRot !== 0) {
        ctx.translate(0, -18);
        ctx.rotate(bodyRot);
      }

      // Super / Armor aura glow
      const isArmored = f.state === 'attack' && f.currentMove && f.currentMove.armor;
      if (f.superFreezeAura > 0 || isArmored) {
        ctx.save();
        ctx.strokeStyle = f.superFreezeAura > 0 ? '#E8B84B' : '#C9963B';
        ctx.lineWidth = 6;
        ctx.globalAlpha = 0.55 + Math.sin(t * 0.6) * 0.25;
        ctx.beginPath();
        ctx.ellipse(0, -68, 42, 68, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      const outline = '#141210';
      const hitFlash = f.flashFrames > 0;
      const bodyFill = hitFlash ? '#FFF7E8' : pal.primary;
      const pantsFill = hitFlash ? '#FFF7E8' : pal.secondary;
      const accentFill = hitFlash ? '#C82820' : pal.accent;
      const skinFill = hitFlash ? '#FFF7E8' : pal.skin;

      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      // === LEGS / HAKAMA (with sumi-e pleats & feibai dry-brush ink strokes) ===
      ctx.fillStyle = pantsFill;
      ctx.strokeStyle = outline;
      ctx.lineWidth = 3.2;

      // Back leg
      ctx.beginPath();
      ctx.moveTo(-11, torsoY + 26);
      ctx.lineTo(-18 - legStride * 0.5, -2);
      ctx.lineTo(-3 - legStride * 0.5, -2);
      ctx.lineTo(5, torsoY + 26);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Back hakama pleat & kyahan wrap
      ctx.strokeStyle = 'rgba(20, 18, 16, 0.45)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-5, torsoY + 30);
      ctx.lineTo(-10 - legStride * 0.48, -7);
      ctx.stroke();

      // Front leg
      ctx.fillStyle = pantsFill;
      ctx.strokeStyle = outline;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(-3, torsoY + 26);
      ctx.lineTo(7 + legStride * 0.65, -2);
      ctx.lineTo(25 + legStride * 0.65, -2);
      ctx.lineTo(15, torsoY + 26);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Front hakama pleats + dry-brush feibai highlight streak
      ctx.strokeStyle = 'rgba(20, 18, 16, 0.48)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(5, torsoY + 28);
      ctx.lineTo(14 + legStride * 0.58, -6);
      ctx.moveTo(10, torsoY + 30);
      ctx.lineTo(19 + legStride * 0.6, -8);
      ctx.stroke();
      if (!hitFlash) {
        ctx.strokeStyle = 'rgba(244, 236, 220, 0.24)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(2, torsoY + 32);
        ctx.lineTo(10 + legStride * 0.52, -12);
        ctx.stroke();
      }

      // Foot wraps (tabi socks + waraji sandal straps)
      ctx.fillStyle = '#EAE0CE';
      ctx.strokeStyle = outline;
      ctx.lineWidth = 2;
      ctx.fillRect(-18 - legStride * 0.5, -6, 16, 6);
      ctx.strokeRect(-18 - legStride * 0.5, -6, 16, 6);
      ctx.fillRect(7 + legStride * 0.65, -6, 18, 6);
      ctx.strokeRect(7 + legStride * 0.65, -6, 18, 6);
      ctx.fillStyle = pal.accent;
      ctx.fillRect(-13 - legStride * 0.5, -5, 6, 3);
      ctx.fillRect(13 + legStride * 0.65, -5, 7, 3);

      // === TORSO & HAORI JACKET ===
      ctx.save();
      ctx.translate(0, torsoY + 26);
      ctx.rotate(torsoLean);
      ctx.strokeStyle = outline;
      ctx.lineWidth = 3.2;

      // Rear off-hand arm for depth & martial arts silhouette
      ctx.save();
      ctx.translate(-8, -34);
      ctx.rotate(-armAngle * 0.45 + 0.55);
      ctx.fillStyle = pantsFill;
      ctx.fillRect(-4, -5.5, 25, 11);
      ctx.strokeRect(-4, -5.5, 25, 11);
      // Wrist wrap
      ctx.fillStyle = accentFill;
      ctx.fillRect(15, -5.5, 5, 11);
      ctx.fillStyle = skinFill;
      ctx.beginPath();
      ctx.arc(22, 0, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Flowing back haori coat-tail with dry-brush hem trim
      ctx.fillStyle = bodyFill;
      ctx.beginPath();
      ctx.moveTo(-16, -4);
      ctx.lineTo(-29 - Math.sin(t * 0.14) * 3.5, 22);
      ctx.lineTo(-7, 19);
      ctx.lineTo(-4, -4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      if (!hitFlash) {
        ctx.strokeStyle = 'rgba(244, 236, 220, 0.34)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-24 - Math.sin(t * 0.14) * 3, 17);
        ctx.lineTo(-9, 15);
        ctx.stroke();
      }

      // Kaze hip scabbard (saya) protruding behind waist
      if (f.data.id === 'kaze') {
        ctx.save();
        ctx.strokeStyle = outline;
        ctx.lineWidth = 2.4;
        ctx.fillStyle = '#1A1715';
        ctx.beginPath();
        ctx.moveTo(-12, -5);
        ctx.lineTo(-46, 8);
        ctx.lineTo(-44, 13);
        ctx.lineTo(-10, 1);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = pal.accent;
        ctx.fillRect(-47, 7, 6, 6);
        ctx.restore();
      }

      // Torso base
      ctx.fillStyle = bodyFill;
      ctx.strokeStyle = outline;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(-19, 0);
      ctx.lineTo(-23, -47);
      ctx.lineTo(23, -47);
      ctx.lineTo(18, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // White inner juban collar peeking inside kimono V-neck
      ctx.fillStyle = hitFlash ? '#FFF7E8' : '#F2E9D8';
      ctx.beginPath();
      ctx.moveTo(-10, -47);
      ctx.lineTo(2, -26);
      ctx.lineTo(11, -47);
      ctx.closePath();
      ctx.fill();

      // Crossed kimono lapel (V-neck) + ink fold strokes
      ctx.strokeStyle = outline;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(-12, -47);
      ctx.lineTo(6, -15);
      ctx.moveTo(12, -47);
      ctx.lineTo(-2, -27);
      ctx.stroke();

      // Sumi-e feibai (dry-brush) accent lines on torso haori
      if (!hitFlash) {
        ctx.strokeStyle = 'rgba(20, 18, 16, 0.28)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-16, -34);
        ctx.lineTo(-10, -14);
        ctx.moveTo(15, -36);
        ctx.lineTo(12, -16);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(244, 236, 220, 0.25)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(-19, -42);
        ctx.lineTo(-15, -24);
        ctx.stroke();
      }

      // Fighter-specific chest details
      if (f.data.id === 'hotaru') {
        // Shinobi diagonal sash strap + gold buckle
        ctx.strokeStyle = accentFill;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(-17, -44);
        ctx.lineTo(14, -12);
        ctx.stroke();
      } else if (f.data.id === 'suzaku') {
        // Shrine vermilion collar trim & crest diamond
        ctx.strokeStyle = '#C82820';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(-13, -46);
        ctx.lineTo(5, -18);
        ctx.stroke();
      }

      // Obi sash + front knot & hanging tail
      ctx.fillStyle = accentFill;
      ctx.strokeStyle = outline;
      ctx.lineWidth = 2.6;
      ctx.fillRect(-20, -11, 40, 11);
      ctx.strokeRect(-20, -11, 40, 11);
      ctx.fillStyle = hitFlash ? '#FFF7E8' : pal.secondary;
      ctx.fillRect(3, -12, 9, 13);
      ctx.strokeRect(3, -12, 9, 13);
      // Sash knot tails
      ctx.fillStyle = accentFill;
      ctx.beginPath();
      ctx.moveTo(5, 0);
      ctx.lineTo(1 + Math.sin(t * 0.16) * 2, 13);
      ctx.lineTo(9 + Math.sin(t * 0.16) * 2, 11);
      ctx.lineTo(11, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Tetsu prayer beads & shoulder iron rim
      if (f.data.id === 'tetsu') {
        ctx.fillStyle = '#30343A';
        ctx.strokeStyle = outline;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(-20, -42, 9, Math.PI * 0.7, Math.PI * 1.9);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#C9963B';
        for (let b = -15; b <= 15; b += 7.5) {
          ctx.beginPath();
          ctx.arc(b, -38 + Math.abs(b) * 0.34, 4.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }

      // === HEAD & DISTINCTIVE HEADGEAR (with ink facial brushwork) ===
      ctx.fillStyle = skinFill;
      ctx.strokeStyle = outline;
      ctx.lineWidth = 3.0;
      ctx.beginPath();
      ctx.arc(2, -62, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Subtle jaw / cheek shadow
      if (!hitFlash) {
        ctx.fillStyle = 'rgba(130, 92, 58, 0.22)';
        ctx.beginPath();
        ctx.arc(0, -59, 14, Math.PI * 0.12, Math.PI * 0.85);
        ctx.fill();
      }

      // Expressive sumi-e eye & angled brow + determined mouth
      const isFierce = f.state === 'attack' || f.state === 'hitstun';
      ctx.fillStyle = '#FFF9EE';
      ctx.fillRect(6, -65, 9, 4);
      ctx.fillStyle = outline;
      ctx.fillRect(9, -65, 4.5, 4);
      // Angled calligraphic eyebrow
      ctx.strokeStyle = outline;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(4, isFierce ? -69 : -68);
      ctx.lineTo(15, isFierce ? -65.5 : -67);
      ctx.stroke();
      // Mouth stroke (clenched / shout on attack)
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(7, -54);
      ctx.lineTo(isFierce ? 14 : 12.5, isFierce ? -55 : -54);
      ctx.stroke();

      if (f.data.headgear === 'headband') {
        // Ronin spiky layered hair + feibai highlights + vermilion headband with metal plate
        ctx.fillStyle = '#181614';
        ctx.strokeStyle = outline;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, -66, 16.5, Math.PI * 0.92, Math.PI * 2.15);
        ctx.lineTo(20, -73);
        ctx.lineTo(13, -78);
        ctx.lineTo(18, -83);
        ctx.lineTo(4, -84);
        ctx.lineTo(-5, -89);
        ctx.lineTo(-12, -80);
        ctx.lineTo(-22, -77);
        ctx.lineTo(-16, -69);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Hair ink sheen
        ctx.strokeStyle = 'rgba(244, 236, 220, 0.28)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(-10, -77);
        ctx.lineTo(5, -79);
        ctx.stroke();
        // Vermilion hachimaki headband + brass forehead badge
        ctx.fillStyle = pal.primary;
        ctx.strokeStyle = outline;
        ctx.lineWidth = 2.4;
        ctx.fillRect(-15, -72.5, 33, 6.5);
        ctx.strokeRect(-15, -72.5, 33, 6.5);
        ctx.fillStyle = pal.accent;
        ctx.fillRect(5, -71.5, 8, 4.5);
      } else if (f.data.headgear === 'strawhat') {
        // Wide conical samurai kasa straw hat with woven reed ribs & under-brim shadow
        ctx.fillStyle = 'rgba(20, 18, 16, 0.55)';
        ctx.beginPath();
        ctx.ellipse(2, -67, 26, 5, 0, 0, Math.PI * 2);
        ctx.fill();
        // Glowing fierce eye glint under hat shadow
        ctx.fillStyle = '#E8B84B';
        ctx.fillRect(9, -64.5, 5, 2.6);

        ctx.fillStyle = '#D6B97A';
        ctx.strokeStyle = outline;
        ctx.lineWidth = 3.0;
        ctx.beginPath();
        ctx.moveTo(-38, -68);
        ctx.quadraticCurveTo(2, -74, 42, -68);
        ctx.lineTo(2, -94);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Woven straw reed lines & top bamboo cap
        ctx.strokeStyle = 'rgba(72, 52, 26, 0.55)';
        ctx.lineWidth = 1.5;
        for (const rx of [-24, -12, 2, 16, 28]) {
          ctx.beginPath();
          ctx.moveTo(2, -92);
          ctx.lineTo(rx, -69);
          ctx.stroke();
        }
        ctx.fillStyle = '#4A3728';
        ctx.beginPath();
        ctx.arc(2, -92, 4.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (f.data.headgear === 'scarf') {
        // Kunoichi ninja cowl with cloth folds & gold-trimmed face mask
        ctx.fillStyle = '#17171B';
        ctx.strokeStyle = outline;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, -64, 17.5, Math.PI * 0.82, Math.PI * 2.22);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Forehead crimson ribbon charm
        ctx.fillStyle = pal.accent;
        ctx.fillRect(-13, -73, 28, 4.5);
        ctx.fillStyle = pal.primary;
        ctx.fillRect(-14, -59.5, 32, 12.5);
        ctx.strokeRect(-14, -59.5, 32, 12.5);
        // Subtle stitch folds on mask
        ctx.strokeStyle = 'rgba(20, 18, 16, 0.35)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(-8, -55);
        ctx.lineTo(14, -55);
        ctx.moveTo(-6, -51);
        ctx.lineTo(12, -51);
        ctx.stroke();
      } else if (f.data.headgear === 'kitsune') {
        // Flowing dark shrine hair behind fox mask
        ctx.fillStyle = '#181614';
        ctx.beginPath();
        ctx.moveTo(-14, -70);
        ctx.quadraticCurveTo(-24, -52, -16, -34);
        ctx.lineTo(-4, -44);
        ctx.closePath();
        ctx.fill();
        // White sculpted kitsune fox mask with vermilion ear & cheek brushwork
        ctx.fillStyle = '#F7F1E4';
        ctx.strokeStyle = outline;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(-12, -74);
        ctx.lineTo(-6, -94);
        ctx.lineTo(3, -76);
        ctx.lineTo(13, -94);
        ctx.lineTo(18, -72);
        ctx.lineTo(21, -55);
        ctx.lineTo(6, -46);
        ctx.lineTo(-10, -56);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Inner ear crimson accents
        ctx.fillStyle = '#C82820';
        ctx.beginPath();
        ctx.moveTo(-8, -77);
        ctx.lineTo(-5, -88);
        ctx.lineTo(-1, -78);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(8, -77);
        ctx.lineTo(12, -88);
        ctx.lineTo(15, -76);
        ctx.closePath();
        ctx.fill();
        // Slanted fox eye & whisker brushwork + gold diamond seal
        ctx.fillStyle = '#141210';
        ctx.fillRect(6, -66, 9, 3.2);
        ctx.fillStyle = '#C82820';
        ctx.fillRect(5, -69, 10, 2.2);
        ctx.fillRect(10, -58, 7, 2.4);
        ctx.fillRect(11, -54, 5, 2.2);
        ctx.fillStyle = '#E8B84B';
        ctx.beginPath();
        ctx.moveTo(6, -77);
        ctx.lineTo(9, -73);
        ctx.lineTo(6, -69);
        ctx.lineTo(3, -73);
        ctx.closePath();
        ctx.fill();
      }

      // === LEAD ARM & WEAPON ===
      ctx.save();
      ctx.translate(8, -36);
      ctx.rotate(armAngle);
      ctx.strokeStyle = outline;
      ctx.lineWidth = 3.0;

      // Sleeve / arm with cuff trim & ink crease
      ctx.fillStyle = bodyFill;
      ctx.beginPath();
      ctx.moveTo(-5, -6.5);
      ctx.lineTo(27, -6.5);
      ctx.lineTo(27, 7.5);
      ctx.lineTo(-5, 9.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = accentFill;
      ctx.fillRect(20, -6.5, 5, 14);

      // Fist
      ctx.fillStyle = skinFill;
      ctx.beginPath();
      ctx.arc(28, 0, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Weapon held in fist
      ctx.save();
      ctx.translate(28, 0);
      ctx.rotate(weaponAngle - armAngle);
      this.drawWeapon(ctx, f.data.weapon, pal);
      ctx.restore();

      ctx.restore(); // arm
      ctx.restore(); // torso

      // Guard / Mikiri Parry barrier visual (enhanced golden calligraphic arc on Mikiri!)
      if (f.state === 'block' || f.parryTimer > 0) {
        ctx.save();
        if (f.parryTimer > 0) {
          ctx.strokeStyle = '#FFF5D1';
          ctx.lineWidth = 7;
          ctx.globalAlpha = 0.85;
          ctx.beginPath();
          ctx.arc(24, f.crouching ? -46 : -68, 44, -1.25, 1.25);
          ctx.stroke();

          ctx.strokeStyle = '#E8B84B';
          ctx.lineWidth = 4;
          ctx.globalAlpha = 1;
          ctx.beginPath();
          ctx.arc(24, f.crouching ? -46 : -68, 38, -1.15, 1.15);
          ctx.stroke();
        } else {
          ctx.strokeStyle = '#1E3A52';
          ctx.lineWidth = 4;
          ctx.globalAlpha = 0.68;
          ctx.beginPath();
          ctx.arc(24, f.crouching ? -46 : -68, 40, -1.05, 1.05);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Guard Break dizzy kanji above head
      if (f.guardBreakTimer > 0) {
        ctx.save();
        ctx.scale(f.facing, 1);
        ctx.fillStyle = '#C82820';
        ctx.font = 'bold 24px serif';
        ctx.textAlign = 'center';
        const wobble = Math.sin(t * 0.4) * 10;
        ctx.fillText('暈', wobble, -148);
        ctx.restore();
      }

      ctx.restore();
    }

    drawCloth(ctx, f) {
      if (!f.cloth || f.cloth.length < 2) return;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const px = (i) => f.x + (f.cloth[i].x - f.x) * VISUAL_SCALE;
      const py = (i) => f.y + (f.cloth[i].y - f.y) * VISUAL_SCALE;

      // Outer sumi-e ink silhouette border
      ctx.strokeStyle = '#141210';
      ctx.lineWidth = (f.data.headgear === 'scarf' ? 12 : 8.5) * 1.15;
      ctx.beginPath();
      ctx.moveTo(px(0), py(0));
      for (let i = 1; i < f.cloth.length; i++) {
        ctx.lineTo(px(i), py(i));
      }
      ctx.stroke();

      // Main cloth pigment
      ctx.strokeStyle = f.data.headgear === 'scarf' ? f.data.palette.primary : f.data.palette.accent;
      ctx.lineWidth = f.data.headgear === 'scarf' ? 10 : 6.5;
      ctx.stroke();

      // Subtle dry-brush highlight along cloth crest
      ctx.strokeStyle = 'rgba(255, 248, 232, 0.35)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    }

    drawWeapon(ctx, weapon, pal) {
      ctx.strokeStyle = '#141210';
      ctx.lineWidth = 2.4;
      if (weapon === 'katana') {
        // Wrapped hilt (tsuka) & ornate gold tsuba
        ctx.fillStyle = '#1B1917';
        ctx.fillRect(-18, -3.2, 20, 6.4);
        ctx.strokeRect(-18, -3.2, 20, 6.4);
        // Diamond tsuka-ito hilt wrap marks
        ctx.fillStyle = pal.accent;
        for (let hx = -15; hx <= -3; hx += 4) {
          ctx.fillRect(hx, -2.2, 2.2, 4.4);
        }
        ctx.fillRect(1, -9.5, 4.5, 19);
        ctx.strokeRect(1, -9.5, 4.5, 19);
        // Curved gleaming steel blade
        ctx.fillStyle = '#F2EFE8';
        ctx.beginPath();
        ctx.moveTo(5.5, -3.2);
        ctx.quadraticCurveTo(48, -6.8, 88, -1.5);
        ctx.lineTo(80, 4.2);
        ctx.quadraticCurveTo(44, 1.2, 5.5, 3.2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Darker spine (mune) & wavy hamon temper line
        ctx.strokeStyle = 'rgba(90, 96, 108, 0.55)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(7, -1.4);
        ctx.quadraticCurveTo(47, -4.4, 83, -1.2);
        ctx.stroke();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(10, 1.8);
        ctx.quadraticCurveTo(46, 0.2, 79, 2.6);
        ctx.stroke();
      } else if (weapon === 'kanabo') {
        // Massive iron studded war-club with wrapped grip & metallic facet ridge
        ctx.fillStyle = '#4A3728';
        ctx.fillRect(-22, -4, 32, 8);
        ctx.strokeRect(-22, -4, 32, 8);
        ctx.fillStyle = '#C9963B';
        ctx.fillRect(-22, -4.5, 5, 9);
        ctx.fillRect(5, -4.5, 5, 9);
        ctx.fillStyle = '#2B2F36';
        ctx.beginPath();
        ctx.moveTo(10, -5.5);
        ctx.lineTo(96, -13.5);
        ctx.lineTo(103, 0);
        ctx.lineTo(96, 13.5);
        ctx.lineTo(10, 5.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Steel facet sheen
        ctx.strokeStyle = 'rgba(235, 240, 248, 0.34)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(14, -2);
        ctx.lineTo(94, -5.5);
        ctx.stroke();
        // Brass studs (3 rows)
        ctx.fillStyle = '#E8B84B';
        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 1.2;
        for (let sx = 26; sx <= 88; sx += 16) {
          ctx.fillRect(sx - 2, -13.5, 5, 5);
          ctx.strokeRect(sx - 2, -13.5, 5, 5);
          ctx.fillRect(sx - 2, -2.5, 5, 5);
          ctx.fillRect(sx - 2, 8.5, 5, 5);
          ctx.strokeRect(sx - 2, 8.5, 5, 5);
        }
      } else if (weapon === 'kunai') {
        // Twin sharp kunai blade + ring pommel + crimson ribbon tail
        ctx.strokeStyle = '#C82820';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-19, 0);
        ctx.quadraticCurveTo(-28, -5, -34, 4);
        ctx.stroke();
        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(-14, 0, 5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#262426';
        ctx.fillRect(-9, -2.5, 9, 5);
        // Beveled split-tone steel blade
        ctx.fillStyle = '#F0ECE2';
        ctx.beginPath();
        ctx.moveTo(0, -6.5);
        ctx.lineTo(46, 0);
        ctx.lineTo(0, 6.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = 'rgba(105, 112, 122, 0.38)';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(45, 0);
        ctx.lineTo(0, 6);
        ctx.closePath();
        ctx.fill();
      } else if (weapon === 'naginata') {
        // Long crimson-tasseled polearm with gold ferrules & curved glaive
        ctx.fillStyle = '#3B281E';
        ctx.fillRect(-44, -3.5, 114, 7);
        ctx.strokeRect(-44, -3.5, 114, 7);
        ctx.fillStyle = '#E8B84B';
        ctx.fillRect(-44, -4, 7, 8);
        ctx.fillRect(62, -4.5, 8, 9);
        // Multi-strand crimson tassel
        ctx.fillStyle = '#C82820';
        ctx.beginPath();
        ctx.moveTo(68, 2);
        ctx.lineTo(52, 20);
        ctx.lineTo(64, 15);
        ctx.lineTo(75, 18);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Curved glaive blade + steel fuller groove
        ctx.fillStyle = '#F5F2EA';
        ctx.beginPath();
        ctx.moveTo(70, -4);
        ctx.quadraticCurveTo(106, -12, 136, -4.5);
        ctx.quadraticCurveTo(110, 7.5, 70, 5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = 'rgba(110, 118, 128, 0.5)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(74, -1);
        ctx.quadraticCurveTo(104, -6, 126, -3);
        ctx.stroke();
      }
    }

    drawProjectiles(ctx, projectiles, frame) {
      for (let i = 0; i < projectiles.length; i++) {
        const p = projectiles[i];
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.scale(p.dir, 1);
        if (p.style === 'wave') {
          ctx.strokeStyle = '#141210';
          ctx.lineWidth = 10;
          ctx.beginPath();
          ctx.arc(-6, 0, p.radius, -1.0, 1.0);
          ctx.stroke();
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.arc(-2, 0, p.radius - 3, -0.95, 0.95);
          ctx.stroke();
        } else if (p.style === 'quake') {
          ctx.fillStyle = '#141210';
          ctx.beginPath();
          ctx.moveTo(-26, 20);
          ctx.lineTo(-8, -26);
          ctx.lineTo(6, -12);
          ctx.lineTo(18, -32);
          ctx.lineTo(30, 20);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = '#C9963B';
          ctx.lineWidth = 3;
          ctx.stroke();
        } else if (p.style === 'kunai') {
          ctx.rotate(Math.sin(frame * 0.5) * 0.08);
          ctx.fillStyle = '#141210';
          ctx.beginPath();
          ctx.moveTo(-18, -5);
          ctx.lineTo(22, 0);
          ctx.lineTo(-18, 5);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#E8B84B';
          ctx.fillRect(-24, -2, 12, 4);
        } else {
          // Spirit Talisman paper slip glowing vermilion
          ctx.rotate(frame * 0.18);
          ctx.fillStyle = '#F7EFE0';
          ctx.strokeStyle = '#C82820';
          ctx.lineWidth = 3;
          ctx.fillRect(-13, -20, 26, 40);
          ctx.strokeRect(-13, -20, 26, 40);
          ctx.fillStyle = '#C82820';
          ctx.font = 'bold 18px serif';
          ctx.textAlign = 'center';
          ctx.fillText('符', 0, 7);
        }
        ctx.restore();
      }
    }

    drawSlashes(ctx) {
      for (let i = 0; i < IB.vfx.slashes.length; i++) {
        const sl = IB.vfx.slashes[i];
        const alpha = sl.life / sl.maxLife;
        ctx.save();
        ctx.translate(sl.x, sl.y);
        ctx.scale(sl.facing, 1);
        ctx.globalAlpha = alpha;

        let startA = -1.25;
        let endA = 1.05;
        let ccw = false;
        if (sl.style === 'rising') {
          startA = 0.7;
          endA = -1.95;
          ccw = true;
        } else if (sl.style === 'low') {
          startA = -0.35;
          endA = 0.72;
        } else if (sl.style === 'super') {
          startA = -2.25;
          endA = 1.65;
        }

        const rOuter = sl.radius + (sl.heavy ? 10 : 5);
        const thickness = (sl.heavy ? 24 : 13) * (0.55 + 0.45 * alpha);
        const rInner = Math.max(12, rOuter - thickness);
        const midA = (startA + endA) * 0.5;
        const innerShift = thickness * 0.65;
        const ix = -Math.cos(midA) * innerShift;
        const iy = -Math.sin(midA) * innerShift;

        // Tapered calligraphic sumi-ink crescent (sharp pointed tips!)
        ctx.fillStyle = '#141210';
        ctx.beginPath();
        ctx.arc(0, 0, rOuter, startA, endA, ccw);
        ctx.arc(ix, iy, rInner, endA, startA, !ccw);
        ctx.closePath();
        ctx.fill();

        // Vivid pigment inner brush stroke
        ctx.fillStyle = sl.color;
        ctx.beginPath();
        ctx.arc(0, 0, rOuter - 4, startA + (ccw ? -0.1 : 0.1), endA - (ccw ? -0.1 : 0.1), ccw);
        ctx.arc(ix * 0.7, iy * 0.7, rInner + 2, endA - (ccw ? -0.1 : 0.1), startA + (ccw ? -0.1 : 0.1), !ccw);
        ctx.closePath();
        ctx.fill();

        // Crisp white steel highlight edge on heavy/super cuts
        if (sl.heavy) {
          ctx.strokeStyle = '#FFF9EC';
          ctx.lineWidth = 2.5 * alpha;
          ctx.beginPath();
          ctx.arc(0, 0, rOuter - 2, startA + (ccw ? -0.22 : 0.22), endA - (ccw ? -0.22 : 0.22), ccw);
          ctx.stroke();
        }

        ctx.restore();
      }
    }

    drawRings(ctx) {
      for (let i = 0; i < IB.vfx.rings.length; i++) {
        const r = IB.vfx.rings[i];
        const alpha = r.life / r.maxLife;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = r.color;
        ctx.lineWidth = r.lineWidth * alpha;
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    drawParticles(ctx) {
      for (let i = 0; i < IB.vfx.particles.length; i++) {
        const p = IB.vfx.particles[i];
        const alpha = Math.min(1, p.life / (p.maxLife * 0.55));
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        if (p.shape === 'streak') {
          ctx.strokeStyle = p.color;
          ctx.lineWidth = Math.max(1.5, p.size * 0.45);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 2.2, p.y - p.vy * 2.2);
          ctx.stroke();
        } else if (p.shape === 'smoke') {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (1.2 - alpha * 0.3), 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 0.55, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    drawStamps(ctx) {
      for (let i = 0; i < IB.vfx.stamps.length; i++) {
        const s = IB.vfx.stamps[i];
        const progress = 1 - s.life / s.maxLife;
        const scale = progress < 0.18 ? 1.55 - (progress / 0.18) * 0.55 : 1.0;
        const alpha = progress > 0.7 ? (1 - progress) / 0.3 : 1;
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.scale(scale, scale);
        ctx.globalAlpha = Math.max(0, alpha);

        // Red/gold hanko seal square (adapts width for 2-kanji stamps like 見切 / 決着)
        const halfW = s.kanji && s.kanji.length > 1 ? 32 : 24;
        ctx.fillStyle = '#141210';
        ctx.fillRect(-halfW - 2, -26, halfW * 2 + 4, 52);
        ctx.fillStyle = s.color;
        ctx.fillRect(-halfW, -24, halfW * 2, 48);
        ctx.strokeStyle = '#F4EAD5';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(-halfW + 4, -20, halfW * 2 - 8, 40);

        ctx.fillStyle = '#F4EAD5';
        ctx.font = s.kanji && s.kanji.length > 1 ? 'bold 22px serif' : 'bold 28px serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(s.kanji, 0, 1);

        if (s.sub) {
          ctx.font = 'bold 14px monospace';
          ctx.fillStyle = '#141210';
          ctx.fillText(s.sub, 1, 38);
          ctx.fillStyle = '#F4EAD5';
          ctx.fillText(s.sub, 0, 37);
        }
        ctx.restore();
      }
    }

    drawDebugBoxes(ctx, p1, p2, projectiles) {
      const fighters = [p1, p2];
      for (const f of fighters) {
        const hurt = f.getHurtbox();
        ctx.strokeStyle = '#2B8A3E';
        ctx.fillStyle = 'rgba(43, 138, 62, 0.18)';
        ctx.lineWidth = 2;
        ctx.fillRect(hurt.x, hurt.y, hurt.w, hurt.h);
        ctx.strokeRect(hurt.x, hurt.y, hurt.w, hurt.h);

        const hit = f.getHitbox();
        if (hit) {
          ctx.strokeStyle = '#D92626';
          ctx.fillStyle = 'rgba(217, 38, 38, 0.28)';
          ctx.fillRect(hit.x, hit.y, hit.w, hit.h);
          ctx.strokeRect(hit.x, hit.y, hit.w, hit.h);
        }
      }
      for (const pr of projectiles) {
        ctx.strokeStyle = '#D92626';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(pr.x, pr.y, pr.radius, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    drawPaperOverlay(ctx, W, H) {
      const pat = this.ensurePaperPattern();
      if (pat) {
        ctx.save();
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }
      // Subtle woodblock frame border
      ctx.save();
      ctx.strokeStyle = 'rgba(20, 18, 16, 0.72)';
      ctx.lineWidth = 10;
      ctx.strokeRect(5, 5, W - 10, H - 10);
      ctx.restore();
    }

    drawSuperBanner(ctx, W, H, caster, move) {
      ctx.save();
      ctx.fillStyle = 'rgba(20, 18, 16, 0.85)';
      ctx.fillRect(0, H * 0.34, W, 118);
      ctx.fillStyle = '#C82820';
      ctx.fillRect(0, H * 0.34, W, 5);
      ctx.fillRect(0, H * 0.34 + 113, W, 5);

      ctx.textAlign = 'center';
      ctx.fillStyle = '#E8B84B';
      ctx.font = 'bold 46px serif';
      ctx.fillText(move.kanji + '  ·  ' + move.name, W * 0.5, H * 0.34 + 62);
      ctx.fillStyle = '#F2E9D8';
      ctx.font = 'bold 16px monospace';
      ctx.fillText(caster.data.name + ' SECRET ART', W * 0.5, H * 0.34 + 94);
      ctx.restore();
    }

    drawHUD(ctx, W, H, game) {
      const p1 = game.fighters[0];
      const p2 = game.fighters[1];
      const barW = 446;
      const barH = 28;
      const barY = 36;
      const centerW = 104;

      // === CENTER ROUND TIMER (Woodblock Stamp Box) ===
      ctx.save();
      ctx.fillStyle = '#181614';
      ctx.fillRect(W * 0.5 - centerW * 0.5, 22, centerW, 64);
      ctx.strokeStyle = '#C9963B';
      ctx.lineWidth = 3;
      ctx.strokeRect(W * 0.5 - centerW * 0.5 + 3, 25, centerW - 6, 58);

      const timeStr = game.mode === 'training' ? '∞' : String(Math.ceil(game.roundTimer)).padStart(2, '0');
      ctx.fillStyle = game.roundTimer <= 15 && game.mode !== 'training' ? '#E03C31' : '#F4EAD5';
      ctx.font = 'bold 38px serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(timeStr, W * 0.5, 55);

      ctx.fillStyle = '#181614';
      ctx.fillRect(W * 0.5 - 52, 88, 104, 20);
      ctx.fillStyle = '#E8B84B';
      ctx.font = 'bold 11px monospace';
      const roundLabel =
        game.mode === 'training'
          ? 'DOJO'
          : game.wins[0] === 1 && game.wins[1] === 1
          ? 'FINAL ROUND'
          : 'ROUND ' + game.roundNum;
      ctx.fillText(roundLabel, W * 0.5, 98);
      ctx.restore();

      // === HEALTH BARS (P1 drains right-to-left towards center, P2 drains left-to-right towards center) ===
      this.drawFighterHUD(ctx, p1, 0, W * 0.5 - centerW * 0.5 - 12 - barW, barY, barW, barH, game);
      this.drawFighterHUD(ctx, p2, 1, W * 0.5 + centerW * 0.5 + 12, barY, barW, barH, game);

      // === SPIRIT SUPER METERS (Bottom Corners) ===
      this.drawMeterHUD(ctx, p1, 0, 36, H - 54, 300, 18, game.frame);
      this.drawMeterHUD(ctx, p2, 1, W - 36 - 300, H - 54, 300, 18, game.frame);

      // === COMBO COUNTERS ===
      if (p2.comboCount >= 2) {
        this.drawComboCallout(ctx, 118, 178, p2.comboCount, p2.comboDamage, '#C82820', 'left');
      }
      if (p1.comboCount >= 2) {
        this.drawComboCallout(ctx, W - 118, 178, p1.comboCount, p1.comboDamage, '#1E3A52', 'right');
      }

      // Training Mode Frame Data Strip
      if (game.mode === 'training' || game.showHitboxes) {
        ctx.save();
        ctx.fillStyle = 'rgba(20, 18, 16, 0.82)';
        ctx.fillRect(W * 0.5 - 210, H - 54, 420, 26);
        ctx.strokeStyle = '#C9963B';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(W * 0.5 - 210, H - 54, 420, 26);
        ctx.fillStyle = '#F2E9D8';
        ctx.font = 'bold 12px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const m = p1.currentMove;
        const info = m
          ? `P1: ${m.name} | S:${m.startup}f A:${m.active}f R:${m.recovery}f | DMG:${m.damage}`
          : 'DOJO: [B] Toggle Hitboxes  |  Auto-Heal Active  |  Full Spirit';
        ctx.fillText(info, W * 0.5, H - 41);
        ctx.restore();
      }
    }

    drawFighterHUD(ctx, f, idx, x, y, w, h, game) {
      const isP1 = idx === 0;
      const hpRatio = Math.max(0, f.hp / f.data.maxHp);
      const dispRatio = Math.max(0, f.displayHp / f.data.maxHp);

      ctx.save();
      // Ink backing frame
      ctx.fillStyle = '#181614';
      ctx.fillRect(x - 4, y - 4, w + 8, h + 8);
      ctx.fillStyle = '#2B2622';
      ctx.fillRect(x, y, w, h);

      // Delayed damage trail (vermilion)
      ctx.fillStyle = '#C82820';
      if (isP1) {
        ctx.fillRect(x + w * (1 - dispRatio), y, w * dispRatio, h);
      } else {
        ctx.fillRect(x, y, w * dispRatio, h);
      }

      // Actual HP fill (authentic ukiyo-e mineral pigments: Imperial Ochre Gold P1, Rokusho Verdigris Jade P2)
      const hpColor = hpRatio < 0.25 ? '#E0422A' : isP1 ? '#E0A832' : '#3C846E';
      ctx.fillStyle = hpColor;
      if (isP1) {
        ctx.fillRect(x + w * (1 - hpRatio), y, w * hpRatio, h);
      } else {
        ctx.fillRect(x, y, w * hpRatio, h);
      }

      // Subtle segment notches every 25%
      ctx.fillStyle = 'rgba(20, 18, 16, 0.26)';
      for (let q = 1; q <= 3; q++) {
        ctx.fillRect(x + (w * q) / 4, y, 2, h);
      }

      // Guard Gauge strip right below HP
      const gw = 160;
      const gx = isP1 ? x + w - gw : x;
      const gy = y + h + 8;
      const gRatio = Math.max(0, f.guard / IB.CONFIG.MAX_GUARD);
      ctx.fillStyle = '#181614';
      ctx.fillRect(gx - 2, gy - 2, gw + 4, 10);
      ctx.fillStyle = gRatio < 0.3 ? '#C82820' : '#4C7A94';
      if (isP1) {
        ctx.fillRect(gx + gw * (1 - gRatio), gy, gw * gRatio, 6);
      } else {
        ctx.fillRect(gx, gy, gw * gRatio, 6);
      }

      // Fighter Kanji Seal + Name + P1/P2/CPU badge
      const sealX = isP1 ? x - 44 : x + w + 8;
      ctx.fillStyle = f.data.palette.primary;
      ctx.fillRect(sealX, y - 4, 36, 36);
      ctx.strokeStyle = '#181614';
      ctx.lineWidth = 3;
      ctx.strokeRect(sealX, y - 4, 36, 36);
      ctx.fillStyle = '#F4EAD5';
      ctx.font = 'bold 22px serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(f.data.kanji, sealX + 18, y + 15);

      const tag = isP1 ? 'P1' : game.p2IsCpu ? 'CPU (' + IB.cpu.difficulty.toUpperCase() + ')' : 'P2';
      ctx.font = 'bold 15px monospace';
      ctx.textAlign = isP1 ? 'left' : 'right';
      const labelText = `${f.data.name}  [${tag}]`;
      const labelX = isP1 ? x + 4 : x + w - 4;
      const labelY = y + h + 22;
      if (game.superFreeze > 0) {
        ctx.fillStyle = '#F4EAD5';
      } else {
        ctx.strokeStyle = 'rgba(244, 234, 213, 0.85)';
        ctx.lineWidth = 3.5;
        ctx.strokeText(labelText, labelX, labelY);
        ctx.fillStyle = '#141210';
      }
      ctx.fillText(labelText, labelX, labelY);

      // Round Win Hanko Seals
      const wins = game.wins[idx];
      for (let r = 0; r < IB.CONFIG.ROUNDS_TO_WIN; r++) {
        const rx = isP1 ? x + w - 180 - r * 26 : x + 180 + r * 26;
        const ry = y + h + 17;
        ctx.beginPath();
        ctx.arc(rx, ry, 9, 0, Math.PI * 2);
        ctx.fillStyle = r < wins ? '#C82820' : '#DED3BE';
        ctx.fill();
        ctx.strokeStyle = '#181614';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        if (r < wins) {
          ctx.fillStyle = '#F4EAD5';
          ctx.font = 'bold 10px serif';
          ctx.textAlign = 'center';
          ctx.fillText('勝', rx, ry + 1);
        }
      }

      ctx.restore();
    }

    drawMeterHUD(ctx, f, idx, x, y, w, h, frame) {
      const isP1 = idx === 0;
      const ratio = Math.max(0, Math.min(1, f.meter / IB.CONFIG.MAX_METER));
      const full = f.meter >= IB.CONFIG.MAX_METER;

      ctx.save();
      ctx.fillStyle = '#181614';
      ctx.fillRect(x - 3, y - 3, w + 6, h + 6);
      ctx.fillStyle = '#2B2622';
      ctx.fillRect(x, y, w, h);

      const pulse = full ? 0.8 + Math.sin(frame * 0.25) * 0.2 : 1;
      ctx.fillStyle = full ? `rgba(232, 184, 75, ${pulse})` : '#C82820';
      if (isP1) {
        ctx.fillRect(x, y, w * ratio, h);
      } else {
        ctx.fillRect(x + w * (1 - ratio), y, w * ratio, h);
      }

      ctx.font = 'bold 12px monospace';
      ctx.textAlign = isP1 ? 'left' : 'right';
      ctx.fillStyle = full ? '#E8B84B' : '#F4EAD5';
      const label = full
        ? `奥義 SUPER READY! (${isP1 ? 'S+R or G+R' : '↓+I or K+I'})`
        : `SPIRIT ${Math.floor(f.meter)}%`;
      ctx.fillText(label, isP1 ? x : x + w, y - 8);
      ctx.restore();
    }

    drawComboCallout(ctx, x, y, count, dmg, color, align) {
      ctx.save();
      ctx.textAlign = align;
      ctx.fillStyle = '#141210';
      ctx.font = 'bold 44px serif';
      ctx.fillText(`${count} HIT!`, x + 3, y + 3);
      ctx.fillStyle = color;
      ctx.fillText(`${count} HIT!`, x, y);
      ctx.font = 'bold 15px monospace';
      ctx.fillStyle = '#141210';
      ctx.fillText(`${dmg} DMG`, x, y + 24);
      ctx.restore();
    }

    drawCenterBanner(ctx, W, H, text, kanji, sub, timer) {
      ctx.save();
      const alpha = timer < 12 ? timer / 12 : 1;
      ctx.globalAlpha = alpha;

      // Ink brushstroke ribbon across middle
      ctx.fillStyle = 'rgba(20, 18, 16, 0.88)';
      ctx.fillRect(0, H * 0.4 - 46, W, 118);
      ctx.fillStyle = '#C82820';
      ctx.fillRect(0, H * 0.4 - 46, W, 5);
      ctx.fillRect(0, H * 0.4 + 67, W, 5);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      if (kanji) {
        ctx.fillStyle = '#C82820';
        ctx.font = 'bold 34px serif';
        ctx.fillText(kanji, W * 0.5, H * 0.4 - 16);
      }
      ctx.fillStyle = '#F4EAD5';
      ctx.font = 'bold 52px serif';
      ctx.fillText(text, W * 0.5, H * 0.4 + 24);

      if (sub) {
        ctx.fillStyle = '#E8B84B';
        ctx.font = 'bold 15px monospace';
        ctx.fillText(sub, W * 0.5, H * 0.4 + 54);
      }
      ctx.restore();
    }
  }

  IB.Renderer = Renderer;
})(window);
