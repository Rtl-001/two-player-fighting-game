// INKBLADE — Cel-Shaded Sumi-e & Ukiyo-e 2D Canvas Renderer, Cut-In Portraits & Arcade HUD
(function (root) {
  'use strict';
  const IB = (root.InkBlade = root.InkBlade || {});

  const VISUAL_SCALE = 1.52; // Enlarges fighters visually to ~30% viewport height without altering hitboxes/hurtboxes

  // === Color & Cel-Shading Utilities (purely visual, cached for 60 FPS) ===
  const shadeCache = Object.create(null);

  function parseHex(hex) {
    if (!hex || hex[0] !== '#') return [20, 18, 16];
    let h = hex.slice(1);
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  // Blend toward warm paper cream (#FFF7E6) when amount > 0, or toward deep sumi ink (#141210) when amount < 0
  function shadeHex(hex, amount) {
    const key = hex + '|' + amount;
    if (shadeCache[key]) return shadeCache[key];
    const [r, g, b] = parseHex(hex);
    const t = Math.min(1, Math.abs(amount));
    const tr = amount >= 0 ? 255 : 20;
    const tg = amount >= 0 ? 247 : 18;
    const tb = amount >= 0 ? 230 : 16;
    const nr = Math.round(r + (tr - r) * t);
    const ng = Math.round(g + (tg - g) * t);
    const nb = Math.round(b + (tb - b) * t);
    const out = `rgb(${nr},${ng},${nb})`;
    shadeCache[key] = out;
    return out;
  }

  function hexAlpha(hex, alpha) {
    const [r, g, b] = parseHex(hex);
    return `rgba(${r},${g},${b},${alpha})`;
  }

  function getStageRimColor(stage, game) {
    if (game && game.superFreeze > 0) return '#FFE699';
    if (game && game.koFlash > 0) return '#FFF6E5';
    if (!stage) return '#FFE0A3';
    if (stage.id === 'bamboo') return '#E5F7E3';
    if (stage.id === 'volcano') return '#FFA06B';
    if (stage.id === 'snowfield') return '#C8EEFF';
    if (stage.id === 'harbor') return '#B4F1E8';
    return '#FFD992';
  }

  // Pure visual check for Shadow Mirror P2 (Ladder Stage 4 Shadow Mirror + any same-character mirror match)
  function isShadowMirrorFighter(f, game) {
    if (!f || !game || f.playerIndex !== 1) return false;
    if (game.ladderStatus && game.ladderStatus.active && game.ladderStatus.isMirror) return true;
    const p1 = game.fighters && game.fighters[0];
    if (p1 && p1 !== f && p1.data && f.data && p1.data.id === f.data.id) return true;
    return false;
  }

  // Derived sumi-ink shadow palette (never mutates fighter data)
  function getShadowPalette() {
    return {
      primary: '#1E1A26', // Deep obsidian sumi-indigo
      secondary: '#110F16', // Pitch sumi ink
      accent: '#C92B4A', // Spectral crimson accent for crisp silhouette readability
      skin: '#B5AEA8', // Pale ashen parchment
      ink: '#1A1420',
    };
  }

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.paperPattern = null;
      this.camX = IB.CONFIG.STAGE_W / 2;
      this.camY = IB.CONFIG.STAGE_H / 2;
      this.camZoom = 1.0;
      this._lastDojoMove = null;
      this._lastDojoFighterId = null;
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
      // Title-only scenery: a drawing choice, never a change to the selected gameplay stage.
      const stage = game.screen === 'title' ? IB.STAGES[4] : game.stage;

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

      // Combined gameplay + pure-visual micro-shake offset (zero gameplay side effects)
      const vfx = IB.vfx;
      const totalShake = game.shake + (vfx.visualShakeMag || 0) * 0.55;
      const shakeX =
        (totalShake > 0 ? (Math.random() - 0.5) * totalShake * 2.0 : 0) + (vfx.visualShakeX || 0);
      const shakeY =
        (totalShake > 0 ? (Math.random() - 0.5) * totalShake * 1.55 : 0) + (vfx.visualShakeY || 0);
      const shakeRot = vfx.visualShakeRot || 0;

      ctx.save();
      ctx.clearRect(0, 0, W, H);

      // Apply camera transform
      ctx.translate(W * 0.5 + shakeX, H * 0.5 + shakeY);
      if (shakeRot !== 0) ctx.rotate(shakeRot);
      ctx.scale(this.camZoom, this.camZoom);
      ctx.translate(-this.camX, -this.camY);

      // 1. Background Stage (or Dramatic Super / KO Monochrome Backdrop)
      if (game.koFlash > 0) {
        this.drawDramaticBackdrop(ctx, W, H, '#F4EAD5', '#C82820', game.koImpactX, game.koImpactY, game.frame, true);
      } else if (game.superFreeze > 0) {
        this.drawDramaticBackdrop(
          ctx,
          W,
          H,
          '#111216',
          game.superCaster ? game.superCaster.data.palette.primary : '#E8B84B',
          game.superCaster ? game.superCaster.x : W * 0.5,
          game.superCaster ? game.superCaster.y - 115 : H * 0.45,
          game.frame,
          false
        );
      } else {
        this.drawStage(ctx, stage, game.frame, this.camX - W * 0.5);
      }

      // 2. Floor ink splatters
      this.drawFloorStains(ctx);

      // 3. Stylized Silhouette Afterimages
      this.drawGhosts(ctx);

      // 4. Fighters (draw attacker on top)
      const first = p1.state === 'attack' && p2.state !== 'attack' ? p2 : p1;
      const second = first === p1 ? p2 : p1;
      this.drawFighter(ctx, first, game);
      this.drawFighter(ctx, second, game);

      // 5. Projectiles
      this.drawProjectiles(ctx, game.projectiles, game.frame);

      // 6. Calligraphic slash arcs, brush rings, cel flares, ink/spark particles
      this.drawSlashes(ctx);
      this.drawRings(ctx);
      this.drawFlares(ctx);
      this.drawParticles(ctx);

      // 6b. Near-foreground framing parallax layer + foreground weather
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

      // 8b. Brief luminous radial impact flash (screen space, purely visual)
      if (vfx.screenFlash && vfx.screenFlash.alpha > 0.012) {
        ctx.save();
        const fl = vfx.screenFlash;
        const grad = ctx.createRadialGradient(fl.x, fl.y, 12, fl.x, fl.y, fl.radius);
        grad.addColorStop(0, hexAlpha(fl.color, fl.alpha));
        grad.addColorStop(0.55, hexAlpha(fl.color, fl.alpha * 0.35));
        grad.addColorStop(1, hexAlpha(fl.color, 0));
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }

      // 9. Washi paper grain overlay & subtle woodblock vignette border
      this.drawPaperOverlay(ctx, W, H);

      // 10. Dramatic Cel-Shaded Super Art Cut-In Banner during Super Freeze
      if (game.superFreeze > 0 && game.superMove) {
        this.drawSuperBanner(ctx, W, H, game.superCaster, game.superMove, game.superFreeze, game.frame);
      }

      // 11. Arcade HUD (only during match / training)
      if (game.screen === 'playing' || game.screen === 'paused' || game.screen === 'matchOver') {
        this.drawHUD(ctx, W, H, game);
      }

      // 12. Round / KO Center Callouts
      if (game.bannerTimer > 0 && game.bannerText) {
        this.drawCenterBanner(ctx, W, H, game.bannerText, game.bannerKanji, game.bannerSub, game.bannerTimer);
      }

      // 13. Arcade Ladder Stage-Opening Opponent Taunt Strip (non-blocking, Round 1 intro only)
      if (
        game.screen === 'playing' &&
        game.roundState === 'intro' &&
        game.roundNum === 1 &&
        game.ladderStatus &&
        game.ladderStatus.active &&
        game.ladderStatus.taunt
      ) {
        this.drawLadderTaunt(ctx, W, H, game);
      }
    }

    // =========================================================================
    //  DRAMATIC SUPER / KO MONOCHROME BACKDROP
    // =========================================================================
    drawDramaticBackdrop(ctx, W, H, bg, accent, fx, fy, frame, isKO) {
      const cx = fx || W * 0.5;
      const cy = fy || H * 0.46;

      // Rich radial wash background
      const bgGrad = ctx.createRadialGradient(cx, cy, 40, cx, cy, 860);
      if (isKO) {
        bgGrad.addColorStop(0, '#FFF8EA');
        bgGrad.addColorStop(0.55, bg);
        bgGrad.addColorStop(1, '#DFCBB0');
      } else {
        bgGrad.addColorStop(0, '#262120');
        bgGrad.addColorStop(0.42, '#141214');
        bgGrad.addColorStop(1, '#09090B');
      }
      ctx.fillStyle = bgGrad;
      ctx.fillRect(-140, -140, W + 280, H + 280);

      // Dynamic variable-width ukiyo-e focus speed rays
      ctx.save();
      ctx.translate(cx, cy);
      const rotBase = (frame || 0) * (isKO ? 0.004 : 0.012);
      const rayCount = 32;
      for (let i = 0; i < rayCount; i++) {
        const a = (i / rayCount) * Math.PI * 2 + rotBase;
        const w = i % 3 === 0 ? 0.068 : i % 2 === 0 ? 0.036 : 0.018;
        ctx.fillStyle = isKO
          ? i % 4 === 0
            ? '#141210'
            : accent
          : i % 3 === 0
          ? '#E8B84B'
          : accent;
        ctx.globalAlpha = isKO
          ? i % 4 === 0
            ? 0.13
            : 0.24
          : i % 3 === 0
          ? 0.28
          : 0.18;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 48, Math.sin(a) * 48);
        ctx.lineTo(Math.cos(a - w * 0.5) * 1480, Math.sin(a - w * 0.5) * 1480);
        ctx.lineTo(Math.cos(a + w * 0.5) * 1480, Math.sin(a + w * 0.5) * 1480);
        ctx.closePath();
        ctx.fill();
      }

      // Dramatic glowing vortex ring around focal point
      ctx.globalAlpha = isKO ? 0.32 : 0.42;
      ctx.strokeStyle = isKO ? '#C82820' : '#E8B84B';
      ctx.lineWidth = isKO ? 10 : 7;
      ctx.beginPath();
      ctx.arc(0, 0, isKO ? 175 : 152, rotBase * 2, rotBase * 2 + Math.PI * 1.55);
      ctx.stroke();

      ctx.strokeStyle = isKO ? '#141210' : '#FFF4D2';
      ctx.lineWidth = 3;
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.arc(0, 0, isKO ? 215 : 185, -rotBase * 3, -rotBase * 3 + Math.PI * 1.15);
      ctx.stroke();
      ctx.restore();

      // Ground ink horizon band with glowing top trim
      ctx.fillStyle = '#12100F';
      ctx.fillRect(-140, IB.CONFIG.GROUND_Y, W + 280, H - IB.CONFIG.GROUND_Y + 140);
      ctx.fillStyle = isKO ? '#C82820' : '#E8B84B';
      ctx.fillRect(-140, IB.CONFIG.GROUND_Y - 2, W + 280, 4);
    }

    // =========================================================================
    //  ATMOSPHERIC MULTI-LAYER STAGES
    // =========================================================================
    drawStage(ctx, stage, frame, camOffset) {
      const W = IB.CONFIG.STAGE_W;
      const H = IB.CONFIG.STAGE_H;
      const gy = IB.CONFIG.GROUND_Y;

      if (stage.id === 'harbor') {
        this.drawHarborStage(ctx, stage, frame, camOffset);
        return;
      }

      // 1. Multi-stop atmospheric woodblock sky gradient
      const sky = ctx.createLinearGradient(0, -40, 0, gy);
      if (stage.id === 'torii') {
        sky.addColorStop(0, '#D4B992');
        sky.addColorStop(0.32, stage.skyTop);
        sky.addColorStop(0.76, stage.skyBottom);
        sky.addColorStop(1, '#F6DEC0');
      } else if (stage.id === 'bamboo') {
        sky.addColorStop(0, '#9FB4A2');
        sky.addColorStop(0.35, stage.skyTop);
        sky.addColorStop(0.78, stage.skyBottom);
        sky.addColorStop(1, '#DCE5D7');
      } else if (stage.id === 'snowfield') {
        sky.addColorStop(0, '#7B9CC0');
        sky.addColorStop(0.34, stage.skyTop);
        sky.addColorStop(0.76, stage.skyBottom);
        sky.addColorStop(1, '#F3F9FD');
      } else {
        sky.addColorStop(0, '#8C8886');
        sky.addColorStop(0.35, stage.skyTop);
        sky.addColorStop(0.75, '#DDD1C3');
        sky.addColorStop(1, '#D8B09A');
      }
      ctx.fillStyle = sky;
      ctx.fillRect(-140, -140, W + 280, gy + 160);

      // Subtle ukiyo-e bokashi top-sky ink wash band (eliminates blank sky edge)
      const bokashi = ctx.createLinearGradient(0, -20, 0, 170);
      bokashi.addColorStop(
        0,
        stage.id === 'torii'
          ? 'rgba(148, 62, 42, 0.22)'
          : stage.id === 'bamboo'
          ? 'rgba(34, 58, 46, 0.26)'
          : stage.id === 'snowfield'
          ? 'rgba(24, 52, 86, 0.30)'
          : 'rgba(36, 30, 32, 0.34)'
      );
      bokashi.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = bokashi;
      ctx.fillRect(-140, -40, W + 280, 210);

      // 2. Woodblock Sun / Moon disk with volumetric glow & light shafts
      const sunX = W * 0.5 - camOffset * 0.1;
      const sunY =
        stage.id === 'bamboo' ? 172 : stage.id === 'snowfield' ? 176 : stage.id === 'volcano' ? 196 : 206;
      const sunR =
        stage.id === 'torii' ? 132 : stage.id === 'snowfield' ? 112 : stage.id === 'bamboo' ? 104 : 102;

      ctx.save();
      // Soft atmospheric corona glow
      const glow = ctx.createRadialGradient(sunX, sunY, sunR * 0.4, sunX, sunY, sunR * 2.8);
      glow.addColorStop(
        0,
        stage.id === 'bamboo'
          ? 'rgba(255, 252, 236, 0.52)'
          : stage.id === 'snowfield'
          ? 'rgba(218, 242, 255, 0.58)'
          : stage.id === 'volcano'
          ? 'rgba(220, 86, 48, 0.38)'
          : 'rgba(224, 96, 56, 0.34)'
      );
      glow.addColorStop(1, 'rgba(255, 240, 210, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR * 2.8, 0, Math.PI * 2);
      ctx.fill();

      // Volumetric angled light shafts (adds rich depth across upper sky)
      ctx.globalAlpha = stage.id === 'bamboo' || stage.id === 'snowfield' ? 0.12 : 0.085;
      ctx.fillStyle =
        stage.id === 'volcano' ? '#F3A876' : stage.id === 'snowfield' ? '#E4F5FF' : '#FFF8E2';
      for (let r = -2; r <= 2; r++) {
        const rx = sunX + r * 145;
        ctx.beginPath();
        ctx.moveTo(sunX + r * 32, sunY - 20);
        ctx.lineTo(rx - 38, gy);
        ctx.lineTo(rx + 46, gy);
        ctx.closePath();
        ctx.fill();
      }

      // Core celestial disk with cel-wash gradient
      const diskGrad = ctx.createRadialGradient(sunX - sunR * 0.2, sunY - sunR * 0.2, 10, sunX, sunY, sunR);
      if (stage.id === 'bamboo') {
        diskGrad.addColorStop(0, '#FFFEF6');
        diskGrad.addColorStop(0.78, '#F6F0DC');
        diskGrad.addColorStop(1, '#E2DFC8');
      } else if (stage.id === 'snowfield') {
        diskGrad.addColorStop(0, '#FFFFFF');
        diskGrad.addColorStop(0.75, '#ECF7FF');
        diskGrad.addColorStop(1, '#CBE3F4');
      } else if (stage.id === 'volcano') {
        diskGrad.addColorStop(0, '#E05A38');
        diskGrad.addColorStop(0.72, stage.sunColor);
        diskGrad.addColorStop(1, '#7D2016');
      } else {
        diskGrad.addColorStop(0, '#E24533');
        diskGrad.addColorStop(0.75, stage.sunColor);
        diskGrad.addColorStop(1, '#981D16');
      }
      ctx.globalAlpha = stage.id === 'bamboo' || stage.id === 'snowfield' ? 0.96 : 0.9;
      ctx.fillStyle = diskGrad;
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
      ctx.fill();

      // Subtle moon crater ink-wash on Bamboo & Snowfield stages
      if (stage.id === 'bamboo' || stage.id === 'snowfield') {
        ctx.globalAlpha = 0.08;
        ctx.fillStyle = stage.id === 'snowfield' ? '#5A7B9C' : '#6C7A68';
        ctx.beginPath();
        ctx.arc(sunX - 24, sunY - 12, 26, 0, Math.PI * 2);
        ctx.arc(sunX + 28, sunY + 18, 22, 0, Math.PI * 2);
        ctx.arc(sunX + 8, sunY - 32, 15, 0, Math.PI * 2);
        ctx.fill();
      }

      // Concentric woodblock halo rings
      ctx.strokeStyle = stage.sunColor;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR + 13, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 0.1;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR + 26, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // 3. Sculpted traditional kumogata woodblock cloud banks + distant cranes
      this.drawSkyClouds(ctx, stage, frame, camOffset);

      // 4. Far sumi-e mountain ridge with ink-wash gradient (parallax 0.18)
      ctx.save();
      ctx.translate(-camOffset * 0.18, 0);
      const farGrad = ctx.createLinearGradient(0, 210, 0, gy);
      farGrad.addColorStop(0, shadeHex(stage.mountainFar, -0.14));
      farGrad.addColorStop(0.72, stage.mountainFar);
      farGrad.addColorStop(1, stage.skyBottom);
      ctx.fillStyle = farGrad;
      ctx.beginPath();
      ctx.moveTo(-180, gy);
      ctx.quadraticCurveTo(-40, 325, 65, 342);
      ctx.quadraticCurveTo(175, 395, 265, 398);
      ctx.quadraticCurveTo(375, 280, 468, 268);
      ctx.quadraticCurveTo(568, 368, 668, 386);
      ctx.quadraticCurveTo(790, 245, 902, 242);
      ctx.quadraticCurveTo(1015, 355, 1120, 372);
      ctx.quadraticCurveTo(1265, 290, 1460, 305);
      ctx.lineTo(1480, gy);
      ctx.closePath();
      ctx.fill();
      // Subtle lit ridge highlight on mountains
      ctx.strokeStyle = hexAlpha(getStageRimColor(stage, null), 0.24);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();

      // 5. NEW MIDGROUND ARCHITECTURAL & LANDSCAPE LAYER (parallax 0.34)
      this.drawStageMidground(ctx, stage, frame, camOffset);

      // Soft valley mist separating midground from near hills
      const midMist = ctx.createLinearGradient(0, gy - 230, 0, gy - 70);
      midMist.addColorStop(0, 'rgba(244, 236, 220, 0)');
      midMist.addColorStop(
        1,
        stage.id === 'volcano'
          ? 'rgba(210, 198, 186, 0.26)'
          : stage.id === 'bamboo'
          ? 'rgba(228, 238, 224, 0.34)'
          : stage.id === 'snowfield'
          ? 'rgba(232, 245, 255, 0.42)'
          : 'rgba(248, 234, 212, 0.32)'
      );
      ctx.fillStyle = midMist;
      ctx.fillRect(-140, gy - 230, W + 280, 165);

      // 6. Near hills / foothills with ink-wash shading (parallax 0.46)
      ctx.save();
      ctx.translate(-camOffset * 0.46, 0);
      const midGrad = ctx.createLinearGradient(0, 380, 0, gy);
      midGrad.addColorStop(0, stage.mountainMid);
      midGrad.addColorStop(0.85, shadeHex(stage.mountainMid, -0.22));
      midGrad.addColorStop(1, shadeHex(stage.mountainMid, -0.35));
      ctx.fillStyle = midGrad;
      ctx.beginPath();
      ctx.moveTo(-180, gy);
      ctx.quadraticCurveTo(10, 425, 130, 434);
      ctx.quadraticCurveTo(255, 488, 360, 482);
      ctx.quadraticCurveTo(510, 404, 635, 412);
      ctx.quadraticCurveTo(790, 476, 945, 466);
      ctx.quadraticCurveTo(1110, 388, 1245, 396);
      ctx.quadraticCurveTo(1375, 430, 1480, 422);
      ctx.lineTo(1480, gy);
      ctx.closePath();
      ctx.fill();
      if (stage.id === 'snowfield') {
        // Crisp snow blanket clinging to ridge crests
        ctx.strokeStyle = 'rgba(242, 249, 255, 0.65)';
        ctx.lineWidth = 4;
        ctx.stroke();
      }
      ctx.restore();

      // 7. Stage-specific landmark architecture (parallax 0.28)
      ctx.save();
      ctx.translate(-camOffset * 0.28, 0);
      if (stage.id === 'torii') {
        this.drawToriiLandmark(ctx, W * 0.5, gy, frame);
      } else if (stage.id === 'bamboo') {
        this.drawBambooLandmark(ctx, W, gy, frame);
      } else if (stage.id === 'snowfield') {
        this.drawSnowfieldLandmark(ctx, W, gy, frame);
      } else {
        this.drawVolcanoLandmark(ctx, W, gy, frame);
      }
      ctx.restore();

      // 8. Low atmospheric mist veil near floor
      const mist = ctx.createLinearGradient(0, gy - 95, 0, gy + 12);
      mist.addColorStop(0, 'rgba(244, 236, 220, 0)');
      mist.addColorStop(
        1,
        stage.id === 'volcano'
          ? 'rgba(218, 198, 184, 0.34)'
          : stage.id === 'bamboo'
          ? 'rgba(232, 240, 226, 0.44)'
          : stage.id === 'snowfield'
          ? 'rgba(232, 246, 255, 0.52)'
          : 'rgba(248, 236, 214, 0.46)'
      );
      ctx.fillStyle = mist;
      ctx.fillRect(-120, gy - 95, W + 240, 108);

      // 9. Ambient drifting weather (maple leaves, moonlit rain & fireflies, snow flurries & volcanic embers)
      this.drawAmbient(ctx, stage);

      // 10. Arena floor (bridge planks / courtyard stone / volcanic basalt / snowbound shrine stone)
      const floorGrad = ctx.createLinearGradient(0, gy, 0, H + 40);
      floorGrad.addColorStop(0, stage.groundTop);
      floorGrad.addColorStop(0.55, shadeHex(stage.groundTop, -0.28));
      floorGrad.addColorStop(1, stage.groundBottom);
      ctx.fillStyle = floorGrad;
      ctx.fillRect(-140, gy, W + 280, H - gy + 140);

      // Subtle bounced celestial/fire reflection across arena center floor
      const floorGlow = ctx.createRadialGradient(W * 0.5, gy + 10, 20, W * 0.5, gy + 36, 460);
      floorGlow.addColorStop(
        0,
        stage.id === 'bamboo'
          ? 'rgba(235, 248, 228, 0.14)'
          : stage.id === 'snowfield'
          ? 'rgba(205, 238, 255, 0.22)'
          : stage.id === 'volcano'
          ? 'rgba(232, 112, 48, 0.16)'
          : 'rgba(242, 178, 96, 0.15)'
      );
      floorGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = floorGlow;
      ctx.fillRect(-100, gy, W + 200, H - gy + 40);

      // Crisp sumi ink ground horizon stroke + rim edge
      ctx.fillStyle = '#141210';
      ctx.fillRect(-140, gy - 3, W + 280, 6);
      ctx.fillStyle = hexAlpha(getStageRimColor(stage, null), 0.25);
      ctx.fillRect(-140, gy + 3, W + 280, 2);

      // Floor perspective planks / stone seams + cross joints
      ctx.strokeStyle = 'rgba(242, 233, 216, 0.14)';
      ctx.lineWidth = 2;
      for (let x = 0; x <= W; x += 92) {
        ctx.beginPath();
        ctx.moveTo(x, gy + 4);
        ctx.lineTo(x + (x - W * 0.5) * 0.3, H + 40);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(20, 18, 16, 0.28)';
      ctx.lineWidth = 1.6;
      for (const fy of [gy + 26, gy + 60, gy + 98]) {
        ctx.beginPath();
        ctx.moveTo(-120, fy);
        ctx.lineTo(W + 120, fy);
        ctx.stroke();
      }

      // Stage corner markers
      ctx.fillStyle = '#C82820';
      ctx.fillRect(IB.CONFIG.STAGE_LEFT - 18, gy - 14, 8, 14);
      ctx.fillRect(IB.CONFIG.STAGE_RIGHT + 10, gy - 14, 8, 14);
      ctx.fillStyle = '#E8B84B';
      ctx.fillRect(IB.CONFIG.STAGE_LEFT - 18, gy - 14, 8, 3);
      ctx.fillRect(IB.CONFIG.STAGE_RIGHT + 10, gy - 14, 8, 3);
    }

    // Lanternwake: petrol-teal rain, amber shoji, kitamaebune sails and broken light on wet stone.
    // The same far / middle / landmark / arena / foreground stack as the other stages;
    // all motion here is frame-derived and purely visual (no gameplay RNG or mutable world state).
    drawHarborStage(ctx, stage, frame, camOffset) {
      const W = IB.CONFIG.STAGE_W;
      const H = IB.CONFIG.STAGE_H;
      const gy = IB.CONFIG.GROUND_Y;
      ctx.save();

      // 1. Deep bokashi storm sky, with an open turquoise rainbreak over the harbor mouth.
      const sky = ctx.createLinearGradient(0, -60, 0, gy);
      sky.addColorStop(0, '#061D2C');
      sky.addColorStop(0.34, stage.skyTop);
      sky.addColorStop(0.72, '#245964');
      sky.addColorStop(1, stage.skyBottom);
      ctx.fillStyle = sky;
      ctx.fillRect(-140, -140, W + 280, H + 280);
      const rainbreak = ctx.createRadialGradient(786, 306, 24, 786, 306, 480);
      rainbreak.addColorStop(0, 'rgba(151,217,201,0.30)');
      rainbreak.addColorStop(1, 'rgba(65,124,128,0)');
      ctx.fillStyle = rainbreak;
      ctx.fillRect(-140, -40, W + 280, gy);

      // Long, low woodblock storm-cloud banks; deliberately no familiar centered sun disk.
      ctx.save();
      ctx.translate(-camOffset * 0.12, 0);
      for (let i = 0; i < 6; i++) {
        const x = ((i * 283 + frame * (0.08 + i * 0.008)) % 1780) - 260;
        const y = 94 + (i % 3) * 59;
        ctx.fillStyle = i % 2 ? 'rgba(6,29,44,0.48)' : 'rgba(15,54,65,0.58)';
        ctx.beginPath();
        ctx.moveTo(x - 80, y + 23);
        ctx.bezierCurveTo(x - 20, y + 4, x + 60, y + 21, x + 108, y + 4);
        ctx.bezierCurveTo(x + 156, y - 16, x + 208, y + 16, x + 278, y + 9);
        ctx.lineTo(x + 358, y + 32);
        ctx.lineTo(x - 80, y + 36);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(125,182,178,0.12)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.restore();

      // 2. Distant headlands and a small harbor beacon (parallax 0.18).
      ctx.save();
      ctx.translate(-camOffset * 0.18, 0);
      ctx.fillStyle = stage.mountainFar;
      ctx.beginPath();
      ctx.moveTo(-160, 441);
      ctx.bezierCurveTo(48, 285, 205, 372, 338, 385);
      ctx.bezierCurveTo(432, 372, 475, 402, 560, 431);
      ctx.bezierCurveTo(749, 455, 869, 398, 1028, 392);
      ctx.bezierCurveTo(1150, 325, 1270, 350, 1440, 407);
      ctx.lineTo(1440, 504);
      ctx.lineTo(-160, 504);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#386B70';
      ctx.fillRect(899, 351, 10, 48);
      ctx.fillStyle = '#F4CF8D';
      ctx.fillRect(899, 347, 10, 7);
      ctx.fillStyle = '#173E4A';
      ctx.beginPath();
      ctx.moveTo(894, 347);
      ctx.lineTo(904, 337);
      ctx.lineTo(914, 347);
      ctx.closePath();
      ctx.fill();
      const beacon = ctx.createRadialGradient(904, 350, 1, 904, 350, 53);
      beacon.addColorStop(0, 'rgba(248,216,152,0.38)');
      beacon.addColorStop(1, 'rgba(248,216,152,0)');
      ctx.fillStyle = beacon;
      ctx.fillRect(846, 294, 116, 112);
      ctx.restore();

      // 3. Tidal water: horizontal carved wave marks and irregular lantern-light ladders.
      const water = ctx.createLinearGradient(0, 421, 0, gy);
      water.addColorStop(0, '#377078');
      water.addColorStop(0.45, '#184955');
      water.addColorStop(1, '#0C303D');
      ctx.fillStyle = water;
      ctx.fillRect(-140, 424, W + 280, gy - 420);
      ctx.save();
      ctx.translate(-camOffset * 0.25, 0);
      ctx.lineWidth = 1.3;
      for (let i = 0; i < 84; i++) {
        const y = 434 + ((i * 29) % 162);
        const x = ((i * 179 + Math.sin(frame * 0.019 + i) * 12) % 1520) - 100;
        ctx.strokeStyle = i % 4 ? 'rgba(146,210,203,0.13)' : 'rgba(172,229,214,0.29)';
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + 17, y - 2, x + 38 + (i % 5) * 9, y);
        ctx.stroke();
      }
      for (const lx of [292, 406, 958, 1104]) {
        for (let j = 0; j < 17; j++) {
          const y = 457 + j * 8;
          const width = 5 + j * 1.2 + Math.sin(j * 1.9 + frame * 0.035) * 4;
          ctx.fillStyle = `rgba(245,191,105,${0.24 - j * 0.01})`;
          ctx.fillRect(lx - width + Math.sin(j + frame * 0.025) * 8, y, width * 2, 1.5);
        }
      }
      ctx.restore();

      // 4. Harbor town silhouettes: staggered tiled roofs and warm, hand-carved shoji (0.34).
      ctx.save();
      ctx.translate(-camOffset * 0.34, 0);
      const houses = [
        [-78, 362, 163, 112], [70, 337, 128, 141], [180, 377, 166, 109],
        [302, 354, 140, 131], [1016, 358, 156, 130], [1150, 325, 148, 158],
        [1282, 366, 176, 122],
      ];
      for (let i = 0; i < houses.length; i++) {
        const [x, y, w, h] = houses[i];
        ctx.fillStyle = i % 2 ? '#143642' : stage.mountainMid;
        ctx.fillRect(x, y, w, h);
        ctx.fillStyle = '#0A2633';
        ctx.strokeStyle = '#4C7C7C';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(x - 17, y + 5);
        ctx.quadraticCurveTo(x + w * 0.18, y - 10, x + w * 0.48, y - 43);
        ctx.quadraticCurveTo(x + w * 0.83, y - 6, x + w + 20, y + 4);
        ctx.lineTo(x + w + 10, y + 15);
        ctx.lineTo(x - 12, y + 15);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = 'rgba(116,164,159,0.23)';
        for (let t = 0; t < 7; t++) {
          ctx.beginPath();
          ctx.moveTo(x + w * 0.48, y - 38);
          ctx.lineTo(x + t * w / 6, y + 9);
          ctx.stroke();
        }
        for (let q = 0; q < 3; q++) {
          const wx = x + 17 + q * (w - 26) / 3;
          ctx.fillStyle = q === i % 3 ? '#E1AF69' : '#8F8061';
          ctx.fillRect(wx, y + 33, 23, 29);
          ctx.fillStyle = '#16333B';
          ctx.fillRect(wx + 10, y + 33, 2, 29);
          ctx.fillRect(wx, y + 45, 23, 2);
        }
        ctx.fillStyle = '#0B2935';
        ctx.fillRect(x - 6, y + h - 17, w + 12, 8);
      }
      // Low arched footbridge across the distant town inlet.
      ctx.strokeStyle = '#12333F';
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(338, 480);
      ctx.quadraticCurveTo(511, 409, 651, 478);
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#9C9970';
      ctx.beginPath();
      ctx.moveTo(338, 463);
      ctx.quadraticCurveTo(511, 392, 651, 461);
      ctx.stroke();
      for (let i = 0; i <= 10; i++) {
        const t = i / 10;
        const y = (1 - t) * (1 - t) * 463 + 2 * t * (1 - t) * 392 + t * t * 461;
        ctx.fillStyle = '#163A43';
        ctx.fillRect(338 + t * 313 - 2, y - 3, 4, 22);
      }
      ctx.restore();

      // 5. A moored kitamaebune: asymmetric cream sail is the stage's unmistakable landmark (0.48).
      ctx.save();
      ctx.translate(-camOffset * 0.48, Math.sin(frame * 0.021) * 2.2);
      const mastX = 822;
      ctx.strokeStyle = '#0A2834';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(mastX, 501);
      ctx.lineTo(mastX, 222);
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#71918A';
      ctx.beginPath();
      ctx.moveTo(mastX, 237);
      ctx.lineTo(705, 491);
      ctx.moveTo(mastX, 240);
      ctx.lineTo(968, 493);
      ctx.stroke();
      const sail = ctx.createLinearGradient(734, 0, 906, 0);
      sail.addColorStop(0, '#6E9C97');
      sail.addColorStop(0.5, '#B6CEC0');
      sail.addColorStop(1, '#668E89');
      ctx.fillStyle = sail;
      ctx.strokeStyle = '#163D47';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(808, 250);
      ctx.quadraticCurveTo(793, 339, 716, 435);
      ctx.quadraticCurveTo(818, 454, 933, 426);
      ctx.quadraticCurveTo(869, 341, 838, 251);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(26,70,76,0.33)';
      ctx.lineWidth = 1.3;
      for (let i = 0; i < 7; i++) {
        const y = 274 + i * 23;
        const t = (y - 250) / 185;
        ctx.beginPath();
        ctx.moveTo(808 - t * 86, y);
        ctx.quadraticCurveTo(820, y + 15 * t, 838 + t * 88, y - t * 4);
        ctx.stroke();
      }
      // Indigo ship-owner crest, not a reused shrine emblem.
      ctx.strokeStyle = '#315D63';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(822, 359, 23, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(803, 359);
      ctx.lineTo(822, 346);
      ctx.lineTo(841, 359);
      ctx.moveTo(803, 367);
      ctx.lineTo(822, 354);
      ctx.lineTo(841, 367);
      ctx.stroke();
      ctx.fillStyle = '#092734';
      ctx.beginPath();
      ctx.moveTo(687, 484);
      ctx.quadraticCurveTo(824, 510, 979, 479);
      ctx.lineTo(932, 520);
      ctx.quadraticCurveTo(810, 540, 724, 518);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#A78C5F';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(699, 487);
      ctx.quadraticCurveTo(830, 512, 966, 484);
      ctx.stroke();
      ctx.restore();

      // 6. Side wharf architecture & lantern strings frame an open center for the fighters (0.62).
      ctx.save();
      ctx.translate(-camOffset * 0.62, 0);
      for (const side of [0, 1]) {
        ctx.save();
        ctx.translate(side ? W : 0, 0);
        ctx.scale(side ? -1 : 1, 1);
        ctx.fillStyle = '#0B2834';
        ctx.strokeStyle = '#071D29';
        ctx.lineWidth = 4;
        ctx.fillRect(-100, 251, 250, 318);
        ctx.strokeRect(-100, 251, 250, 318);
        ctx.fillStyle = '#123B45';
        ctx.beginPath();
        ctx.moveTo(-130, 226);
        ctx.lineTo(30, 180);
        ctx.quadraticCurveTo(125, 245, 205, 242);
        ctx.lineTo(184, 269);
        ctx.lineTo(-130, 259);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#5B8B86';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-100, 223);
        ctx.lineTo(30, 185);
        ctx.quadraticCurveTo(126, 249, 199, 246);
        ctx.stroke();
        ctx.fillStyle = '#BA8B52';
        ctx.fillRect(0, 323, 104, 116);
        ctx.fillStyle = '#E8BE7B';
        ctx.fillRect(8, 332, 87, 98);
        ctx.fillStyle = '#234047';
        for (let x = 6; x < 105; x += 23) ctx.fillRect(x, 325, 5, 114);
        for (let y = 326; y < 440; y += 27) ctx.fillRect(0, y, 104, 4);
        ctx.fillStyle = '#0A2633';
        ctx.fillRect(-20, 451, 184, 22);
        ctx.fillRect(119, 263, 16, 311);
        ctx.fillStyle = '#3C6767';
        ctx.fillRect(121, 270, 3, 295);
        ctx.restore();
      }
      // Sagging cable, offset heights, warm pools of light instead of a single central disc.
      ctx.strokeStyle = '#0A2633';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(122, 243);
      ctx.quadraticCurveTo(292, 334, 456, 288);
      ctx.moveTo(988, 260);
      ctx.quadraticCurveTo(1094, 315, 1178, 246);
      ctx.stroke();
      for (const [x, y, scale] of [[177, 278, 0.9], [286, 304, 1.0], [400, 301, 0.8], [1033, 286, 0.8], [1125, 286, 0.9]]) {
        this.drawHarborLantern(ctx, x, y, scale, frame);
      }
      // Harbor name board in the left eave, clear of the combat center and HUD.
      ctx.fillStyle = '#102C36';
      ctx.fillRect(157, 359, 35, 115);
      ctx.strokeStyle = '#AB9462';
      ctx.lineWidth = 2;
      ctx.strokeRect(160, 362, 29, 109);
      ctx.fillStyle = '#E8D5A4';
      ctx.font = 'bold 20px serif';
      ctx.textAlign = 'center';
      for (let i = 0; i < 4; i++) ctx.fillText('雨夜港町'[i], 175, 384 + i * 25);
      ctx.restore();

      // 7. Low sea-fog veil, distant rain, and the quay's dark coping stones.
      const mist = ctx.createLinearGradient(0, 477, 0, gy);
      mist.addColorStop(0, 'rgba(102,171,165,0)');
      mist.addColorStop(0.65, 'rgba(102,171,165,0.20)');
      mist.addColorStop(1, 'rgba(22,65,74,0)');
      ctx.fillStyle = mist;
      ctx.fillRect(-140, 477, W + 280, gy - 477);
      this.drawHarborRain(ctx, frame, false);
      ctx.fillStyle = '#102F39';
      ctx.fillRect(-140, gy - 34, W + 280, 34);
      ctx.fillStyle = '#477572';
      ctx.fillRect(-140, gy - 34, W + 280, 5);
      ctx.strokeStyle = '#071E2A';
      ctx.lineWidth = 2;
      for (let x = -110; x < W + 140; x += 78) ctx.strokeRect(x, gy - 28, 77, 27);

      // 8. Wet slate arena: perspective seams, amber pools, teal puddles and expanding rain rings.
      const floor = ctx.createLinearGradient(0, gy, 0, H + 40);
      floor.addColorStop(0, stage.groundTop);
      floor.addColorStop(0.52, '#193D45');
      floor.addColorStop(1, stage.groundBottom);
      ctx.fillStyle = floor;
      ctx.fillRect(-140, gy, W + 280, H - gy + 140);
      ctx.strokeStyle = 'rgba(137,192,182,0.20)';
      ctx.lineWidth = 1.5;
      for (let x = -160; x <= W + 160; x += 110) {
        ctx.beginPath();
        ctx.moveTo(x, gy + 2);
        ctx.lineTo(x + (x - 640) * 0.48, H + 40);
        ctx.stroke();
      }
      for (const y of [gy + 21, gy + 58, gy + 111]) {
        ctx.fillStyle = '#0D2B36';
        ctx.fillRect(-140, y, W + 280, 2);
      }
      for (const lx of [177, 286, 1033, 1125]) {
        const light = ctx.createRadialGradient(lx, gy + 4, 2, lx, gy + 4, 155);
        light.addColorStop(0, 'rgba(240,185,100,0.24)');
        light.addColorStop(1, 'rgba(240,185,100,0)');
        ctx.fillStyle = light;
        ctx.fillRect(lx - 160, gy, 320, H - gy + 70);
        ctx.fillStyle = 'rgba(236,190,112,0.22)';
        for (let j = 0; j < 8; j++) {
          const width = 13 + j * 3 + Math.sin(j * 3 + frame * 0.024) * 6;
          ctx.fillRect(lx - width, gy + 8 + j * 11, width * 2, 1.4);
        }
      }
      for (let i = 0; i < 24; i++) {
        const x = 40 + (i * 167) % 1200;
        const y = gy + 13 + (i * 23) % 104;
        const age = ((frame + i * 13) % 72) / 72;
        ctx.strokeStyle = `rgba(164,219,205,${(1 - age) * 0.28})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(x, y, 3 + age * 22, 1 + age * 4.2, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = '#8EBEB0';
      ctx.fillRect(-140, gy, W + 280, 2);
      ctx.restore();
    }

    drawHarborLantern(ctx, x, y, scale, frame) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.sin(frame * 0.026 + x * 0.01) * 0.045);
      ctx.scale(scale, scale);
      const halo = ctx.createRadialGradient(0, 32, 4, 0, 32, 88);
      halo.addColorStop(0, 'rgba(249,197,111,0.38)');
      halo.addColorStop(0.45, 'rgba(233,161,70,0.12)');
      halo.addColorStop(1, 'rgba(233,161,70,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(-90, -60, 180, 180);
      ctx.strokeStyle = '#082532';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, 12);
      ctx.stroke();
      const paper = ctx.createLinearGradient(-19, 0, 19, 0);
      paper.addColorStop(0, '#B76A36');
      paper.addColorStop(0.40, '#F7CE88');
      paper.addColorStop(0.66, '#FFE4A8');
      paper.addColorStop(1, '#BF7940');
      ctx.fillStyle = paper;
      ctx.beginPath();
      ctx.ellipse(0, 34, 19, 25, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(112,63,34,0.48)';
      ctx.lineWidth = 1;
      for (const ry of [17, 24, 32, 40, 48, 53]) {
        ctx.beginPath();
        ctx.ellipse(0, ry, 17 - Math.abs(34 - ry) * 0.20, 2, 0, 0, Math.PI);
        ctx.stroke();
      }
      ctx.fillStyle = '#15333B';
      ctx.fillRect(-10, 8, 20, 5);
      ctx.fillRect(-10, 56, 20, 5);
      ctx.fillStyle = '#815133';
      ctx.fillRect(-1, 61, 2, 13);
      ctx.restore();
    }

    drawHarborRain(ctx, frame, foreground) {
      ctx.save();
      ctx.lineCap = 'round';
      const count = foreground ? 48 : 112;
      for (let i = 0; i < count; i++) {
        const depth = foreground ? 1.1 + (i % 3) * 0.24 : 0.48 + (i % 5) * 0.12;
        const t = frame * (foreground ? 15 : 11) * depth;
        const x = (((i * 137.37 - t * 0.31) % 1580) + 1580) % 1580 - 150;
        const y = ((i * 73.71 + t) % 860) - 100;
        ctx.strokeStyle = `rgba(179,224,215,${foreground ? 0.16 : 0.12})`;
        ctx.lineWidth = foreground ? 1.3 : 0.8;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - 7 * depth, y + 23 * depth);
        ctx.stroke();
      }
      ctx.restore();
    }

    drawHarborForeground(ctx, frame, camOffset) {
      const W = IB.CONFIG.STAGE_W;
      const gy = IB.CONFIG.GROUND_Y;
      ctx.save();
      ctx.translate(-camOffset * 1.24, 0);
      // Rain-slick mooring bollards and coiled rope at the extreme corners, away from fighters.
      for (const x of [-5, W + 5]) {
        ctx.fillStyle = '#061E2A';
        ctx.fillRect(x - 19, gy + 39, 38, 92);
        ctx.fillRect(x - 27, gy + 34, 54, 14);
        ctx.fillStyle = '#547D76';
        ctx.fillRect(x - 24, gy + 34, 48, 3);
        ctx.strokeStyle = '#9A926D';
        ctx.lineWidth = 3;
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.ellipse(x, gy + 60 + i * 7, 24, 6, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      // A short rigging line under the HUD, echoing the distant ship without obscuring the center.
      ctx.strokeStyle = '#092630';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-90, 137);
      ctx.quadraticCurveTo(36, 196, 163, 155);
      ctx.moveTo(W - 132, 149);
      ctx.quadraticCurveTo(W - 16, 195, W + 90, 135);
      ctx.stroke();
      ctx.restore();
      this.drawHarborRain(ctx, frame, true);
    }

    // Traditional Japanese kumogata woodblock cloud banks + distant cranes
    drawSkyClouds(ctx, stage, frame, camOffset) {
      const W = IB.CONFIG.STAGE_W;
      ctx.save();
      ctx.translate(-camOffset * 0.15, 0);
      const drift = frame * 0.14;
      const isVolcano = stage.id === 'volcano';
      const isBamboo = stage.id === 'bamboo';
      const isSnowfield = stage.id === 'snowfield';

      const cloudFill = isVolcano
        ? 'rgba(72, 66, 64, 0.38)'
        : isSnowfield
        ? 'rgba(242, 250, 255, 0.64)'
        : isBamboo
        ? 'rgba(244, 249, 240, 0.52)'
        : 'rgba(255, 246, 230, 0.56)';
      const cloudShadow = isVolcano
        ? 'rgba(28, 24, 24, 0.32)'
        : isSnowfield
        ? 'rgba(78, 108, 138, 0.28)'
        : isBamboo
        ? 'rgba(84, 108, 92, 0.24)'
        : 'rgba(168, 118, 86, 0.24)';
      const cloudRim = isVolcano
        ? 'rgba(242, 162, 118, 0.24)'
        : isSnowfield
        ? 'rgba(255, 255, 255, 0.78)'
        : 'rgba(255, 252, 242, 0.65)';

      const banks = [
        { x: 60, y: 118, w: 320, h: 30, speed: 0.35 },
        { x: 760, y: 138, w: 380, h: 34, speed: 0.48 },
        { x: 350, y: 215, w: 310, h: 24, speed: 0.28 },
        { x: 1020, y: 98, w: 290, h: 26, speed: 0.52 },
        { x: -120, y: 262, w: 280, h: 22, speed: 0.22 },
      ];

      for (let i = 0; i < banks.length; i++) {
        const b = banks[i];
        const bx = ((b.x + drift * b.speed) % (W + 460)) - 230;
        const by = b.y;
        const bw = b.w;
        const bh = b.h;

        // Sculpted billowing kumogata cloud silhouette
        ctx.beginPath();
        ctx.moveTo(bx + 14, by + bh);
        ctx.quadraticCurveTo(bx - 6, by + bh * 0.55, bx + 22, by + bh * 0.42);
        ctx.quadraticCurveTo(bx + bw * 0.18, by - bh * 0.35, bx + bw * 0.36, by + bh * 0.24);
        ctx.quadraticCurveTo(bx + bw * 0.52, by - bh * 0.48, bx + bw * 0.72, by + bh * 0.18);
        ctx.quadraticCurveTo(bx + bw * 0.88, by - bh * 0.12, bx + bw - 14, by + bh * 0.48);
        ctx.quadraticCurveTo(bx + bw + 8, by + bh * 0.72, bx + bw - 12, by + bh);
        ctx.closePath();

        ctx.fillStyle = cloudFill;
        ctx.fill();

        // Subtle sunlit upper rim
        ctx.strokeStyle = cloudRim;
        ctx.lineWidth = 1.4;
        ctx.stroke();

        // Crisp flat woodblock base shadow bar
        ctx.strokeStyle = cloudShadow;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(bx + 12, by + bh);
        ctx.lineTo(bx + bw - 12, by + bh);
        ctx.stroke();
      }

      // Distant drifting silhouette cranes on Torii stage
      if (stage.id === 'torii') {
        ctx.strokeStyle = 'rgba(42, 32, 28, 0.46)';
        ctx.lineWidth = 2;
        const birds = [
          { x: 250, y: 150, s: 1.0, p: 0 },
          { x: 288, y: 164, s: 0.82, p: 1.4 },
          { x: 318, y: 146, s: 0.72, p: 2.5 },
          { x: 960, y: 178, s: 0.85, p: 0.8 },
          { x: 992, y: 168, s: 0.68, p: 2.1 },
        ];
        for (const bd of birds) {
          const bx = ((bd.x + frame * 0.22) % (W + 160)) - 80;
          const flap = Math.sin(frame * 0.08 + bd.p) * 4 * bd.s;
          ctx.beginPath();
          ctx.moveTo(bx - 12 * bd.s, bd.y + flap);
          ctx.quadraticCurveTo(bx - 5 * bd.s, bd.y - 5 * bd.s, bx, bd.y);
          ctx.quadraticCurveTo(bx + 5 * bd.s, bd.y - 5 * bd.s, bx + 12 * bd.s, bd.y + flap);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // NEW Midground Layer for all 3 stages: adds architectural/natural depth and removes empty sky
    drawStageMidground(ctx, stage, frame, camOffset) {
      const W = IB.CONFIG.STAGE_W;
      const gy = IB.CONFIG.GROUND_Y;
      ctx.save();
      ctx.translate(-camOffset * 0.34, 0);

      if (stage.id === 'torii') {
        // Distant 4-tier hillside wooden Pagoda (Goju-no-to) on left ridge
        const px = 215;
        const baseY = 445;
        ctx.fillStyle = 'rgba(84, 68, 58, 0.62)';
        // Spire (sorin)
        ctx.fillRect(px - 2, baseY - 216, 4, 46);
        for (let t = 0; t < 4; t++) {
          const ty = baseY - 36 - t * 36;
          const rw = 66 - t * 10;
          const bw = rw * 0.56;
          // Story wall
          ctx.fillRect(px - bw * 0.5, ty, bw, 28);
          // Upturned eaves roof
          ctx.beginPath();
          ctx.moveTo(px - rw * 0.65, ty + 4);
          ctx.quadraticCurveTo(px, ty - 14, px + rw * 0.65, ty + 4);
          ctx.lineTo(px + rw * 0.48, ty + 11);
          ctx.lineTo(px - rw * 0.48, ty + 11);
          ctx.closePath();
          ctx.fill();
        }
        // Warm glowing pagoda lantern windows
        ctx.fillStyle = 'rgba(244, 198, 105, 0.48)';
        for (let t = 0; t < 3; t++) {
          ctx.fillRect(px - 3, baseY - 24 - t * 36, 6, 8);
        }

        // Distant hillside autumn maple & cedar grove silhouettes (both flanks)
        const trees = [
          { x: 60, y: 446, w: 34, h: 78, c: 'rgba(116, 44, 34, 0.42)' },
          { x: 112, y: 440, w: 42, h: 92, c: 'rgba(88, 72, 60, 0.48)' },
          { x: 300, y: 454, w: 36, h: 74, c: 'rgba(128, 42, 32, 0.4)' },
          { x: 965, y: 446, w: 44, h: 86, c: 'rgba(118, 42, 34, 0.42)' },
          { x: 1045, y: 432, w: 48, h: 98, c: 'rgba(84, 70, 58, 0.52)' },
          { x: 1140, y: 440, w: 40, h: 84, c: 'rgba(132, 46, 34, 0.44)' },
        ];
        for (const tr of trees) {
          ctx.fillStyle = tr.c;
          ctx.beginPath();
          ctx.moveTo(tr.x, tr.y - tr.h);
          ctx.quadraticCurveTo(tr.x + tr.w, tr.y - tr.h * 0.45, tr.x + tr.w * 0.7, tr.y);
          ctx.lineTo(tr.x - tr.w * 0.7, tr.y);
          ctx.quadraticCurveTo(tr.x - tr.w, tr.y - tr.h * 0.45, tr.x, tr.y - tr.h);
          ctx.closePath();
          ctx.fill();
        }

        // Distant secondary mini-torii on right hill for scenic pilgrimage perspective
        const tx = 1075;
        const ty = 428;
        ctx.fillStyle = 'rgba(156, 44, 34, 0.48)';
        ctx.fillRect(tx - 26, ty - 62, 6, 62);
        ctx.fillRect(tx + 20, ty - 62, 6, 62);
        ctx.fillRect(tx - 38, ty - 64, 76, 8);
        ctx.fillRect(tx - 32, ty - 50, 64, 5);
      } else if (stage.id === 'bamboo') {
        // Distant Moonlight Temple Pavilion silhouette nestled in left mist valley
        const px = 265;
        const py = 445;
        ctx.fillStyle = 'rgba(58, 76, 64, 0.54)';
        ctx.fillRect(px - 68, py - 52, 136, 52);
        // Sweeping curved irimoya roof
        ctx.beginPath();
        ctx.moveTo(px - 104, py - 50);
        ctx.quadraticCurveTo(px, py - 98, px + 104, py - 50);
        ctx.lineTo(px + 86, py - 38);
        ctx.lineTo(px - 86, py - 38);
        ctx.closePath();
        ctx.fill();
        // Warm shoji screen windows
        ctx.fillStyle = 'rgba(248, 224, 156, 0.42)';
        for (let wx = -44; wx <= 36; wx += 24) {
          ctx.fillRect(px + wx, py - 34, 14, 22);
        }

        // Dense mist-veiled mid-distance bamboo grove filling upper-mid sky!
        const midStalks = [
          42, 86, 128, 178, 232, 342, 396, 456, 522, 760, 822, 886, 938, 1002, 1068, 1138, 1210, 1255,
        ];
        for (let i = 0; i < midStalks.length; i++) {
          const sx = midStalks[i];
          const sway = Math.sin(frame * 0.018 + i * 0.9) * 8;
          ctx.strokeStyle = i % 2 === 0 ? 'rgba(62, 84, 68, 0.34)' : 'rgba(84, 106, 88, 0.25)';
          ctx.lineWidth = i % 3 === 0 ? 7 : 4.5;
          ctx.beginPath();
          ctx.moveTo(sx, gy);
          ctx.quadraticCurveTo(sx + sway * 0.45, gy - 260, sx + sway, 15);
          ctx.stroke();

          // Soft mid-distance bamboo canopy sprigs drooping organically across upper sky
          if (i % 3 === 0) {
            ctx.fillStyle = 'rgba(48, 72, 54, 0.24)';
            const ly = 96 + (i % 4) * 34;
            const lx = sx + sway * 0.85;
            const dir = i % 2 === 0 ? 1 : -1;
            ctx.strokeStyle = 'rgba(48, 72, 54, 0.26)';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(lx, ly);
            ctx.quadraticCurveTo(lx + dir * 24, ly + 8, lx + dir * 44, ly + 22);
            ctx.stroke();
            for (let k = 0; k < 4; k++) {
              ctx.save();
              ctx.translate(lx + dir * (12 + k * 9), ly + k * 5);
              ctx.rotate(dir * (0.35 + k * 0.14));
              ctx.beginPath();
              ctx.moveTo(0, 0);
              ctx.quadraticCurveTo(dir * 12, -3.2, dir * 24, 0);
              ctx.quadraticCurveTo(dir * 12, 2.8, 0, 0);
              ctx.closePath();
              ctx.fill();
              ctx.restore();
            }
          }
        }
      } else if (stage.id === 'snowfield') {
        // Frostbound Torii: Snow-draped Mountain Shrine Hall (Haiden) on right ridge + frozen lake shimmer + frosted cedars
        const sx = 985;
        const sy = 442;
        // Shrine stone plinth
        ctx.fillStyle = 'rgba(54, 70, 90, 0.62)';
        ctx.fillRect(sx - 82, sy - 14, 164, 16);
        // Wooden sanctuary walls
        ctx.fillStyle = 'rgba(42, 56, 74, 0.68)';
        ctx.fillRect(sx - 72, sy - 64, 144, 52);
        // Sweeping snow-blanketed gabled irimoya roof
        ctx.beginPath();
        ctx.moveTo(sx - 114, sy - 58);
        ctx.quadraticCurveTo(sx, sy - 114, sx + 114, sy - 58);
        ctx.lineTo(sx + 94, sy - 46);
        ctx.lineTo(sx - 94, sy - 46);
        ctx.closePath();
        ctx.fill();
        // Thick cel-white snow blanket crowning roof eaves
        ctx.fillStyle = 'rgba(244, 250, 255, 0.85)';
        ctx.beginPath();
        ctx.moveTo(sx - 112, sy - 60);
        ctx.quadraticCurveTo(sx, sy - 116, sx + 112, sy - 60);
        ctx.quadraticCurveTo(sx, sy - 92, sx - 112, sy - 60);
        ctx.closePath();
        ctx.fill();
        // Warm golden shoji sanctuary windows glowing against winter twilight
        ctx.fillStyle = 'rgba(255, 222, 140, 0.68)';
        for (let wx = -46; wx <= 34; wx += 26) {
          ctx.fillRect(sx + wx, sy - 44, 16, 24);
        }

        // Distant snow-covered mountain cedar forest along left & right valleys
        const cedars = [
          { x: 75, y: 460, w: 32, h: 120 },
          { x: 140, y: 454, w: 38, h: 146 },
          { x: 215, y: 462, w: 34, h: 128 },
          { x: 295, y: 468, w: 30, h: 112 },
          { x: 385, y: 472, w: 28, h: 98 },
          { x: 830, y: 466, w: 32, h: 114 },
          { x: 1135, y: 456, w: 36, h: 138 },
          { x: 1215, y: 458, w: 34, h: 126 },
        ];
        for (const cd of cedars) {
          ctx.fillStyle = 'rgba(42, 60, 82, 0.56)';
          ctx.beginPath();
          ctx.moveTo(cd.x, cd.y - cd.h);
          ctx.lineTo(cd.x + cd.w, cd.y);
          ctx.lineTo(cd.x - cd.w, cd.y);
          ctx.closePath();
          ctx.fill();
          // Layered snow tiers on cedar boughs
          ctx.fillStyle = 'rgba(238, 248, 255, 0.68)';
          for (let tier = 0; tier < 3; tier++) {
            const ty = cd.y - cd.h + tier * (cd.h * 0.28);
            const tw = cd.w * (0.34 + tier * 0.22);
            ctx.beginPath();
            ctx.moveTo(cd.x, ty);
            ctx.lineTo(cd.x + tw, ty + cd.h * 0.22);
            ctx.quadraticCurveTo(cd.x, ty + cd.h * 0.14, cd.x - tw, ty + cd.h * 0.22);
            ctx.closePath();
            ctx.fill();
          }
        }

        // Subtle icy-silver frozen lake reflection ribbon in valley floor
        ctx.fillStyle = 'rgba(220, 240, 255, 0.32)';
        ctx.fillRect(360, 444, 460, 14);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.fillRect(540 + Math.sin(frame * 0.03) * 8, 447, 130, 5);
      } else {
        // Ash & Snow Shrine: Towering volcanic caldera peak with snow streaks, lava vein & rising ash plume
        const vx = W * 0.5 + 35;
        const vTop = 188;

        // Drifting dark volcanic ash plume rising into upper sky
        ctx.save();
        for (let i = 0; i < 6; i++) {
          const px = vx + i * 36 + Math.sin(frame * 0.015 + i) * 14;
          const py = vTop - 22 - i * 26;
          ctx.fillStyle = `rgba(48, 44, 44, ${0.22 - i * 0.025})`;
          ctx.beginPath();
          ctx.ellipse(px, py, 56 + i * 16, 22 + i * 5, -0.15, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // Main caldera cone silhouette
        const vGrad = ctx.createLinearGradient(vx, vTop, vx, gy);
        vGrad.addColorStop(0, '#3C3636');
        vGrad.addColorStop(0.65, '#4F4946');
        vGrad.addColorStop(1, '#78716C');
        ctx.fillStyle = vGrad;
        ctx.beginPath();
        ctx.moveTo(vx - 380, gy);
        ctx.quadraticCurveTo(vx - 140, 320, vx - 56, vTop);
        ctx.lineTo(vx + 48, vTop + 6);
        ctx.quadraticCurveTo(vx + 150, 325, vx + 410, gy);
        ctx.closePath();
        ctx.fill();

        // Snow streaks clinging to volcano slopes
        ctx.fillStyle = 'rgba(242, 238, 230, 0.55)';
        ctx.beginPath();
        ctx.moveTo(vx - 54, vTop + 2);
        ctx.lineTo(vx - 135, 315);
        ctx.lineTo(vx - 88, 295);
        ctx.lineTo(vx - 46, 338);
        ctx.lineTo(vx - 18, 255);
        ctx.lineTo(vx + 22, 324);
        ctx.lineTo(vx + 56, 286);
        ctx.lineTo(vx + 128, 322);
        ctx.lineTo(vx + 46, vTop + 8);
        ctx.closePath();
        ctx.fill();

        // Subtle glowing crimson magma vein pulsing inside caldera notch
        const lavaPulse = 0.55 + Math.sin(frame * 0.06) * 0.25;
        ctx.strokeStyle = `rgba(232, 74, 34, ${lavaPulse})`;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(vx - 8, vTop + 10);
        ctx.lineTo(vx + 6, vTop + 62);
        ctx.lineTo(vx - 12, vTop + 115);
        ctx.stroke();

        // Snow-dusted ancient shrine cedars lining the distant ridge
        for (const cx of [120, 210, 310, 995, 1085, 1175]) {
          ctx.fillStyle = 'rgba(42, 40, 38, 0.55)';
          ctx.beginPath();
          ctx.moveTo(cx, 355);
          ctx.lineTo(cx + 34, 468);
          ctx.lineTo(cx - 34, 468);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = 'rgba(242, 238, 228, 0.45)';
          ctx.beginPath();
          ctx.moveTo(cx, 355);
          ctx.lineTo(cx + 16, 396);
          ctx.lineTo(cx - 16, 396);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.restore();
    }

    drawStageForeground(ctx, stage, frame, camOffset) {
      const W = IB.CONFIG.STAGE_W;
      const H = IB.CONFIG.STAGE_H;
      const gy = IB.CONFIG.GROUND_Y;
      const sway = Math.sin(frame * 0.025) * 6;

      if (stage.id === 'harbor') {
        this.drawHarborForeground(ctx, frame, camOffset);
        return;
      }

      ctx.save();
      ctx.translate(-camOffset * 1.24, 0);

      if (stage.id === 'torii') {
        // Gnarled dark ink maple boughs framing sides cleanly below HUD labels
        ctx.strokeStyle = '#181311';
        ctx.lineCap = 'round';
        ctx.lineWidth = 12;
        ctx.beginPath();
        ctx.moveTo(-70, 146);
        ctx.quadraticCurveTo(80, 174 + sway * 0.3, 225, 212 + sway * 0.5);
        ctx.moveTo(68, 168);
        ctx.quadraticCurveTo(140, 142, 204, 158 + sway * 0.4);
        ctx.stroke();

        ctx.lineWidth = 11;
        ctx.beginPath();
        ctx.moveTo(W + 70, 150);
        ctx.quadraticCurveTo(W - 92, 180 - sway * 0.3, W - 235, 218 - sway * 0.5);
        ctx.moveTo(W - 82, 174);
        ctx.quadraticCurveTo(W - 150, 146, W - 214, 166 - sway * 0.4);
        ctx.stroke();

        // Detailed multi-lobe autumn maple leaf sprays (no plain circles!)
        const mapleSprays = [
          { x: 26, y: 162, s: 1.25, c: '#6E1512' },
          { x: 76, y: 174, s: 1.1, c: '#9B1E18' },
          { x: 132, y: 192, s: 0.95, c: '#C82820' },
          { x: 186, y: 206, s: 0.8, c: '#DE5824' },
          { x: 162, y: 156, s: 0.85, c: '#261816' },
          { x: 196, y: 162, s: 0.72, c: '#E0882C' },
          { x: W - 26, y: 168, s: 1.28, c: '#6E1512' },
          { x: W - 82, y: 180, s: 1.12, c: '#9B1E18' },
          { x: W - 140, y: 196, s: 0.96, c: '#C82820' },
          { x: W - 196, y: 212, s: 0.8, c: '#DE5824' },
          { x: W - 168, y: 162, s: 0.84, c: '#261816' },
          { x: W - 204, y: 168, s: 0.7, c: '#E0882C' },
        ];
        for (let i = 0; i < mapleSprays.length; i++) {
          const sp = mapleSprays[i];
          const sx = sp.x + sway * (i < 6 ? 0.35 : -0.35);
          const sy = sp.y + sway * 0.18;
          for (let k = 0; k < 5; k++) {
            const ang = (k / 5) * Math.PI * 2 + i * 0.7;
            const ox = Math.cos(ang) * 16 * sp.s;
            const oy = Math.sin(ang) * 11 * sp.s;
            this.drawMapleLeafShape(ctx, sx + ox, sy + oy, 18 * sp.s, ang + sway * 0.012, sp.c);
          }
        }

        // Near-camera dark lacquered bridge corner posts with brass giboshi caps
        ctx.fillStyle = '#14110F';
        ctx.fillRect(-36, gy + 16, 56, H - gy + 24);
        ctx.fillRect(W - 20, gy + 16, 56, H - gy + 24);
        const brassGrad = ctx.createLinearGradient(0, gy + 8, 0, gy + 24);
        brassGrad.addColorStop(0, '#F4D58D');
        brassGrad.addColorStop(1, '#9E7024');
        ctx.fillStyle = brassGrad;
        ctx.fillRect(-40, gy + 12, 64, 10);
        ctx.fillRect(W - 24, gy + 12, 64, 10);
      } else if (stage.id === 'bamboo') {
        // Curved temple eave silhouettes with tile rib accents below HUD
        ctx.fillStyle = '#141C16';
        ctx.beginPath();
        ctx.moveTo(-64, 126);
        ctx.quadraticCurveTo(88, 144, 224, 166);
        ctx.lineTo(208, 180);
        ctx.quadraticCurveTo(78, 164, -64, 158);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(215, 236, 212, 0.22)';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = '#141C16';
        ctx.beginPath();
        ctx.moveTo(W + 64, 126);
        ctx.quadraticCurveTo(W - 88, 144, W - 224, 166);
        ctx.lineTo(W - 208, 180);
        ctx.quadraticCurveTo(W - 78, 164, W + 64, 158);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(215, 236, 212, 0.22)';
        ctx.stroke();

        // Foreground extreme-edge shaded bamboo stalks
        const fgStalks = [-12, 24, W - 24, W + 12];
        for (let i = 0; i < fgStalks.length; i++) {
          const sx = fgStalks[i];
          ctx.strokeStyle = '#121913';
          ctx.lineWidth = i === 0 || i === 3 ? 22 : 13;
          ctx.beginPath();
          ctx.moveTo(sx, H + 30);
          ctx.quadraticCurveTo(sx + sway * 0.55, H * 0.5, sx + sway, 40);
          ctx.stroke();
          // Moonlight rim on inner edge of bamboo stalk
          ctx.strokeStyle = 'rgba(216, 238, 214, 0.22)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(sx + (i < 2 ? 6 : -6), H + 20);
          ctx.quadraticCurveTo(sx + (i < 2 ? 6 : -6) + sway * 0.55, H * 0.5, sx + (i < 2 ? 6 : -6) + sway, 48);
          ctx.stroke();
        }

        // Graceful slender lanceolate bamboo leaf sprays (sharp pointed tips!)
        const leafAnchors = [
          { x: 30, y: 192, dir: 1 },
          { x: 46, y: 264, dir: 1 },
          { x: 24, y: 344, dir: 1 },
          { x: W - 30, y: 198, dir: -1 },
          { x: W - 46, y: 270, dir: -1 },
          { x: W - 24, y: 350, dir: -1 },
        ];
        for (const la of leafAnchors) {
          for (let k = -2; k <= 2; k++) {
            const ang = la.dir * (0.28 + k * 0.22) + sway * 0.012;
            const len = 62 - Math.abs(k) * 8;
            ctx.save();
            ctx.translate(la.x + sway * 0.45, la.y);
            ctx.rotate(ang);
            ctx.fillStyle = k % 2 === 0 ? '#18241A' : '#243828';
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.quadraticCurveTo(la.dir * len * 0.45, -6.5, la.dir * len, 0);
            ctx.quadraticCurveTo(la.dir * len * 0.45, 5.5, 0, 0);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          }
        }
      } else if (stage.id === 'snowfield') {
        // Frostbound Torii: Snow-laden dark indigo boughs + striking Edo winter crimson camellia (tsubaki) blossoms!
        ctx.strokeStyle = '#141B24';
        ctx.lineCap = 'round';
        ctx.lineWidth = 11;
        ctx.beginPath();
        ctx.moveTo(-70, 148);
        ctx.quadraticCurveTo(68, 174 + sway * 0.25, 222, 200 + sway * 0.4);
        ctx.moveTo(62, 170);
        ctx.quadraticCurveTo(126, 146, 194, 158 + sway * 0.3);
        ctx.moveTo(W + 70, 148);
        ctx.quadraticCurveTo(W - 68, 174 - sway * 0.25, W - 222, 200 - sway * 0.4);
        ctx.moveTo(W - 62, 170);
        ctx.quadraticCurveTo(W - 126, 146, W - 194, 158 - sway * 0.3);
        ctx.stroke();

        // Crisp white snow drifts hugging upper rim of branches
        ctx.strokeStyle = '#F2F9FF';
        ctx.lineWidth = 6.5;
        ctx.beginPath();
        ctx.moveTo(-64, 143);
        ctx.quadraticCurveTo(68, 168 + sway * 0.25, 214, 195 + sway * 0.4);
        ctx.moveTo(W + 64, 143);
        ctx.quadraticCurveTo(W - 68, 168 - sway * 0.25, W - 214, 195 - sway * 0.4);
        ctx.stroke();

        // Dark glossy winter camellia leaves + vibrant vermilion winter tsubaki blossoms with gold centers
        const drawCamellia = (cx, cy, sc) => {
          // Glossy dark leaves
          ctx.fillStyle = '#182C26';
          for (const ang of [-0.6, 0.5, 2.5]) {
            ctx.save();
            ctx.translate(cx, cy);
            ctx.rotate(ang);
            ctx.beginPath();
            ctx.ellipse(14 * sc, 0, 12 * sc, 5.5 * sc, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
          // 5-petal crimson winter blossom
          ctx.fillStyle = '#C82820';
          ctx.strokeStyle = '#141210';
          ctx.lineWidth = 1.6;
          for (let p = 0; p < 5; p++) {
            const a = (p / 5) * Math.PI * 2;
            ctx.beginPath();
            ctx.arc(cx + Math.cos(a) * 7 * sc, cy + Math.sin(a) * 7 * sc, 7.5 * sc, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
          ctx.fillStyle = '#F5CF6B';
          ctx.beginPath();
          ctx.arc(cx, cy, 4.2 * sc, 0, Math.PI * 2);
          ctx.fill();
        };

        const blooms = [
          { x: 42 + sway * 0.2, y: 168, s: 1.05 },
          { x: 138 + sway * 0.32, y: 186, s: 0.88 },
          { x: 172 + sway * 0.3, y: 156, s: 0.78 },
          { x: W - 42 - sway * 0.2, y: 168, s: 1.05 },
          { x: W - 138 - sway * 0.32, y: 186, s: 0.88 },
          { x: W - 172 - sway * 0.3, y: 156, s: 0.78 },
        ];
        for (const bl of blooms) {
          drawCamellia(bl.x, bl.y, bl.s);
        }

        // Foreground snow-draped shrine boulders in extreme bottom corners
        const drawSnowRock = (rx, flip) => {
          ctx.save();
          ctx.translate(rx, gy + 28);
          ctx.scale(flip, 1);
          ctx.fillStyle = '#18212C';
          ctx.beginPath();
          ctx.moveTo(-70, 90);
          ctx.lineTo(-34, -4);
          ctx.lineTo(28, 6);
          ctx.lineTo(66, 36);
          ctx.lineTo(95, 90);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#EAF5FD';
          ctx.beginPath();
          ctx.moveTo(-34, -4);
          ctx.quadraticCurveTo(0, -14, 28, 6);
          ctx.quadraticCurveTo(4, 10, -28, 10);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        };
        drawSnowRock(10, 1);
        drawSnowRock(W - 10, -1);
      } else {
        // Ash & Snow Shrine: gnarled snow-draped ukiyo-e pine boughs (matsu) & faceted basalt rocks
        ctx.strokeStyle = '#151312';
        ctx.lineCap = 'round';
        ctx.lineWidth = 12;
        ctx.beginPath();
        ctx.moveTo(-72, 150);
        ctx.quadraticCurveTo(64, 168 + sway * 0.25, 214, 190 + sway * 0.4);
        ctx.moveTo(58, 166);
        ctx.quadraticCurveTo(118, 146, 178, 152 + sway * 0.3);
        ctx.moveTo(W + 72, 150);
        ctx.quadraticCurveTo(W - 64, 168 - sway * 0.25, W - 214, 190 - sway * 0.4);
        ctx.moveTo(W - 58, 166);
        ctx.quadraticCurveTo(W - 118, 146, W - 178, 152 - sway * 0.3);
        ctx.stroke();

        // Scalloped woodblock pine-needle fans with crisp irregular snow caps
        const drawPineCluster = (cx, cy, scale) => {
          const offsets = [
            { dx: -28, dy: 4, r: 22 },
            { dx: -6, dy: -6, r: 26 },
            { dx: 18, dy: -2, r: 24 },
            { dx: 36, dy: 6, r: 18 },
          ];
          ctx.fillStyle = '#171C19';
          for (const o of offsets) {
            ctx.beginPath();
            ctx.arc(cx + o.dx * scale, cy + o.dy * scale, o.r * scale, Math.PI * 0.92, Math.PI * 2.08);
            ctx.lineTo(cx + o.dx * scale, cy + (o.dy + 9) * scale);
            ctx.closePath();
            ctx.fill();
          }
          // Pine needle spikes radiating along bottom
          ctx.strokeStyle = '#141916';
          ctx.lineWidth = 2.2;
          for (let n = -36; n <= 38; n += 10) {
            ctx.beginPath();
            ctx.moveTo(cx + n * scale, cy + 4 * scale);
            ctx.lineTo(cx + (n + (n % 20 === 0 ? -4 : 4)) * scale, cy + 16 * scale);
            ctx.stroke();
          }
          // Irregular cel-shaded snow drift resting along upper crown
          ctx.fillStyle = '#F3EFE6';
          for (const o of offsets) {
            ctx.beginPath();
            ctx.arc(cx + o.dx * scale, cy + (o.dy - 3) * scale, o.r * 0.78 * scale, Math.PI * 1.05, Math.PI * 1.95);
            ctx.closePath();
            ctx.fill();
          }
        };
        drawPineCluster(46 + sway * 0.25, 162, 1.12);
        drawPineCluster(152 + sway * 0.35, 182, 0.88);
        drawPineCluster(146 + sway * 0.3, 146, 0.72);
        drawPineCluster(W - 46 - sway * 0.25, 162, 1.12);
        drawPineCluster(W - 152 - sway * 0.35, 182, 0.88);
        drawPineCluster(W - 146 - sway * 0.3, 146, 0.72);

        // Faceted foreground basalt rock outcrops with ember rim light
        ctx.fillStyle = '#111010';
        ctx.beginPath();
        ctx.moveTo(-80, H + 40);
        ctx.lineTo(-40, gy + 22);
        ctx.lineTo(18, gy + 30);
        ctx.lineTo(54, gy + 48);
        ctx.lineTo(98, H + 40);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(232, 118, 62, 0.28)';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = '#111010';
        ctx.beginPath();
        ctx.moveTo(W + 80, H + 40);
        ctx.lineTo(W + 40, gy + 22);
        ctx.lineTo(W - 18, gy + 30);
        ctx.lineTo(W - 54, gy + 48);
        ctx.lineTo(W - 98, H + 40);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // Subtle dark ink-wash bottom vignette
      const rim = ctx.createLinearGradient(0, H - 56, 0, H + 20);
      rim.addColorStop(0, 'rgba(14, 12, 10, 0)');
      rim.addColorStop(1, 'rgba(14, 12, 10, 0.56)');
      ctx.fillStyle = rim;
      ctx.fillRect(-160, H - 56, W + 320, 80);

      ctx.restore();
    }

    // Helper: 5-lobe Japanese autumn maple leaf shape
    drawMapleLeafShape(ctx, x, y, r, rot, color) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.24, -r * 0.34);
      ctx.lineTo(r * 0.85, -r * 0.42);
      ctx.lineTo(r * 0.42, 0.05 * r);
      ctx.lineTo(r * 0.68, r * 0.56);
      ctx.lineTo(0, r * 0.34);
      ctx.lineTo(-r * 0.68, r * 0.56);
      ctx.lineTo(-r * 0.42, 0.05 * r);
      ctx.lineTo(-r * 0.85, -r * 0.42);
      ctx.lineTo(-r * 0.24, -r * 0.34);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    drawToriiLandmark(ctx, cx, gy, frame) {
      // Cel-shaded Vermilion Torii Gate with woodblock shadow tiers, shimenawa & glowing chochin lanterns
      const pGrad = ctx.createLinearGradient(cx - 175, 0, cx - 147, 0);
      pGrad.addColorStop(0, '#D43628');
      pGrad.addColorStop(0.62, '#B8261E');
      pGrad.addColorStop(1, '#7D1712');

      ctx.strokeStyle = '#141210';
      ctx.lineWidth = 3.5;

      // Left & right pillars with cel shadow
      for (const px of [cx - 175, cx + 147]) {
        ctx.fillStyle = '#B8261E';
        ctx.fillRect(px, gy - 340, 28, 340);
        // Lit highlight band
        ctx.fillStyle = '#DF4B38';
        ctx.fillRect(px + 2, gy - 338, 7, 336);
        // Shadow side band
        ctx.fillStyle = '#7C1712';
        ctx.fillRect(px + 19, gy - 338, 8, 336);
        ctx.strokeRect(px, gy - 340, 28, 340);
      }

      // Stone-wrapped dark bases
      ctx.fillStyle = '#1C1917';
      ctx.fillRect(cx - 183, gy - 46, 44, 46);
      ctx.fillRect(cx + 139, gy - 46, 44, 46);
      ctx.fillStyle = '#36302B';
      ctx.fillRect(cx - 183, gy - 46, 12, 46);
      ctx.fillRect(cx + 139, gy - 46, 12, 46);

      // Lower lintel (nuki) with underside cel-shadow
      ctx.fillStyle = '#B8261E';
      ctx.fillRect(cx - 228, gy - 285, 456, 22);
      ctx.fillStyle = '#7A1611';
      ctx.fillRect(cx - 228, gy - 270, 456, 7);
      ctx.strokeRect(cx - 228, gy - 285, 456, 22);

      // Hanging sacred braided shimenawa rope + white shide zigzags under nuki
      const ropeSway = Math.sin(frame * 0.032) * 3;
      ctx.strokeStyle = '#C9963B';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(cx - 148, gy - 263);
      ctx.quadraticCurveTo(cx, gy - 238 + ropeSway, cx + 148, gy - 263);
      ctx.stroke();
      ctx.strokeStyle = '#141210';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      for (let i = 1; i <= 5; i++) {
        const t = i / 6;
        const sx = cx - 148 + 296 * t;
        const sy = gy - 263 + 4 * t * (1 - t) * (25 + ropeSway);
        ctx.fillStyle = '#F6F0E4';
        ctx.fillRect(sx - 4, sy, 8, 18);
        ctx.strokeRect(sx - 4, sy, 8, 18);
      }

      // Curved top lintel (kasagi) with top highlight & shadow
      ctx.fillStyle = '#C42B22';
      ctx.strokeStyle = '#141210';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(cx - 268, gy - 355);
      ctx.quadraticCurveTo(cx, gy - 322, cx + 268, gy - 355);
      ctx.lineTo(cx + 254, gy - 324);
      ctx.quadraticCurveTo(cx, gy - 299, cx - 254, gy - 324);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Top dark lacquer cap with warm sunset rim highlight
      ctx.fillStyle = '#1A1715';
      ctx.beginPath();
      ctx.moveTo(cx - 274, gy - 365);
      ctx.quadraticCurveTo(cx, gy - 332, cx + 274, gy - 365);
      ctx.lineTo(cx + 268, gy - 352);
      ctx.quadraticCurveTo(cx, gy - 321, cx - 268, gy - 352);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 224, 168, 0.36)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(cx - 266, gy - 364);
      ctx.quadraticCurveTo(cx, gy - 333, cx + 266, gy - 364);
      ctx.stroke();

      // Center gilded plaque
      ctx.fillStyle = '#1A1715';
      ctx.fillRect(cx - 21, gy - 326, 42, 56);
      ctx.strokeStyle = '#C9963B';
      ctx.lineWidth = 2;
      ctx.strokeRect(cx - 18, gy - 323, 36, 50);
      ctx.fillStyle = '#F2C96B';
      ctx.font = 'bold 26px serif';
      ctx.textAlign = 'center';
      ctx.fillText('墨', cx, gy - 289);

      // Bridge railings & warm glowing chochin lanterns
      ctx.fillStyle = '#4A2C22';
      ctx.fillRect(40, gy - 68, 1200, 10);
      ctx.fillStyle = '#2B1913';
      ctx.fillRect(40, gy - 62, 1200, 4);
      const posts = [140, 320, 960, 1140];
      for (const px of posts) {
        ctx.fillStyle = '#3B231B';
        ctx.fillRect(px - 8, gy - 84, 16, 84);
        ctx.fillStyle = '#C9963B';
        ctx.fillRect(px - 9, gy - 88, 18, 6);
        const sway = Math.sin(frame * 0.04 + px) * 5;
        const lx = px + sway;
        const ly = gy - 130;
        // Soft warm lantern light halo
        const lGlow = ctx.createRadialGradient(lx, ly, 4, lx, ly, 44);
        lGlow.addColorStop(0, 'rgba(255, 214, 120, 0.45)');
        lGlow.addColorStop(1, 'rgba(255, 180, 70, 0)');
        ctx.fillStyle = lGlow;
        ctx.beginPath();
        ctx.arc(lx, ly, 44, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(px, gy - 88);
        ctx.lineTo(lx, gy - 114);
        ctx.stroke();

        const lanGrad = ctx.createRadialGradient(lx - 3, ly - 3, 2, lx, ly, 18);
        lanGrad.addColorStop(0, '#FFF2C2');
        lanGrad.addColorStop(0.65, '#F3C15A');
        lanGrad.addColorStop(1, '#C96A2A');
        ctx.fillStyle = lanGrad;
        ctx.beginPath();
        ctx.ellipse(lx, ly, 13, 18, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Horizontal paper lantern ribs
        ctx.strokeStyle = 'rgba(20, 18, 16, 0.35)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(lx - 11, ly - 6);
        ctx.lineTo(lx + 11, ly - 6);
        ctx.moveTo(lx - 12, ly + 4);
        ctx.lineTo(lx + 12, ly + 4);
        ctx.stroke();
      }
    }

    drawBambooLandmark(ctx, W, gy, frame) {
      // Low tiled temple courtyard garden wall in the back
      ctx.fillStyle = '#363C34';
      ctx.fillRect(60, gy - 66, W - 120, 66);
      ctx.fillStyle = '#222822';
      ctx.fillRect(54, gy - 76, W - 108, 12);
      ctx.strokeStyle = 'rgba(220, 236, 216, 0.2)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(56, gy - 75);
      ctx.lineTo(W - 56, gy - 75);
      ctx.stroke();

      // Cel-shaded bamboo stalks with moonlight highlight side + delicate lanceolate leaf clusters
      const stalks = [92, 152, 218, 308, 962, 1038, 1112, 1188];
      for (let i = 0; i < stalks.length; i++) {
        const bx = stalks[i];
        const sway = Math.sin(frame * 0.024 + i * 1.3) * 11;
        const w = i % 2 === 0 ? 12 : 8.5;

        ctx.strokeStyle = i % 2 === 0 ? '#243528' : '#1B281E';
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(bx, gy);
        ctx.quadraticCurveTo(bx + sway * 0.5, gy - 260, bx + sway, 32);
        ctx.stroke();

        // Moonlight rim highlight on stalk side facing center moon
        const rimDir = bx < W * 0.5 ? 1 : -1;
        ctx.strokeStyle = 'rgba(218, 240, 214, 0.34)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(bx + rimDir * (w * 0.32), gy);
        ctx.quadraticCurveTo(
          bx + rimDir * (w * 0.32) + sway * 0.5,
          gy - 260,
          bx + rimDir * (w * 0.32) + sway,
          36
        );
        ctx.stroke();

        // Crisp pale bamboo nodes
        ctx.strokeStyle = '#D5DFCE';
        ctx.lineWidth = 2.2;
        for (let y = gy - 75; y > 76; y -= 82) {
          const t = (gy - y) / (gy - 32);
          const nx = bx + sway * t;
          ctx.beginPath();
          ctx.moveTo(nx - w * 0.55, y);
          ctx.lineTo(nx + w * 0.55, y);
          ctx.stroke();
        }
      }

      // Detailed stone garden lantern (Toro) in center-back with flickering candlelight glow
      const lx = W * 0.5;
      const flicker = 0.85 + Math.sin(frame * 0.16) * 0.15;
      const tGlow = ctx.createRadialGradient(lx, gy - 158, 6, lx, gy - 158, 74 * flicker);
      tGlow.addColorStop(0, 'rgba(255, 224, 134, 0.55)');
      tGlow.addColorStop(1, 'rgba(255, 210, 110, 0)');
      ctx.fillStyle = tGlow;
      ctx.beginPath();
      ctx.arc(lx, gy - 158, 74 * flicker, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#141210';
      ctx.lineWidth = 2.4;
      ctx.fillStyle = '#53544C';
      ctx.fillRect(lx - 15, gy - 145, 30, 145);
      ctx.fillStyle = '#383933';
      ctx.fillRect(lx + 4, gy - 145, 11, 145);
      ctx.strokeRect(lx - 15, gy - 145, 30, 145);

      ctx.fillStyle = '#4B4C45';
      ctx.fillRect(lx - 34, gy - 176, 68, 32);
      ctx.strokeRect(lx - 34, gy - 176, 68, 32);

      // Glowing lantern firebox
      ctx.fillStyle = '#FDE39B';
      ctx.fillRect(lx - 14, gy - 169, 28, 18);
      ctx.fillStyle = '#FFF9E0';
      ctx.fillRect(lx - 7, gy - 165, 14, 10);

      // Curved stone kasa roof with moonlight highlight
      ctx.fillStyle = '#2F322D';
      ctx.beginPath();
      ctx.moveTo(lx - 52, gy - 175);
      ctx.quadraticCurveTo(lx - 18, gy - 190, lx, gy - 216);
      ctx.quadraticCurveTo(lx + 18, gy - 190, lx + 52, gy - 175);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    drawVolcanoLandmark(ctx, W, gy, frame) {
      // Twin cel-shaded obsidian shrine pillars + braided shimenawa + flickering iron fire braziers
      const leftX = 355;
      const rightX = 925;
      ctx.strokeStyle = '#111010';
      ctx.lineWidth = 3;

      for (const px of [leftX, rightX]) {
        ctx.fillStyle = '#22201E';
        ctx.fillRect(px - 20, gy - 274, 40, 274);
        // Warm fire-lit inner facet
        ctx.fillStyle = '#3C322D';
        ctx.fillRect(px < W * 0.5 ? px + 8 : px - 18, gy - 272, 10, 270);
        ctx.strokeRect(px - 20, gy - 274, 40, 274);
        // Thick snow cap with shadow underside
        ctx.fillStyle = '#F2EFE6';
        ctx.fillRect(px - 26, gy - 282, 52, 13);
        ctx.fillStyle = '#C4CDD2';
        ctx.fillRect(px - 26, gy - 272, 52, 4);
        ctx.strokeRect(px - 26, gy - 282, 52, 13);
      }

      // Shimenawa braided rope & wind-fluttered paper shide
      const ropeWave = Math.sin(frame * 0.045) * 4;
      ctx.strokeStyle = '#C9963B';
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(leftX, gy - 235);
      ctx.quadraticCurveTo(W * 0.5, gy - 182 + ropeWave, rightX, gy - 235);
      ctx.stroke();
      ctx.strokeStyle = '#141210';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      for (let i = 1; i <= 5; i++) {
        const t = i / 6;
        const sx = leftX + (rightX - leftX) * t;
        const sy = gy - 235 + 4 * t * (1 - t) * (27 + ropeWave * 0.5);
        const flutter = Math.sin(frame * 0.09 + i) * 3;
        ctx.fillStyle = '#F4EFE4';
        ctx.beginPath();
        ctx.moveTo(sx - 5, sy);
        ctx.lineTo(sx + 5, sy);
        ctx.lineTo(sx + 5 + flutter, sy + 27);
        ctx.lineTo(sx - 5 + flutter, sy + 27);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // Twin flickering iron shrine braziers (kagaribi) flanking the duel
      const braziers = [235, 1045];
      for (let b = 0; b < braziers.length; b++) {
        const bx = braziers[b];
        const flick = Math.sin(frame * 0.22 + b * 2.1) * 5;
        // Fire glow halo
        const fGlow = ctx.createRadialGradient(bx, gy - 104, 6, bx, gy - 104, 82);
        fGlow.addColorStop(0, 'rgba(255, 152, 56, 0.52)');
        fGlow.addColorStop(0.55, 'rgba(218, 68, 28, 0.2)');
        fGlow.addColorStop(1, 'rgba(218, 68, 28, 0)');
        ctx.fillStyle = fGlow;
        ctx.beginPath();
        ctx.arc(bx, gy - 104, 82, 0, Math.PI * 2);
        ctx.fill();

        // Iron tripod stand & bowl
        ctx.fillStyle = '#181615';
        ctx.fillRect(bx - 6, gy - 84, 12, 84);
        ctx.beginPath();
        ctx.moveTo(bx - 24, gy - 98);
        ctx.lineTo(bx + 24, gy - 98);
        ctx.lineTo(bx + 15, gy - 80);
        ctx.lineTo(bx - 15, gy - 80);
        ctx.closePath();
        ctx.fill();

        // Cel-shaded flickering flame tongues
        ctx.fillStyle = '#D93B1E';
        ctx.beginPath();
        ctx.moveTo(bx - 18, gy - 98);
        ctx.quadraticCurveTo(bx - 12, gy - 134 + flick, bx + flick * 0.4, gy - 144 - Math.abs(flick));
        ctx.quadraticCurveTo(bx + 14, gy - 128 - flick * 0.5, bx + 18, gy - 98);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#F4B844';
        ctx.beginPath();
        ctx.moveTo(bx - 10, gy - 98);
        ctx.quadraticCurveTo(bx - 4, gy - 120 + flick * 0.6, bx + flick * 0.25, gy - 128);
        ctx.quadraticCurveTo(bx + 8, gy - 116, bx + 10, gy - 98);
        ctx.closePath();
        ctx.fill();
      }
    }

    drawSnowfieldLandmark(ctx, W, gy, frame) {
      const cx = W * 0.5;
      // Soft rolling winter snowbanks spanning shrine horizon
      ctx.fillStyle = '#DCEBF6';
      ctx.beginPath();
      ctx.moveTo(-140, gy);
      ctx.quadraticCurveTo(220, gy - 36, 480, gy - 18);
      ctx.quadraticCurveTo(640, gy - 26, 820, gy - 16);
      ctx.quadraticCurveTo(1080, gy - 38, W + 140, gy);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(42, 62, 86, 0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Central Snow-Capped Vermilion Shrine Torii (inspired by Hiroshige winter woodblocks)
      const colW = 26;
      const span = 210;
      const topY = gy - 284;

      // Stone pedestal bases (kamebara) + snow collars
      ctx.fillStyle = '#252E38';
      ctx.fillRect(cx - span * 0.5 - 10, gy - 34, colW + 20, 34);
      ctx.fillRect(cx + span * 0.5 - colW - 10, gy - 34, colW + 20, 34);

      // Weathered vermilion pillars with cel shading
      const pGrad = ctx.createLinearGradient(cx - span * 0.5, 0, cx - span * 0.5 + colW, 0);
      pGrad.addColorStop(0, '#7E1D18');
      pGrad.addColorStop(0.55, '#B62D24');
      pGrad.addColorStop(1, '#D14536');
      ctx.fillStyle = pGrad;
      ctx.strokeStyle = '#141210';
      ctx.lineWidth = 3;
      ctx.fillRect(cx - span * 0.5, topY + 26, colW, gy - topY - 58);
      ctx.strokeRect(cx - span * 0.5, topY + 26, colW, gy - topY - 58);
      ctx.fillRect(cx + span * 0.5 - colW, topY + 26, colW, gy - topY - 58);
      ctx.strokeRect(cx + span * 0.5 - colW, topY + 26, colW, gy - topY - 58);

      // Lower nuki tie-beam + snow strip on top
      ctx.fillStyle = '#B22A22';
      ctx.fillRect(cx - span * 0.5 - 46, topY + 66, span + 92, 18);
      ctx.strokeRect(cx - span * 0.5 - 46, topY + 66, span + 92, 18);
      ctx.fillStyle = '#F2F9FF';
      ctx.beginPath();
      ctx.moveTo(cx - span * 0.5 - 44, topY + 66);
      ctx.quadraticCurveTo(cx, topY + 57, cx + span * 0.5 + 44, topY + 66);
      ctx.lineTo(cx + span * 0.5 + 42, topY + 71);
      ctx.lineTo(cx - span * 0.5 - 42, topY + 71);
      ctx.closePath();
      ctx.fill();

      // Sweeping upper kasagi lintel with upturned tips
      ctx.fillStyle = '#1C1B1E';
      ctx.beginPath();
      ctx.moveTo(cx - span * 0.5 - 78, topY - 2);
      ctx.quadraticCurveTo(cx, topY + 18, cx + span * 0.5 + 78, topY - 2);
      ctx.lineTo(cx + span * 0.5 + 66, topY + 20);
      ctx.quadraticCurveTo(cx, topY + 34, cx - span * 0.5 - 66, topY + 20);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#B82C22';
      ctx.fillRect(cx - span * 0.5 - 58, topY + 19, span + 116, 13);
      ctx.strokeRect(cx - span * 0.5 - 58, topY + 19, span + 116, 13);

      // Thick sculpted white snow drift resting atop the kasagi roof!
      ctx.fillStyle = '#F5FBFF';
      ctx.beginPath();
      ctx.moveTo(cx - span * 0.5 - 76, topY - 2);
      ctx.quadraticCurveTo(cx - 80, topY - 14, cx, topY - 2);
      ctx.quadraticCurveTo(cx + 80, topY - 14, cx + span * 0.5 + 76, topY - 2);
      ctx.quadraticCurveTo(cx, topY + 14, cx - span * 0.5 - 76, topY - 2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(72, 102, 132, 0.45)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Center shrine plaque (Gakuzuka) reading 雪
      ctx.fillStyle = '#181615';
      ctx.fillRect(cx - 18, topY + 32, 36, 48);
      ctx.strokeStyle = '#E8B84B';
      ctx.lineWidth = 2;
      ctx.strokeRect(cx - 16, topY + 34, 32, 44);
      ctx.fillStyle = '#F2F9FF';
      ctx.font = 'bold 24px serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('雪', cx, topY + 56);

      // Sacred shimenawa rope + swaying white paper shide under nuki beam
      const sway = Math.sin(frame * 0.05) * 3;
      ctx.strokeStyle = '#C9A86A';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(cx - span * 0.5 + colW, topY + 84);
      ctx.quadraticCurveTo(cx, topY + 104, cx + span * 0.5 - colW, topY + 84);
      ctx.stroke();
      ctx.fillStyle = '#FAF8F2';
      ctx.strokeStyle = '#141210';
      ctx.lineWidth = 1.2;
      for (const sx of [-54, -18, 18, 54]) {
        const sy = topY + 91 + (Math.abs(sx) < 30 ? 4 : 0);
        ctx.beginPath();
        ctx.moveTo(cx + sx, sy);
        ctx.lineTo(cx + sx + 6 + sway * 0.5, sy + 12);
        ctx.lineTo(cx + sx - 4 + sway, sy + 20);
        ctx.lineTo(cx + sx + 5 + sway, sy + 30);
        ctx.lineTo(cx + sx - 6 + sway * 0.8, sy + 26);
        ctx.lineTo(cx + sx + 1 + sway * 0.4, sy + 14);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // Flanking Snow-Viewing Stone Lanterns (Yukimi-doro) with warm amber candle glow
      const flicker = 0.86 + Math.sin(frame * 0.14) * 0.14;
      for (const lx of [228, W - 228]) {
        // Warm amber candlelight radial halo
        const lGlow = ctx.createRadialGradient(lx, gy - 92, 4, lx, gy - 92, 68 * flicker);
        lGlow.addColorStop(0, 'rgba(255, 220, 126, 0.58)');
        lGlow.addColorStop(0.5, 'rgba(240, 158, 62, 0.22)');
        lGlow.addColorStop(1, 'rgba(240, 158, 62, 0)');
        ctx.fillStyle = lGlow;
        ctx.beginPath();
        ctx.arc(lx, gy - 92, 68 * flicker, 0, Math.PI * 2);
        ctx.fill();

        // Carved stone pedestal & arched legs
        ctx.fillStyle = '#3F4B58';
        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 2.2;
        ctx.fillRect(lx - 18, gy - 68, 36, 68);
        ctx.strokeRect(lx - 18, gy - 68, 36, 68);
        // Firebox chamber
        ctx.fillStyle = '#2A333E';
        ctx.fillRect(lx - 20, gy - 110, 40, 42);
        ctx.strokeRect(lx - 20, gy - 110, 40, 42);
        // Glowing shoji flame window
        ctx.fillStyle = `rgba(255, 214, 114, ${0.85 * flicker})`;
        ctx.fillRect(lx - 12, gy - 102, 24, 26);
        // Wide hexagonal stone umbrella roof (kasa)
        ctx.fillStyle = '#4B5968';
        ctx.beginPath();
        ctx.moveTo(lx - 42, gy - 108);
        ctx.lineTo(lx, gy - 134);
        ctx.lineTo(lx + 42, gy - 108);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Thick snow cap crowning lantern roof
        ctx.fillStyle = '#F2F9FF';
        ctx.beginPath();
        ctx.moveTo(lx - 40, gy - 110);
        ctx.quadraticCurveTo(lx, gy - 140, lx + 40, gy - 110);
        ctx.quadraticCurveTo(lx, gy - 122, lx - 40, gy - 110);
        ctx.closePath();
        ctx.fill();
      }
    }

    drawAmbient(ctx, stage) {
      // 1. Diagonal moonlit rain streaks (Bamboo Moon Courtyard)
      if (IB.vfx.rain && IB.vfx.rain.length > 0) {
        ctx.save();
        ctx.lineCap = 'round';
        for (let i = 0; i < IB.vfx.rain.length; i++) {
          const r = IB.vfx.rain[i];
          ctx.strokeStyle = `rgba(232, 246, 232, ${r.alpha})`;
          ctx.lineWidth = r.width;
          ctx.beginPath();
          ctx.moveTo(r.x, r.y);
          ctx.lineTo(r.x - r.vx * 1.6, r.y - r.vy * 1.6);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 2. Drifting stage particles (5-lobe maple leaves, glowing fireflies, bamboo leaves, snow & volcanic embers)
      for (let i = 0; i < IB.vfx.ambient.length; i++) {
        const a = IB.vfx.ambient[i];
        ctx.save();
        ctx.translate(a.x, a.y);
        if (a.type === 'maple') {
          if (a.sub === 'mote') {
            ctx.fillStyle = '#FFE4A8';
            ctx.globalAlpha = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(a.phase * 1.5));
            ctx.beginPath();
            ctx.arc(0, 0, a.size, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.rotate(a.rot);
            // Subtle 3D tumbling flutter
            ctx.scale(1, 0.48 + 0.52 * Math.abs(Math.cos(a.phase * 1.3)));
            ctx.globalAlpha = 0.85;
            this.drawMapleLeafShape(ctx, 0, 0, a.size * 1.15, 0, a.color || '#C82820');
          }
        } else if (a.type === 'firefly') {
          if (a.sub === 'bambooleaf') {
            ctx.rotate(a.rot);
            ctx.scale(1, 0.55 + 0.45 * Math.abs(Math.sin(a.phase)));
            ctx.fillStyle = '#3B5440';
            ctx.globalAlpha = 0.72;
            ctx.beginPath();
            ctx.moveTo(-a.size, 0);
            ctx.quadraticCurveTo(0, -a.size * 0.32, a.size, 0);
            ctx.quadraticCurveTo(0, a.size * 0.32, -a.size, 0);
            ctx.closePath();
            ctx.fill();
          } else {
            const pulse = 0.42 + 0.58 * (0.5 + 0.5 * Math.sin(a.phase * 2));
            const fGrad = ctx.createRadialGradient(0, 0, 0.5, 0, 0, a.size * 2.6);
            fGrad.addColorStop(0, `rgba(255, 245, 190, ${pulse})`);
            fGrad.addColorStop(0.45, `rgba(245, 206, 98, ${pulse * 0.45})`);
            fGrad.addColorStop(1, 'rgba(245, 206, 98, 0)');
            ctx.fillStyle = fGrad;
            ctx.beginPath();
            ctx.arc(0, 0, a.size * 2.6, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (a.type === 'blizzard') {
          if (a.sub === 'gust') {
            ctx.strokeStyle = `rgba(232, 246, 255, ${0.18 * (a.depth || 0.7)})`;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(-a.size * 0.5, 0);
            ctx.lineTo(a.size * 0.5, a.size * 0.14);
            ctx.stroke();
          } else if (a.sub === 'crystal') {
            // Crisp 6-pointed ukiyo-e snow crystal (雪の結晶)
            ctx.rotate(a.rot);
            ctx.strokeStyle = '#FFFFFF';
            ctx.globalAlpha = 0.65 + 0.3 * (a.depth || 0.7);
            ctx.lineWidth = 1.3;
            for (let arm = 0; arm < 3; arm++) {
              const ang = (arm * Math.PI) / 3;
              const dx = Math.cos(ang) * a.size;
              const dy = Math.sin(ang) * a.size;
              ctx.beginPath();
              ctx.moveTo(-dx, -dy);
              ctx.lineTo(dx, dy);
              ctx.stroke();
            }
            ctx.fillStyle = '#D8F2FF';
            ctx.beginPath();
            ctx.arc(0, 0, a.size * 0.26, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillStyle = '#F6FBFF';
            ctx.globalAlpha = 0.48 + 0.44 * (a.depth || 0.7);
            ctx.beginPath();
            ctx.arc(0, 0, a.size * 0.54, 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          if (a.isEmber) {
            // Glowing ember with luminous halo & hot core
            const eGrad = ctx.createRadialGradient(0, 0, 0.5, 0, 0, a.size * 2.2);
            eGrad.addColorStop(0, 'rgba(255, 232, 160, 0.95)');
            eGrad.addColorStop(0.45, 'rgba(232, 76, 34, 0.65)');
            eGrad.addColorStop(1, 'rgba(232, 76, 34, 0)');
            ctx.fillStyle = eGrad;
            ctx.beginPath();
            ctx.arc(0, 0, a.size * 2.2, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillStyle = '#FAF7F0';
            ctx.globalAlpha = 0.45 + 0.42 * (a.depth || 0.7);
            ctx.beginPath();
            ctx.arc(0, 0, a.size * 0.52, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }
    }

    drawFloorStains(ctx) {
      for (let i = 0; i < IB.vfx.stains.length; i++) {
        const st = IB.vfx.stains[i];
        const alpha = Math.min(0.68, (st.life / st.maxLife) * 0.92);
        ctx.save();
        ctx.translate(st.x, st.y);
        ctx.rotate(st.rot || 0);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = st.color;
        ctx.beginPath();
        ctx.ellipse(0, 0, st.rx, st.ry, 0, 0, Math.PI * 2);
        ctx.ellipse(st.rx * 0.72, st.ry * 0.25, st.rx * 0.36, st.ry * 0.55, 0.2, 0, Math.PI * 2);
        ctx.ellipse(-st.rx * 0.85, -st.ry * 0.2, st.rx * 0.24, st.ry * 0.42, -0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    drawGhosts(ctx) {
      for (let i = 0; i < IB.vfx.ghosts.length; i++) {
        const g = IB.vfx.ghosts[i];
        const alpha = (g.life / g.maxLife) * 0.42;
        const gs = g.scale * VISUAL_SCALE;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(g.x, g.y);
        ctx.scale(g.facing * gs, gs);
        ctx.fillStyle = g.tint;
        const h = g.crouch ? 80 : 122;
        // Stylized ink-silhouette fighter stance afterimage
        ctx.beginPath();
        ctx.moveTo(-18, -2);
        ctx.lineTo(-22, -h * 0.65);
        ctx.lineTo(18, -h * 0.68);
        ctx.lineTo(24, -2);
        ctx.closePath();
        ctx.fill();
        // Head / headgear silhouette cue
        ctx.beginPath();
        if (g.headgear === 'strawhat') {
          ctx.moveTo(-36, -h + 24);
          ctx.lineTo(38, -h + 24);
          ctx.lineTo(2, -h - 2);
        } else if (g.headgear === 'kitsune') {
          ctx.moveTo(-12, -h + 24);
          ctx.lineTo(-6, -h + 2);
          ctx.lineTo(4, -h + 18);
          ctx.lineTo(14, -h + 2);
          ctx.lineTo(18, -h + 26);
        } else if (g.headgear === 'snowveil') {
          // Flowing silver hair + diagonal kanzashi silhouette
          ctx.arc(2, -h + 24, 16, 0, Math.PI * 2);
          ctx.moveTo(-8, -h + 20);
          ctx.lineTo(-26, -h + 52);
          ctx.lineTo(-6, -h + 44);
          ctx.moveTo(2, -h + 12);
          ctx.lineTo(-14, -h - 6);
        } else if (g.headgear === 'tonsure') {
          // Ascetic tonsured monk crown + subtle dorsal ring cue
          ctx.arc(2, -h + 24, 16, 0, Math.PI * 2);
          ctx.moveTo(18, -h + 18);
          ctx.arc(-6, -h + 20, 22, -Math.PI * 0.65, Math.PI * 0.45);
        } else if (g.headgear === 'kanzashi') {
          // High noble chignon bun + twin diagonal kanzashi hairpins silhouette
          ctx.arc(2, -h + 24, 15, 0, Math.PI * 2);
          ctx.arc(-8, -h + 11, 10, 0, Math.PI * 2);
          ctx.moveTo(-22, -h + 4);
          ctx.lineTo(10, -h + 18);
        } else if (g.headgear === 'kabuto') {
          // Samurai kabuto dome + sweeping silver crescent moon crest silhouette
          ctx.arc(2, -h + 24, 17, 0, Math.PI * 2);
          ctx.moveTo(4, -h + 10);
          ctx.lineTo(20, -h - 8);
          ctx.lineTo(8, -h + 14);
          ctx.lineTo(-14, -h - 4);
          ctx.lineTo(-4, -h + 14);
        } else {
          ctx.arc(2, -h + 24, 16, 0, Math.PI * 2);
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    // =========================================================================
    //  CEL-SHADED + SUMI-E INK WASH FIGHTER RENDERER (VISUAL_SCALE = 1.52)
    // =========================================================================
    drawFighter(ctx, f, game) {
      const s = f.data.scale;
      const vs = s * VISUAL_SCALE;
      const isShadow = isShadowMirrorFighter(f, game);
      const pal = isShadow ? getShadowPalette(f.data.palette) : f.data.palette;
      const rimColor = isShadow ? '#E05270' : getStageRimColor(game.stage, game);

      // Ground contact shadow (layered soft penumbra + crisp ink core)
      const alt = Math.max(0, IB.CONFIG.GROUND_Y - f.y);
      const shadowScale = Math.max(0.35, 1 - alt / 320);
      ctx.save();
      ctx.fillStyle = isShadow ? 'rgba(26, 12, 24, 0.36)' : 'rgba(18, 15, 13, 0.24)';
      ctx.beginPath();
      ctx.ellipse(f.x, IB.CONFIG.GROUND_Y + 6, 52 * vs * shadowScale, 12.5 * shadowScale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = isShadow ? 'rgba(12, 8, 16, 0.62)' : 'rgba(14, 12, 10, 0.44)';
      ctx.beginPath();
      ctx.ellipse(f.x, IB.CONFIG.GROUND_Y + 5, 34 * vs * shadowScale, 7.5 * shadowScale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Flowing cel-shaded cloth ribbon / headband / scarf
      this.drawCloth(ctx, f, rimColor, pal);

      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.scale(f.facing * vs, vs);

      // Subtle blink during wakeup invulnerability
      if (f.invulnFrames > 0 && f.state === 'wakeup' && Math.floor(game.frame / 2) % 2 === 0) {
        ctx.globalAlpha = 0.65;
      }

      // Compute expressive pose angles based on state (identical silhouettes & timing to v2!)
      const t = f.animTime;
      const breath = Math.sin(t * 0.1) * 2.5;
      let torsoLean = 0.08;
      let torsoY = -68 + breath;
      let legStride = 16;
      let armAngle = -0.35;
      let weaponAngle = -0.55;
      let bodyRot = 0;

      // YUKI: distinct poised wide-sweep naginata stance (visual silhouette only; hitboxes untouched)
      if (f.data.id === 'yuki') {
        torsoLean = 0.04;
        armAngle = -0.18;
        weaponAngle = -0.32;
      } else if (f.data.id === 'genjo') {
        // GENJO: upright ascetic warrior-monk staff stance
        torsoLean = 0.02;
        armAngle = -0.22;
        weaponAngle = -0.68;
      } else if (f.data.id === 'tsubaki') {
        // TSUBAKI: poised court iron-fan dancer stance displaying wide open tessen
        torsoLean = 0.03;
        armAngle = -0.24;
        weaponAngle = -0.22;
      } else if (f.data.id === 'gin') {
        // GIN: upright poised samurai archer stance holding tall yumi & nocked arrow forward
        torsoLean = 0.01;
        armAngle = -0.10;
        weaponAngle = 0.02;
      }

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
          const p = mf / Math.max(1, m.startup);
          torsoLean = -0.25 * p;
          armAngle = -1.9 - p * 0.5;
          weaponAngle = -2.3;
          if (f.crouching || f.currentMoveKey === 'crouchHeavy' || f.currentMoveKey === 'crouchLight') {
            torsoY = -44;
          }
        } else if (mf < m.startup + m.active) {
          torsoLean = 0.42;
          armAngle = f.currentMoveKey === 'specialU' ? -1.45 : 0.15;
          weaponAngle =
            f.currentMoveKey === 'specialU' ? -1.55 : f.currentMoveKey === 'crouchHeavy' ? 0.48 : 0.08;
          if (f.currentMoveKey === 'crouchHeavy' || f.currentMoveKey === 'crouchLight') {
            torsoY = -42;
          }
        } else {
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

      // Shadow Mirror (影) spectral sumi-ink mist aura behind P2 shadow double
      if (isShadow) {
        ctx.save();
        const sGlow = ctx.createRadialGradient(0, -64, 10, 0, -64, 68);
        sGlow.addColorStop(0, 'rgba(18, 12, 26, 0.56)');
        sGlow.addColorStop(0.6, 'rgba(130, 26, 52, 0.24)');
        sGlow.addColorStop(1, 'rgba(18, 12, 26, 0)');
        ctx.fillStyle = sGlow;
        ctx.beginPath();
        ctx.ellipse(0, -64, 52, 74, 0, 0, Math.PI * 2);
        ctx.fill();

        // 3 gentle rising dark-ink wisps
        for (let w = 0; w < 3; w++) {
          const phase = (t * 0.045 + w * 2.1) % 1;
          const wx = (w - 1) * 18 + Math.sin(t * 0.12 + w * 2) * 6;
          const wy = -18 - phase * 92;
          const wr = (1 - phase) * 10 + 3;
          ctx.fillStyle = w === 1 ? `rgba(185, 38, 70, ${(1 - phase) * 0.28})` : `rgba(16, 12, 22, ${(1 - phase) * 0.42})`;
          ctx.beginPath();
          ctx.ellipse(wx, wy, wr * 0.85, wr * 1.35, 0.15, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Super / Armor luminous calligraphic aura
      const isArmored = f.state === 'attack' && f.currentMove && f.currentMove.armor;
      if (f.superFreezeAura > 0 || isArmored) {
        ctx.save();
        const isSup = f.superFreezeAura > 0;
        const aGlow = ctx.createRadialGradient(0, -68, 12, 0, -68, 78);
        aGlow.addColorStop(0, isSup ? 'rgba(255, 224, 128, 0.38)' : 'rgba(218, 168, 72, 0.25)');
        aGlow.addColorStop(1, 'rgba(232, 184, 75, 0)');
        ctx.fillStyle = aGlow;
        ctx.beginPath();
        ctx.ellipse(0, -68, 62, 82, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = isSup ? '#FFE28A' : '#C9963B';
        ctx.lineWidth = isSup ? 5 : 4;
        ctx.globalAlpha = 0.65 + Math.sin(t * 0.55) * 0.25;
        ctx.beginPath();
        ctx.ellipse(0, -68, 44, 70, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = isSup ? '#C82820' : '#FFF4D2';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(0, -68, 52, 76, 0, t * 0.12, t * 0.12 + Math.PI * 1.45);
        ctx.stroke();
        ctx.restore();
      }

      const outline = '#141210';
      const hitFlash = f.flashFrames > 0;

      // 3-step cel-shading palette derived cleanly from fighter data palette
      const bodyLit = hitFlash ? '#FFFFFF' : shadeHex(pal.primary, 0.24);
      const bodyBase = hitFlash ? '#FFF7E8' : pal.primary;
      const bodyDark = hitFlash ? '#F2DFC0' : shadeHex(pal.primary, -0.34);

      const pantsLit = hitFlash ? '#FFFFFF' : shadeHex(pal.secondary, 0.18);
      const pantsBase = hitFlash ? '#FFF7E8' : pal.secondary;
      const pantsDark = hitFlash ? '#E8D5B8' : shadeHex(pal.secondary, -0.36);

      const accentLit = hitFlash ? '#FFE5D2' : shadeHex(pal.accent, 0.28);
      const accentBase = hitFlash ? '#C82820' : pal.accent;
      const accentDark = hitFlash ? '#921A14' : shadeHex(pal.accent, -0.34);

      const skinBase = hitFlash ? '#FFF7E8' : pal.skin;
      const skinShadow = hitFlash ? '#F0DEC4' : shadeHex(pal.skin, -0.22);

      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      // === 1. LEGS / BILLOWING HAKAMA (Cel-shaded 3-step + Ink Wash + Kyahan Shin Wraps) ===
      // Back leg (deeper ambient occlusion shadow)
      const backFootX = -11 - legStride * 0.5;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-12, torsoY + 25);
      ctx.quadraticCurveTo(-18 - legStride * 0.25, torsoY * 0.45, backFootX - 8, -3);
      ctx.lineTo(backFootX + 8, -3);
      ctx.quadraticCurveTo(0 - legStride * 0.15, torsoY * 0.48, 5, torsoY + 25);
      ctx.closePath();

      const backLegGrad = ctx.createLinearGradient(0, torsoY + 25, 0, -2);
      backLegGrad.addColorStop(0, pantsDark);
      backLegGrad.addColorStop(0.65, shadeHex(pal.secondary, hitFlash ? 0 : -0.44));
      backLegGrad.addColorStop(1, '#141210');
      ctx.fillStyle = hitFlash ? '#FFF7E8' : backLegGrad;
      ctx.fill();
      ctx.strokeStyle = outline;
      ctx.lineWidth = 3.0;
      ctx.stroke();

      // Back hakama pleat & kyahan wrap bands
      if (!hitFlash) {
        ctx.strokeStyle = 'rgba(20, 18, 16, 0.55)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-5, torsoY + 29);
        ctx.lineTo(backFootX, -8);
        ctx.stroke();
        // Ankle wrap tie
        ctx.strokeStyle = accentDark;
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(backFootX - 6, -12);
        ctx.lineTo(backFootX + 7, -9);
        ctx.stroke();
      }
      ctx.restore();

      // Front leg (sculpted flared hakama with cel-lit front plane, rear shadow step & rim light!)
      const frontFootX = 16 + legStride * 0.65;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-4, torsoY + 25);
      ctx.quadraticCurveTo(1 + legStride * 0.3, torsoY * 0.45, frontFootX - 10, -3);
      ctx.lineTo(frontFootX + 10, -3);
      ctx.quadraticCurveTo(18 + legStride * 0.35, torsoY * 0.45, 16, torsoY + 25);
      ctx.closePath();

      const frontLegGrad = ctx.createLinearGradient(-4, torsoY + 25, frontFootX + 8, -2);
      frontLegGrad.addColorStop(0, pantsLit);
      frontLegGrad.addColorStop(0.58, pantsBase);
      frontLegGrad.addColorStop(1, pantsDark);
      ctx.fillStyle = frontLegGrad;
      ctx.fill();

      // Clipped cel-shadow band on rear half + upper waist cast shadow + ink-wash hem
      ctx.save();
      ctx.clip();
      if (!hitFlash) {
        ctx.fillStyle = pantsDark;
        ctx.beginPath();
        ctx.moveTo(-6, torsoY + 24);
        ctx.lineTo(5, torsoY + 24);
        ctx.lineTo(frontFootX - 1, -2);
        ctx.lineTo(frontFootX - 14, -2);
        ctx.closePath();
        ctx.fill();

        // Cast shadow from haori & obi onto upper thighs
        ctx.fillStyle = 'rgba(18, 15, 13, 0.34)';
        ctx.fillRect(-10, torsoY + 22, 42, 13);

        // Sumi-e dry-brush hem wash
        const hemGrad = ctx.createLinearGradient(0, -16, 0, -2);
        hemGrad.addColorStop(0, 'rgba(20, 18, 16, 0)');
        hemGrad.addColorStop(1, 'rgba(20, 18, 16, 0.42)');
        ctx.fillStyle = hemGrad;
        ctx.fillRect(frontFootX - 16, -16, 34, 16);

        // Rim light along leading shin contour
        ctx.strokeStyle = hexAlpha(rimColor, 0.65);
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(15, torsoY + 26);
        ctx.quadraticCurveTo(17 + legStride * 0.34, torsoY * 0.45, frontFootX + 9, -4);
        ctx.stroke();

        // Hakama pleat folds & kyahan criss-cross shin wraps
        ctx.strokeStyle = 'rgba(20, 18, 16, 0.55)';
        ctx.lineWidth = 1.7;
        ctx.beginPath();
        ctx.moveTo(5, torsoY + 27);
        ctx.lineTo(frontFootX - 2, -6);
        ctx.moveTo(11, torsoY + 29);
        ctx.lineTo(frontFootX + 4, -8);
        ctx.stroke();

        ctx.strokeStyle = accentBase;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(frontFootX - 8, -14);
        ctx.lineTo(frontFootX + 8, -10);
        ctx.moveTo(frontFootX - 8, -9);
        ctx.lineTo(frontFootX + 8, -13);
        ctx.stroke();
      }
      ctx.restore();

      ctx.strokeStyle = outline;
      ctx.lineWidth = 3.1;
      ctx.stroke();
      ctx.restore();

      // Sculpted Tabi socks + Waraji straw sandals with sole shading
      const drawFoot = (fx, w) => {
        ctx.fillStyle = hitFlash ? '#FFF7E8' : '#EDE4D3';
        ctx.strokeStyle = outline;
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(fx, -6.5);
        ctx.lineTo(fx + w - 2, -6.5);
        ctx.quadraticCurveTo(fx + w + 2, -4, fx + w, 0);
        ctx.lineTo(fx, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Straw sole & sandal strap
        if (!hitFlash) {
          ctx.fillStyle = '#524030';
          ctx.fillRect(fx, -2, w, 2);
          ctx.fillStyle = accentBase;
          ctx.fillRect(fx + w * 0.35, -6, 6, 3.2);
        }
      };
      drawFoot(backFootX - 7, 16);
      drawFoot(frontFootX - 9, 19);

      // === 2. TORSO, DRAPED HAORI JACKET & FIGHTER ACCESSORIES ===
      ctx.save();
      ctx.translate(0, torsoY + 26);
      ctx.rotate(torsoLean);
      ctx.strokeStyle = outline;
      ctx.lineWidth = 3.1;

      // Rear off-hand arm (shaded back plane for crisp depth separation)
      ctx.save();
      ctx.translate(-8, -34);
      ctx.rotate(-armAngle * 0.45 + 0.55);
      ctx.fillStyle = pantsDark;
      ctx.beginPath();
      ctx.roundRect(-4, -5.5, 25, 11.5, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = accentDark;
      ctx.fillRect(15, -5.5, 5, 11.5);
      ctx.fillStyle = skinShadow;
      ctx.beginPath();
      ctx.arc(22.5, 0, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Billowing back haori coat-tail (ink-wash gradient + character hem motif + cel fold)
      const tailSway = Math.sin(t * 0.14) * 3.8;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-16, -4);
      ctx.quadraticCurveTo(-24, 9, -31 - tailSway, 23);
      ctx.quadraticCurveTo(-19, 22, -7, 19.5);
      ctx.lineTo(-4, -4);
      ctx.closePath();

      const tailGrad = ctx.createLinearGradient(-22, -4, -18, 24);
      tailGrad.addColorStop(0, bodyBase);
      tailGrad.addColorStop(0.65, bodyDark);
      tailGrad.addColorStop(1, '#1A1614');
      ctx.fillStyle = hitFlash ? '#FFF7E8' : tailGrad;
      ctx.fill();

      if (!hitFlash) {
        // Ornate hem stripe & dry-brush feibai trim
        ctx.strokeStyle = f.data.id === 'kaze' ? accentLit : 'rgba(244, 236, 220, 0.42)';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(-27 - tailSway * 0.85, 18.5);
        ctx.quadraticCurveTo(-18, 17.5, -8.5, 15.5);
        ctx.stroke();
      }
      ctx.strokeStyle = outline;
      ctx.lineWidth = 3.0;
      ctx.stroke();
      ctx.restore();

      // KAZE: Curved lacquered scabbard (saya) + gold kojiri tip + braided crimson sageo cord
      if (f.data.id === 'kaze') {
        ctx.save();
        ctx.strokeStyle = outline;
        ctx.lineWidth = 2.3;
        const sayaGrad = ctx.createLinearGradient(-12, -5, -46, 10);
        sayaGrad.addColorStop(0, '#2C2826');
        sayaGrad.addColorStop(1, '#12100F');
        ctx.fillStyle = sayaGrad;
        ctx.beginPath();
        ctx.moveTo(-11, -5.5);
        ctx.quadraticCurveTo(-28, 1, -48, 8.5);
        ctx.lineTo(-45.5, 14);
        ctx.quadraticCurveTo(-26, 6.5, -9, 1);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Brass end-cap (kojiri) & decorative sageo cord loop
        ctx.fillStyle = accentLit;
        ctx.fillRect(-49, 8, 6.5, 6);
        ctx.strokeRect(-49, 8, 6.5, 6);
        ctx.strokeStyle = pal.primary;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(-22, 1);
        ctx.quadraticCurveTo(-28, 10, -21, 16);
        ctx.stroke();
        ctx.restore();
      }

      // Sculpted Tapered Torso Haori (curved athletic shoulders & draped waist)
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-18.5, 0);
      ctx.quadraticCurveTo(-22.5, -22, -23.5, -45);
      ctx.quadraticCurveTo(-10, -50, 12, -49.5);
      ctx.quadraticCurveTo(22.5, -47, 23.5, -43);
      ctx.quadraticCurveTo(22, -20, 18.5, 0);
      ctx.closePath();

      const torsoGrad = ctx.createLinearGradient(-22, -48, 22, 0);
      torsoGrad.addColorStop(0, bodyDark);
      torsoGrad.addColorStop(0.38, bodyBase);
      torsoGrad.addColorStop(0.86, bodyLit);
      torsoGrad.addColorStop(1, bodyBase);
      ctx.fillStyle = torsoGrad;
      ctx.fill();

      // Clipped 3-step cel shading + sumi-e ink wash + rim highlight + fighter garment motifs!
      ctx.save();
      ctx.clip();
      if (!hitFlash) {
        // Hard cel-shaded shadow band along back/left flank
        ctx.fillStyle = bodyDark;
        ctx.beginPath();
        ctx.moveTo(-26, -52);
        ctx.lineTo(-7, -52);
        ctx.quadraticCurveTo(-11, -24, -4, 4);
        ctx.lineTo(-26, 4);
        ctx.closePath();
        ctx.fill();

        // Warm top-front highlight plane
        ctx.fillStyle = hexAlpha(rimColor, 0.22);
        ctx.beginPath();
        ctx.moveTo(8, -50);
        ctx.lineTo(25, -48);
        ctx.lineTo(22, -12);
        ctx.lineTo(12, -16);
        ctx.closePath();
        ctx.fill();

        // Vertical sumi-ink bottom fade into obi
        const waistWash = ctx.createLinearGradient(0, -18, 0, 0);
        waistWash.addColorStop(0, 'rgba(20, 18, 16, 0)');
        waistWash.addColorStop(1, 'rgba(20, 18, 16, 0.34)');
        ctx.fillStyle = waistWash;
        ctx.fillRect(-26, -18, 52, 20);

        // Crisp luminous rim-light edge along facing front shoulder & chest
        ctx.strokeStyle = hexAlpha(rimColor, 0.78);
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(14, -48);
        ctx.quadraticCurveTo(22, -45, 22, -38);
        ctx.quadraticCurveTo(21, -22, 18, -8);
        ctx.stroke();
      }

      // Layered white inner juban collar + neck cast shadow
      ctx.fillStyle = hitFlash ? '#FFF7E8' : '#F4ECE0';
      ctx.beginPath();
      ctx.moveTo(-10.5, -49);
      ctx.lineTo(2.5, -24);
      ctx.lineTo(12, -49);
      ctx.closePath();
      ctx.fill();
      if (!hitFlash) {
        ctx.fillStyle = 'rgba(130, 114, 96, 0.28)';
        ctx.beginPath();
        ctx.moveTo(-10.5, -49);
        ctx.lineTo(-1, -49);
        ctx.lineTo(2.5, -24);
        ctx.closePath();
        ctx.fill();
      }

      // Crossed kimono lapel (V-neck) + cast lapel shadow
      if (!hitFlash) {
        ctx.strokeStyle = 'rgba(20, 18, 16, 0.32)';
        ctx.lineWidth = 4.2;
        ctx.beginPath();
        ctx.moveTo(-13, -47);
        ctx.lineTo(5, -13);
        ctx.stroke();
      }
      ctx.strokeStyle = outline;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-11.5, -49);
      ctx.lineTo(6.5, -14);
      ctx.moveTo(12, -49);
      ctx.lineTo(-1.5, -26);
      ctx.stroke();

      // Garment fold brush strokes & dry-brush feibai
      if (!hitFlash) {
        ctx.strokeStyle = 'rgba(20, 18, 16, 0.34)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-16, -34);
        ctx.quadraticCurveTo(-13, -24, -9, -13);
        ctx.moveTo(15, -35);
        ctx.quadraticCurveTo(14, -24, 11, -14);
        ctx.stroke();
      }

      // Fighter-specific intricate chest details
      if (f.data.id === 'kaze' && !hitFlash) {
        // Gold embroidered collar edge & Ronin wind-crest trim
        ctx.strokeStyle = accentLit;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(-13.5, -47);
        ctx.lineTo(4.5, -15);
        ctx.stroke();
      } else if (f.data.id === 'hotaru') {
        // Shinobi kusari mesh undertone + diagonal kunai bandolier with 3 strapped mini-blades + gold clasp
        if (!hitFlash) {
          ctx.strokeStyle = 'rgba(255, 240, 210, 0.2)';
          ctx.lineWidth = 0.9;
          for (let my = -44; my <= -28; my += 5) {
            ctx.beginPath();
            ctx.moveTo(-8, my);
            ctx.lineTo(8, my + 6);
            ctx.moveTo(8, my);
            ctx.lineTo(-8, my + 6);
            ctx.stroke();
          }
        }
        ctx.strokeStyle = outline;
        ctx.lineWidth = 6.2;
        ctx.beginPath();
        ctx.moveTo(-18, -45);
        ctx.lineTo(15, -11);
        ctx.stroke();
        ctx.strokeStyle = accentBase;
        ctx.lineWidth = 3.4;
        ctx.stroke();
        // Strapped kunai hilt dots & gold clasp
        ctx.fillStyle = '#F0ECE2';
        ctx.fillRect(-10, -37, 4, 4);
        ctx.fillRect(-3, -30, 4, 4);
        ctx.fillStyle = '#E8B84B';
        ctx.fillRect(3, -24, 6, 6);
      } else if (f.data.id === 'suzaku') {
        // Shrine vermilion lapel trim + gold sacred diamond crest (mon)
        ctx.strokeStyle = '#C82820';
        ctx.lineWidth = 3.0;
        ctx.beginPath();
        ctx.moveTo(-13.5, -48);
        ctx.lineTo(5, -16);
        ctx.stroke();
        ctx.fillStyle = '#E8B84B';
        ctx.beginPath();
        ctx.moveTo(11, -33);
        ctx.lineTo(15.5, -28);
        ctx.lineTo(11, -23);
        ctx.lineTo(6.5, -28);
        ctx.closePath();
        ctx.fill();
      } else if (f.data.id === 'tetsu' && !hitFlash) {
        // Heavy stitched aizome monk vest seams
        ctx.strokeStyle = 'rgba(232, 184, 75, 0.38)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(-14, -46);
        ctx.lineTo(4, -15);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (f.data.id === 'yuki' && !hitFlash) {
        // Frost-white silver kimono trim + six-petal winter snowflake mon (雪輪紋)
        ctx.strokeStyle = isShadow ? '#D84A68' : '#EAF6FF';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(-13.5, -48);
        ctx.lineTo(5, -16);
        ctx.stroke();
        // Embroidered snowflake crest on chest
        ctx.strokeStyle = isShadow ? '#E05A76' : '#D8F1FF';
        ctx.lineWidth = 1.6;
        for (let a = 0; a < 3; a++) {
          const ang = (a * Math.PI) / 3;
          ctx.beginPath();
          ctx.moveTo(11 - Math.cos(ang) * 5.2, -29 - Math.sin(ang) * 5.2);
          ctx.lineTo(11 + Math.cos(ang) * 5.2, -29 + Math.sin(ang) * 5.2);
          ctx.stroke();
        }
        ctx.fillStyle = isShadow ? '#FF90A8' : '#FFFFFF';
        ctx.beginPath();
        ctx.arc(11, -29, 1.8, 0, Math.PI * 2);
        ctx.fill();
      } else if (f.data.id === 'genjo' && !hitFlash) {
        // GENJO: Diagonal Saffron-Gold Kasaya (袈裟) monk surplice drape + lotus ring clasp
        const kesaGrad = ctx.createLinearGradient(-22, -48, 22, -10);
        kesaGrad.addColorStop(0, isShadow ? '#6B1C30' : '#F4C65E');
        kesaGrad.addColorStop(0.55, isShadow ? '#9B2440' : '#E09B2D');
        kesaGrad.addColorStop(1, isShadow ? '#4A1220' : '#A66714');
        ctx.fillStyle = kesaGrad;
        ctx.beginPath();
        ctx.moveTo(-22, -48);
        ctx.lineTo(-4, -48);
        ctx.lineTo(22, -12);
        ctx.lineTo(6, -12);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = outline;
        ctx.lineWidth = 2.2;
        ctx.stroke();
        // Kasaya patchwork seam lines
        ctx.strokeStyle = isShadow ? 'rgba(255, 130, 156, 0.36)' : 'rgba(92, 46, 12, 0.45)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(-12, -38);
        ctx.lineTo(0, -40);
        ctx.moveTo(-2, -28);
        ctx.lineTo(11, -30);
        ctx.stroke();
        // Gilded bronze ring clasp on left chest
        ctx.strokeStyle = isShadow ? '#FF6B88' : '#FFE496';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(-8, -33, 4.4, 0, Math.PI * 2);
        ctx.stroke();
      } else if (f.data.id === 'tsubaki' && !hitFlash) {
        // TSUBAKI: Layered ivory-gold courtly kimono lapel (kasane-eri) + 5-petal camellia mon crest
        ctx.strokeStyle = isShadow ? '#FF7090' : '#F6E8D2';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(-14, -48);
        ctx.lineTo(5, -15);
        ctx.stroke();
        ctx.strokeStyle = isShadow ? '#C92B4A' : '#E5B24C';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-11.5, -48);
        ctx.lineTo(7, -15);
        ctx.stroke();
        // Embroidered golden camellia blossom crest on right chest
        const cx = 11;
        const cy = -29;
        ctx.fillStyle = isShadow ? '#FF6B88' : '#FFF1D6';
        for (let p = 0; p < 5; p++) {
          const ang = (p * Math.PI * 2) / 5 - Math.PI * 0.5;
          ctx.beginPath();
          ctx.arc(cx + Math.cos(ang) * 3.4, cy + Math.sin(ang) * 3.4, 2.3, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = isShadow ? '#8E1832' : '#E5B24C';
        ctx.beginPath();
        ctx.arc(cx, cy, 2.0, 0, Math.PI * 2);
        ctx.fill();
      } else if (f.data.id === 'gin' && !hitFlash) {
        // GIN: Silver-white lamellar archer breastplate (do) + diagonal bowstring guard strap (muneate)
        const plateGrad = ctx.createLinearGradient(-16, -46, 18, -14);
        if (isShadow) {
          plateGrad.addColorStop(0, '#362634');
          plateGrad.addColorStop(0.5, '#1E1622');
          plateGrad.addColorStop(1, '#120C14');
        } else {
          plateGrad.addColorStop(0, '#F4F8FC');
          plateGrad.addColorStop(0.55, '#CED9E6');
          plateGrad.addColorStop(1, '#8A9BB0');
        }
        ctx.fillStyle = plateGrad;
        ctx.strokeStyle = outline;
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(-15, -44);
        ctx.lineTo(15, -44);
        ctx.lineTo(13, -17);
        ctx.lineTo(-14, -17);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Horizontal lamellar lacing rows (odoshi)
        ctx.strokeStyle = isShadow ? 'rgba(224, 82, 112, 0.55)' : 'rgba(34, 42, 54, 0.5)';
        ctx.lineWidth = 1.4;
        for (let ly = -37; ly <= -23; ly += 6.5) {
          ctx.beginPath();
          ctx.moveTo(-13, ly);
          ctx.lineTo(13, ly);
          ctx.stroke();
        }
        // Silver crescent chest emblem
        ctx.fillStyle = isShadow ? '#FF5E7E' : '#FFFFFF';
        ctx.beginPath();
        ctx.arc(4, -31, 4.2, 0.4, Math.PI * 1.75);
        ctx.fill();
      }
      ctx.restore(); // end torso clip

      // Crisp sumi outline of torso
      ctx.strokeStyle = outline;
      ctx.lineWidth = 3.1;
      ctx.stroke();
      ctx.restore();

      // YUKI: Sculpted white snow-fur winter shoulder mantle (distinct upper-body silhouette!)
      if (f.data.id === 'yuki') {
        ctx.save();
        const furGrad = ctx.createLinearGradient(-24, -52, 24, -34);
        if (isShadow) {
          furGrad.addColorStop(0, '#1B1622');
          furGrad.addColorStop(0.5, '#2E2636');
          furGrad.addColorStop(1, '#47364E');
        } else {
          furGrad.addColorStop(0, '#C5DDEE');
          furGrad.addColorStop(0.5, '#EFF8FF');
          furGrad.addColorStop(1, '#FFFFFF');
        }
        ctx.fillStyle = hitFlash ? '#FFF7E8' : furGrad;
        ctx.strokeStyle = outline;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(-25, -45);
        ctx.quadraticCurveTo(-18, -53, -6, -51);
        ctx.quadraticCurveTo(4, -53, 18, -50);
        ctx.quadraticCurveTo(26, -47, 25, -39);
        ctx.quadraticCurveTo(16, -33, 6, -37);
        ctx.quadraticCurveTo(-5, -32, -16, -37);
        ctx.quadraticCurveTo(-26, -34, -25, -45);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        if (!hitFlash) {
          // Pale glacier-blue scalloped shadow fold on fur mantle
          ctx.strokeStyle = isShadow ? 'rgba(216, 74, 104, 0.5)' : 'rgba(72, 128, 174, 0.42)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(-18, -42);
          ctx.quadraticCurveTo(-4, -37, 16, -42);
          ctx.stroke();
        }
        ctx.restore();
      }

      // GENJO: Lacquered sandalwood & saffron-gold Buddhist Mala prayer beads draped over chest
      if (f.data.id === 'genjo') {
        ctx.save();
        ctx.strokeStyle = outline;
        ctx.lineWidth = 1.9;
        for (let bi = 0; bi < 7; bi++) {
          const frac = bi / 6;
          const bx = -14 + frac * 28;
          const by = -45 + Math.sin(frac * Math.PI) * 14;
          const beadGrad = ctx.createRadialGradient(bx + 1.2, by - 1.2, 0.4, bx, by, 4.2);
          if (isShadow) {
            beadGrad.addColorStop(0, '#FF7A94');
            beadGrad.addColorStop(0.55, '#9E203C');
            beadGrad.addColorStop(1, '#2B0A14');
          } else {
            beadGrad.addColorStop(0, '#FFF1BA');
            beadGrad.addColorStop(0.45, bi === 3 ? '#E8B84B' : '#B83622');
            beadGrad.addColorStop(1, '#4A1812');
          }
          ctx.fillStyle = hitFlash ? '#FFF7E8' : beadGrad;
          ctx.beginPath();
          ctx.arc(bx, by, bi === 3 ? 4.4 : 3.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }

      // GIN: Back-slung lacquered quiver (ebira) packed with silver-fletched war arrows + silver shoulder plate
      if (f.data.id === 'gin') {
        ctx.save();
        ctx.strokeStyle = outline;
        ctx.lineWidth = 2.1;
        // Quiver body angled behind back shoulder
        ctx.fillStyle = hitFlash ? '#FFF7E8' : isShadow ? '#1B1420' : '#232830';
        ctx.beginPath();
        ctx.moveTo(-15, -45);
        ctx.lineTo(-27, -59);
        ctx.lineTo(-34, -52);
        ctx.lineTo(-21, -36);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // 3 protruding silver-fletched arrows sticking above quiver rim
        for (let ai = 0; ai < 3; ai++) {
          const ax = -27 - ai * 3.4;
          const ay = -58 - ai * 1.4;
          ctx.strokeStyle = outline;
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.moveTo(ax + 4, ay + 6);
          ctx.lineTo(ax - 7, ay - 9);
          ctx.stroke();
          ctx.strokeStyle = hitFlash ? '#FFF7E8' : isShadow ? '#E05270' : '#DCE6F2';
          ctx.lineWidth = 1.6;
          ctx.stroke();
          // Fletching vanes
          ctx.fillStyle = hitFlash ? '#FFF7E8' : isShadow ? '#FF5E7E' : '#F4F8FC';
          ctx.beginPath();
          ctx.ellipse(ax - 6, ay - 8, 4.5, 2.2, 0.75, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = outline;
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
        // Gleaming silver-white archery shoulder guard (sode)
        const sodeGrad = ctx.createLinearGradient(-27, -51, -13, -34);
        if (isShadow) {
          sodeGrad.addColorStop(0, '#4A2438');
          sodeGrad.addColorStop(1, '#1B1420');
        } else {
          sodeGrad.addColorStop(0, '#FFFFFF');
          sodeGrad.addColorStop(0.55, '#D4DFEC');
          sodeGrad.addColorStop(1, '#7D8FA6');
        }
        ctx.fillStyle = hitFlash ? '#FFF7E8' : sodeGrad;
        ctx.strokeStyle = outline;
        ctx.lineWidth = 2.3;
        ctx.beginPath();
        ctx.roundRect(-26, -49, 13, 16, 3);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // TSUBAKI: Draped camellia-rose silk shoulder stole (hagoromo collar) + gold blossom clasp
      if (f.data.id === 'tsubaki') {
        ctx.save();
        const stoleGrad = ctx.createLinearGradient(-24, -50, 22, -36);
        if (isShadow) {
          stoleGrad.addColorStop(0, '#381422');
          stoleGrad.addColorStop(0.5, '#681E34');
          stoleGrad.addColorStop(1, '#2B0D18');
        } else {
          stoleGrad.addColorStop(0, '#F5C4D6');
          stoleGrad.addColorStop(0.5, '#E4729A');
          stoleGrad.addColorStop(1, '#B33862');
        }
        ctx.fillStyle = hitFlash ? '#FFF7E8' : stoleGrad;
        ctx.strokeStyle = outline;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(-23, -46);
        ctx.quadraticCurveTo(-8, -53, 8, -50);
        ctx.quadraticCurveTo(21, -48, 22, -41);
        ctx.quadraticCurveTo(10, -37, -2, -40);
        ctx.quadraticCurveTo(-16, -37, -23, -46);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // Cel-Shaded Obi Waist Sash + Front Knot + Flowing Sash Tails
      ctx.save();
      const obiGrad = ctx.createLinearGradient(-20, -11, 20, 0);
      obiGrad.addColorStop(0, accentDark);
      obiGrad.addColorStop(0.55, accentBase);
      obiGrad.addColorStop(1, accentLit);
      ctx.fillStyle = obiGrad;
      ctx.strokeStyle = outline;
      ctx.lineWidth = 2.5;
      ctx.fillRect(-20, -11.5, 40, 11.5);
      ctx.strokeRect(-20, -11.5, 40, 11.5);
      // Obi horizontal wrap cord (obijime)
      if (!hitFlash) {
        ctx.strokeStyle = 'rgba(20, 18, 16, 0.45)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(-19, -5.5);
        ctx.lineTo(19, -5.5);
        ctx.stroke();
      }
      // Obi knot box
      ctx.fillStyle = hitFlash ? '#FFF7E8' : pantsBase;
      ctx.fillRect(3, -12.5, 9.5, 13.5);
      ctx.strokeRect(3, -12.5, 9.5, 13.5);
      // Flowing sash tail with cel fold
      ctx.fillStyle = accentBase;
      ctx.beginPath();
      ctx.moveTo(5, 0.5);
      ctx.quadraticCurveTo(2, 7, 1 + Math.sin(t * 0.16) * 2.4, 14.5);
      ctx.lineTo(10 + Math.sin(t * 0.16) * 2.4, 12);
      ctx.lineTo(11.5, 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // TETSU: Riveted iron sode shoulder pauldron + gleaming brass prayer beads (juzu)
      if (f.data.id === 'tetsu') {
        ctx.save();
        // Multi-plate iron shoulder armor
        const ironGrad = ctx.createLinearGradient(-28, -50, -12, -34);
        ironGrad.addColorStop(0, '#5A626D');
        ironGrad.addColorStop(0.5, '#343A42');
        ironGrad.addColorStop(1, '#1B1E22');
        ctx.fillStyle = hitFlash ? '#FFF7E8' : ironGrad;
        ctx.strokeStyle = outline;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(-19, -41, 10.5, Math.PI * 0.65, Math.PI * 1.92);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Armor plate trim & brass rivets
        if (!hitFlash) {
          ctx.strokeStyle = '#C9963B';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(-19, -41, 7.5, Math.PI * 0.85, Math.PI * 1.8);
          ctx.stroke();
          ctx.fillStyle = '#F2D078';
          ctx.fillRect(-25, -44, 2.2, 2.2);
          ctx.fillRect(-20, -48, 2.2, 2.2);
        }

        // Oversized gleaming brass prayer beads around neck
        for (let b = -15; b <= 15; b += 7.5) {
          const by = -38 + Math.abs(b) * 0.34;
          const bGrad = ctx.createRadialGradient(b + 1.4, by - 1.4, 0.5, b, by, 4.8);
          bGrad.addColorStop(0, '#FFF2C0');
          bGrad.addColorStop(0.45, '#DDA442');
          bGrad.addColorStop(1, '#7D5418');
          ctx.fillStyle = hitFlash ? '#FFF7E8' : bGrad;
          ctx.beginPath();
          ctx.arc(b, by, 4.7, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }

      // === 3. HEAD & DISTINCTIVE HEADGEAR (Cel-shaded face, expressive eyes & rim light) ===
      ctx.save();
      const headGrad = ctx.createRadialGradient(7, -66, 3, 2, -62, 18);
      headGrad.addColorStop(0, hitFlash ? '#FFFFFF' : shadeHex(pal.skin, 0.14));
      headGrad.addColorStop(0.68, skinBase);
      headGrad.addColorStop(1, skinShadow);
      ctx.fillStyle = headGrad;
      ctx.strokeStyle = outline;
      ctx.lineWidth = 2.9;
      ctx.beginPath();
      ctx.arc(2, -62, 16, 0, Math.PI * 2);
      ctx.fill();

      // Cel-shaded cheek/jaw contour shadow
      if (!hitFlash) {
        ctx.fillStyle = 'rgba(130, 88, 54, 0.26)';
        ctx.beginPath();
        ctx.arc(-1, -59, 14.5, Math.PI * 0.16, Math.PI * 1.15);
        ctx.fill();
        // Facial rim light along nose/brow contour
        ctx.strokeStyle = hexAlpha(rimColor, 0.72);
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(2, -62, 14.8, -0.85, 0.75);
        ctx.stroke();
      }
      ctx.strokeStyle = outline;
      ctx.lineWidth = 2.9;
      ctx.beginPath();
      ctx.arc(2, -62, 16, 0, Math.PI * 2);
      ctx.stroke();

      // Expressive anime/sumi-e eye with iris highlight + angled calligraphic brow + mouth
      const isFierce = f.state === 'attack' || f.state === 'hitstun';
      ctx.fillStyle = isShadow ? '#241822' : '#FFFDF5';
      ctx.fillRect(6, -65.5, 9.5, 4.4);
      ctx.fillStyle = isShadow ? '#FF4668' : outline;
      ctx.fillRect(9.5, -65.5, 4.8, 4.4);
      // Specular eye glint dot
      ctx.fillStyle = isShadow ? '#FFD4DC' : '#FFFFFF';
      ctx.fillRect(10.3, -64.8, 1.8, 1.8);
      // Sharp upper lash & angled brow
      ctx.strokeStyle = outline;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(4, isFierce ? -69.5 : -68.5);
      ctx.lineTo(15.5, isFierce ? -65.5 : -67);
      ctx.stroke();
      // Mouth (determined line / battle shout on attack)
      ctx.lineWidth = 1.9;
      if (isFierce && f.state === 'attack') {
        ctx.fillStyle = '#6E1E1A';
        ctx.fillRect(8, -55.5, 5.5, 3.2);
        ctx.strokeRect(8, -55.5, 5.5, 3.2);
      } else {
        ctx.beginPath();
        ctx.moveTo(7, -54);
        ctx.lineTo(13, -54.5);
        ctx.stroke();
      }
      ctx.restore();

      // Distinctive Fighter Headgear (cel-shaded + rim-lit!)
      if (f.data.headgear === 'headband') {
        // KAZE: Layered spiky wind-swept sumi hair + glossy sheen + vermilion hachimaki + etched brass plate
        ctx.save();
        const hairGrad = ctx.createLinearGradient(-16, -88, 18, -64);
        hairGrad.addColorStop(0, '#302C2A');
        hairGrad.addColorStop(0.55, '#181614');
        hairGrad.addColorStop(1, '#0F0E0D');
        ctx.fillStyle = hitFlash ? '#FFF7E8' : hairGrad;
        ctx.strokeStyle = outline;
        ctx.lineWidth = 2.3;
        ctx.beginPath();
        ctx.arc(0, -66, 16.5, Math.PI * 0.92, Math.PI * 2.15);
        ctx.lineTo(21, -73);
        ctx.lineTo(13.5, -78.5);
        ctx.lineTo(19, -84.5);
        ctx.lineTo(5, -84.5);
        ctx.lineTo(-4.5, -90.5);
        ctx.lineTo(-12, -81);
        ctx.lineTo(-23, -77.5);
        ctx.lineTo(-16, -69);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Cel hair specular highlight + backlight rim
        if (!hitFlash) {
          ctx.strokeStyle = hexAlpha(rimColor, 0.62);
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(-4, -88.5);
          ctx.lineTo(5, -83.5);
          ctx.lineTo(17, -83.5);
          ctx.stroke();
          ctx.strokeStyle = 'rgba(244, 236, 220, 0.32)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(-10, -77);
          ctx.lineTo(6, -79);
          ctx.stroke();
        }
        // Vermilion hachimaki with cel highlight + brass forehead plate
        ctx.fillStyle = bodyBase;
        ctx.strokeStyle = outline;
        ctx.lineWidth = 2.3;
        ctx.fillRect(-15.5, -73, 33.5, 6.8);
        if (!hitFlash) {
          ctx.fillStyle = bodyDark;
          ctx.fillRect(-15.5, -73, 14, 6.8);
        }
        ctx.strokeRect(-15.5, -73, 33.5, 6.8);
        // Gleaming gold forehead badge
        ctx.fillStyle = accentLit;
        ctx.fillRect(4.5, -72, 9.5, 4.8);
        ctx.strokeStyle = outline;
        ctx.lineWidth = 1.2;
        ctx.strokeRect(4.5, -72, 9.5, 4.8);
        ctx.restore();
      } else if (f.data.headgear === 'strawhat') {
        // TETSU: Dramatic under-brim face shadow + piercing glowing gold eye + 3-tone conical bamboo kasa!
        ctx.save();
        // Heavy shadow cast across upper face
        ctx.fillStyle = 'rgba(18, 16, 14, 0.72)';
        ctx.beginPath();
        ctx.arc(2, -63, 15.8, Math.PI * 1.02, Math.PI * 2.02);
        ctx.closePath();
        ctx.fill();
        // Piercing amber eye glow beneath brim!
        ctx.fillStyle = '#FFE285';
        ctx.fillRect(8.5, -64.5, 6, 2.8);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(10.5, -64.2, 2.2, 1.8);

        // Dark underside brim ellipse
        ctx.fillStyle = '#2A2016';
        ctx.beginPath();
        ctx.ellipse(2, -67.5, 36, 5.2, 0, 0, Math.PI * 2);
        ctx.fill();

        // Conical kasa straw hat with 3-step cel gradient (lit front, warm mid, deep shadow rear)
        ctx.beginPath();
        ctx.moveTo(-39, -68);
        ctx.quadraticCurveTo(2, -74.5, 43, -68);
        ctx.lineTo(2, -95.5);
        ctx.closePath();

        const hatGrad = ctx.createLinearGradient(-34, -80, 38, -74);
        hatGrad.addColorStop(0, '#8E7142');
        hatGrad.addColorStop(0.45, '#C8A866');
        hatGrad.addColorStop(0.82, '#E6CE90');
        hatGrad.addColorStop(1, '#F3DFAA');
        ctx.fillStyle = hitFlash ? '#FFF7E8' : hatGrad;
        ctx.fill();

        // Clipped cel shadow half + woven straw ribs + sunlit rim edge
        ctx.save();
        ctx.clip();
        if (!hitFlash) {
          ctx.fillStyle = 'rgba(56, 40, 20, 0.34)';
          ctx.beginPath();
          ctx.moveTo(-42, -66);
          ctx.lineTo(2, -96);
          ctx.lineTo(-4, -66);
          ctx.closePath();
          ctx.fill();

          // Concentric woven reed rings
          ctx.strokeStyle = 'rgba(72, 52, 26, 0.38)';
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.moveTo(-26, -76);
          ctx.quadraticCurveTo(2, -80, 30, -76);
          ctx.moveTo(-16, -84);
          ctx.quadraticCurveTo(2, -87, 20, -84);
          ctx.stroke();

          // Radial reed ribs
          ctx.strokeStyle = 'rgba(62, 44, 22, 0.55)';
          ctx.lineWidth = 1.4;
          for (const rx of [-28, -16, -4, 8, 20, 31]) {
            ctx.beginPath();
            ctx.moveTo(2, -94);
            ctx.lineTo(rx, -69);
            ctx.stroke();
          }
          // Luminous sunlit rim on right slope of hat
          ctx.strokeStyle = hexAlpha(rimColor, 0.78);
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(2, -94);
          ctx.lineTo(41, -69);
          ctx.stroke();
        }
        ctx.restore();

        ctx.strokeStyle = outline;
        ctx.lineWidth = 3.0;
        ctx.stroke();

        // Dark bamboo crown cap
        ctx.fillStyle = '#3B2B1E';
        ctx.beginPath();
        ctx.arc(2, -93.5, 4.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else if (f.data.headgear === 'scarf') {
        // HOTARU: Contoured kunoichi cowl + crimson charm band + cel-shaded mask with pleats & fierce gold eye glint
        ctx.save();
        const cowlGrad = ctx.createLinearGradient(-16, -78, 16, -56);
        cowlGrad.addColorStop(0, '#2B2B33');
        cowlGrad.addColorStop(0.55, '#17171D');
        cowlGrad.addColorStop(1, '#0F0F13');
        ctx.fillStyle = hitFlash ? '#FFF7E8' : cowlGrad;
        ctx.strokeStyle = outline;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, -64, 17.8, Math.PI * 0.82, Math.PI * 2.22);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Backlight rim on hood crown
        if (!hitFlash) {
          ctx.strokeStyle = hexAlpha(rimColor, 0.55);
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.arc(0, -64, 16.4, -1.6, -0.2);
          ctx.stroke();
        }

        // Crimson forehead ribbon with gold ornament
        ctx.fillStyle = accentBase;
        ctx.fillRect(-13.5, -73.5, 29, 4.8);
        ctx.fillStyle = '#F2C96B';
        ctx.fillRect(6, -73.2, 6, 4.2);

        // Sharp golden eye glint over mask
        if (!hitFlash) {
          ctx.fillStyle = '#E8B84B';
          ctx.fillRect(10.2, -64.8, 3.2, 3.2);
        }

        // Sculpted cel-shaded ochre kunoichi face mask
        const maskGrad = ctx.createLinearGradient(-14, -60, 18, -47);
        maskGrad.addColorStop(0, bodyDark);
        maskGrad.addColorStop(0.55, bodyBase);
        maskGrad.addColorStop(1, bodyLit);
        ctx.fillStyle = maskGrad;
        ctx.beginPath();
        ctx.moveTo(-14.5, -59.5);
        ctx.lineTo(18, -60.5);
        ctx.lineTo(17, -47);
        ctx.quadraticCurveTo(2, -45, -14, -47.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Cloth pleat creases on mask
        if (!hitFlash) {
          ctx.strokeStyle = 'rgba(20, 18, 16, 0.36)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(-9, -55.5);
          ctx.quadraticCurveTo(4, -54, 15, -55.5);
          ctx.moveTo(-7, -51);
          ctx.quadraticCurveTo(4, -50, 13.5, -51.5);
          ctx.stroke();
        }
        ctx.restore();
      } else if (f.data.headgear === 'kitsune') {
        // SUZAKU: Long flowing dark shrine hair + sculpted cel-shaded porcelain Kitsune fox mask!
        ctx.save();
        // Flowing ink-black hair locks behind mask
        const hairSway = Math.sin(t * 0.14) * 2.5;
        ctx.fillStyle = '#181614';
        ctx.strokeStyle = outline;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(-13, -72);
        ctx.quadraticCurveTo(-26 - hairSway, -52, -17 - hairSway, -30);
        ctx.quadraticCurveTo(-8, -38, -3, -44);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Sculpted porcelain Kitsune fox mask with cel-shaded cheek facet
        const maskGrad = ctx.createLinearGradient(-12, -88, 22, -52);
        if (isShadow) {
          maskGrad.addColorStop(0, '#1B1722');
          maskGrad.addColorStop(0.52, '#2B2433');
          maskGrad.addColorStop(1, '#3F3448');
        } else {
          maskGrad.addColorStop(0, '#DED4C2');
          maskGrad.addColorStop(0.52, '#F7F1E4');
          maskGrad.addColorStop(1, '#FFFFFF');
        }
        ctx.fillStyle = hitFlash ? '#FFF7E8' : maskGrad;
        ctx.strokeStyle = outline;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(-12.5, -74);
        ctx.lineTo(-6.5, -95.5);
        ctx.lineTo(3, -76.5);
        ctx.lineTo(13.5, -95.5);
        ctx.lineTo(18.5, -72);
        ctx.lineTo(22, -55);
        ctx.lineTo(6, -45.5);
        ctx.lineTo(-10.5, -56);
        ctx.closePath();
        ctx.fill();

        // Soft cel-shadow on back cheek of mask
        if (!hitFlash) {
          ctx.fillStyle = 'rgba(130, 118, 102, 0.28)';
          ctx.beginPath();
          ctx.moveTo(-12, -74);
          ctx.lineTo(-1, -74);
          ctx.lineTo(1, -48);
          ctx.lineTo(-10, -56);
          ctx.closePath();
          ctx.fill();
        }
        ctx.stroke();

        // Inner ear crimson wash
        ctx.fillStyle = '#C82820';
        ctx.beginPath();
        ctx.moveTo(-8.5, -77);
        ctx.lineTo(-5.5, -89.5);
        ctx.lineTo(-1, -78);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(8, -77);
        ctx.lineTo(12.5, -89.5);
        ctx.lineTo(15.5, -76);
        ctx.closePath();
        ctx.fill();

        // Slanted fierce fox eye + golden iris glint + vermilion brow & cheek whiskers + gold diamond seal
        ctx.fillStyle = '#141210';
        ctx.beginPath();
        ctx.moveTo(5.5, -65.5);
        ctx.lineTo(16, -67.2);
        ctx.lineTo(14.5, -63.2);
        ctx.lineTo(6, -63.5);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#F2C96B';
        ctx.fillRect(10.5, -65.8, 2.8, 2.0);

        ctx.fillStyle = '#C82820';
        ctx.fillRect(5, -70, 11, 2.3);
        ctx.fillRect(10, -58.5, 7.5, 2.4);
        ctx.fillRect(11.5, -54.5, 5.5, 2.2);

        ctx.fillStyle = '#E8B84B';
        ctx.beginPath();
        ctx.moveTo(6.5, -78);
        ctx.lineTo(10, -73.5);
        ctx.lineTo(6.5, -69);
        ctx.lineTo(3, -73.5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else if (f.data.headgear === 'snowveil') {
        // YUKI: Flowing cel-shaded silver-white hair + snow-silk hairband + ornate ice-crystal crescent kanzashi hairpin!
        ctx.save();
        const hairSway = Math.sin(t * 0.14) * 3.0;
        // Long twin sweeping silver-white hair locks flowing behind shoulder
        const sHairGrad = ctx.createLinearGradient(-28, -76, 10, -28);
        if (isShadow) {
          sHairGrad.addColorStop(0, '#443B50');
          sHairGrad.addColorStop(0.55, '#251F2E');
          sHairGrad.addColorStop(1, '#14111A');
        } else {
          sHairGrad.addColorStop(0, '#FFFFFF');
          sHairGrad.addColorStop(0.55, '#DDECF7');
          sHairGrad.addColorStop(1, '#9ABED8');
        }
        ctx.fillStyle = hitFlash ? '#FFF7E8' : sHairGrad;
        ctx.strokeStyle = outline;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(-10, -75);
        ctx.quadraticCurveTo(-29 - hairSway, -54, -22 - hairSway * 1.1, -24);
        ctx.quadraticCurveTo(-12 - hairSway * 0.5, -34, -6, -42);
        ctx.quadraticCurveTo(-15 - hairSway * 0.6, -28, -9 - hairSway * 0.4, -18);
        ctx.quadraticCurveTo(0, -34, 2, -48);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Sleek snow-white hair crown & side bangs framing face
        ctx.fillStyle = hitFlash ? '#FFF7E8' : sHairGrad;
        ctx.beginPath();
        ctx.arc(0, -66, 17, Math.PI * 0.88, Math.PI * 2.12);
        ctx.lineTo(18, -68);
        ctx.quadraticCurveTo(10, -74, 2, -73);
        ctx.lineTo(-4, -60);
        ctx.lineTo(-10, -69);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Elevated winter chignon bun at upper-back crown
        ctx.beginPath();
        ctx.arc(-11, -78, 8.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Ice-blue silk ribbon band wrapping crown
        ctx.fillStyle = isShadow ? '#B82542' : '#3C7CA8';
        ctx.beginPath();
        ctx.moveTo(-16, -73);
        ctx.quadraticCurveTo(2, -77, 17, -71);
        ctx.lineTo(16, -67);
        ctx.quadraticCurveTo(2, -72.5, -15, -69);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Ornate diagonal Ice-Crystal Crescent Kanzashi Hairpin + dangling frost tassel
        ctx.strokeStyle = outline;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(-25, -88);
        ctx.lineTo(4, -71);
        ctx.stroke();
        ctx.strokeStyle = isShadow ? '#FF6B88' : '#9CE0FF';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Crystalline snow-blossom ornament on kanzashi tip
        ctx.fillStyle = isShadow ? '#E04868' : '#D6F3FF';
        ctx.strokeStyle = outline;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(-25, -96);
        ctx.lineTo(-20, -88);
        ctx.lineTo(-25, -80);
        ctx.lineTo(-30, -88);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Dangling pale-cyan silk charm tassel
        ctx.strokeStyle = isShadow ? '#C92B4A' : '#7EC4E8';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(-25, -81);
        ctx.quadraticCurveTo(-28 - hairSway * 0.5, -72, -24 - hairSway * 0.7, -64);
        ctx.stroke();

        // Cool glacier-blue iris highlight over eye
        if (!hitFlash) {
          ctx.fillStyle = isShadow ? '#FF4668' : '#56B4E8';
          ctx.fillRect(10.0, -65.2, 3.6, 3.6);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(10.4, -64.8, 1.6, 1.6);
        }
        ctx.restore();
      } else if (f.data.headgear === 'tonsure') {
        // GENJO: Shaved ascetic monk crown + braided temple fillet + 6-dot ordination marks + vermilion dharma bindu!
        ctx.save();
        // Subtle polished crown highlight on shaved head
        if (!hitFlash) {
          ctx.fillStyle = isShadow ? 'rgba(220, 180, 196, 0.22)' : 'rgba(255, 250, 232, 0.52)';
          ctx.beginPath();
          ctx.ellipse(5, -72, 6.2, 3.2, -0.35, 0, Math.PI * 2);
          ctx.fill();
        }
        // Braided gold/crimson ascetic forehead cord (with side knot)
        ctx.fillStyle = isShadow ? '#B82542' : '#E6A83A';
        ctx.strokeStyle = outline;
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(-14.5, -69.5);
        ctx.quadraticCurveTo(2, -73.5, 17, -69);
        ctx.lineTo(16.5, -66.2);
        ctx.quadraticCurveTo(2, -70.2, -14, -66.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Center vermilion lotus-petal dharma seal on forehead
        ctx.fillStyle = isShadow ? '#FF4668' : '#C82820';
        ctx.beginPath();
        ctx.moveTo(12.5, -73.5);
        ctx.lineTo(15.2, -69.5);
        ctx.lineTo(12.5, -66.5);
        ctx.lineTo(9.8, -69.5);
        ctx.closePath();
        ctx.fill();

        // 6-dot incense ordination marks (戒疤) across upper brow
        ctx.fillStyle = isShadow ? '#FF809A' : '#5C2C1A';
        for (let d = 0; d < 3; d++) {
          ctx.beginPath();
          ctx.arc(3 + d * 3.6, -74.2 + d * 0.4, 1.05, 0, Math.PI * 2);
          ctx.fill();
        }

        // Sculpted golden-amber ear ornament + stern bushy monk brow + amber iris
        ctx.fillStyle = isShadow ? '#C92B4A' : '#E8B84B';
        ctx.beginPath();
        ctx.arc(-5, -57, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        if (!hitFlash) {
          ctx.fillStyle = isShadow ? '#FF4668' : '#E8A428';
          ctx.fillRect(10.0, -65.2, 3.6, 3.6);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(10.4, -64.8, 1.5, 1.5);
        }
        ctx.restore();
      } else if (f.data.headgear === 'kanzashi') {
        // TSUBAKI: Glossy raven-black Edo noble chignon bun + twin gilded kanzashi hairpins + camellia ornament!
        ctx.save();
        const hairSway = Math.sin(t * 0.14) * 2.2;
        const hairCol = isShadow ? '#150F1A' : '#1D1820';

        // Sculpted glossy raven hair sweep + high court chignon bun (shimada)
        ctx.fillStyle = hitFlash ? '#FFF7E8' : hairCol;
        ctx.strokeStyle = outline;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(-8, -77, 10.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(-15, -62);
        ctx.quadraticCurveTo(-17, -79, 2, -82);
        ctx.quadraticCurveTo(17, -80, 17, -69);
        ctx.quadraticCurveTo(8, -72, 0, -68);
        ctx.quadraticCurveTo(-8, -62, -15, -62);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Trailing side lock behind ear
        ctx.beginPath();
        ctx.moveTo(-14, -61);
        ctx.quadraticCurveTo(-20 - hairSway * 0.4, -49, -15 - hairSway * 0.6, -40);
        ctx.lineTo(-9, -46);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Glossy cel hair sheen crescent
        if (!hitFlash) {
          ctx.strokeStyle = isShadow ? 'rgba(224, 82, 112, 0.55)' : 'rgba(255, 210, 228, 0.48)';
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.arc(-7, -78, 6.0, -2.4, -0.6);
          ctx.stroke();
        }

        // Twin crossed gilded kanzashi hairpins piercing the chignon
        ctx.strokeStyle = outline;
        ctx.lineWidth = 5.0;
        ctx.beginPath();
        ctx.moveTo(-24, -85);
        ctx.lineTo(8, -70);
        ctx.moveTo(-20, -67);
        ctx.lineTo(5, -88);
        ctx.stroke();
        ctx.strokeStyle = isShadow ? '#FF6B88' : '#F2C65A';
        ctx.lineWidth = 2.4;
        ctx.stroke();

        // 5-petal Camellia blossom hair clasp on temple
        const fx = -3;
        const fy = -74;
        ctx.fillStyle = hitFlash ? '#FFF7E8' : isShadow ? '#C92B4A' : '#E55B88';
        ctx.strokeStyle = outline;
        ctx.lineWidth = 1.5;
        for (let p = 0; p < 5; p++) {
          const ang = (p * Math.PI * 2) / 5;
          ctx.beginPath();
          ctx.arc(fx + Math.cos(ang) * 4.2, fy + Math.sin(ang) * 4.2, 3.0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.fillStyle = isShadow ? '#FF90A8' : '#FFE084';
        ctx.beginPath();
        ctx.arc(fx, fy, 2.6, 0, Math.PI * 2);
        ctx.fill();

        // Dangling pink silk kanzashi tassel
        ctx.strokeStyle = isShadow ? '#FF5E7E' : '#F29BB8';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(-17, -75);
        ctx.quadraticCurveTo(-22 - hairSway * 0.5, -66, -19 - hairSway * 0.7, -57);
        ctx.stroke();

        // Vivid camellia-rose iris highlight
        if (!hitFlash) {
          ctx.fillStyle = isShadow ? '#FF4668' : '#D94878';
          ctx.fillRect(10.0, -65.2, 3.6, 3.6);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(10.4, -64.8, 1.5, 1.5);
        }
        ctx.restore();
      } else if (f.data.headgear === 'kabuto') {
        // GIN: Obsidian Samurai Archer Kabuto Helmet + Layered Shikoro Neck Guard + Gleaming Silver Crescent Moon Crest!
        ctx.save();
        // Layered neck guard (shikoro) fanning down back of helmet
        ctx.fillStyle = hitFlash ? '#FFF7E8' : isShadow ? '#1B1420' : '#252A33';
        ctx.strokeStyle = outline;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(-14, -65);
        ctx.lineTo(-24, -50);
        ctx.lineTo(-8, -50);
        ctx.lineTo(-4, -63);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        if (!hitFlash) {
          ctx.strokeStyle = isShadow ? '#E05270' : '#DCE6F2';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(-21, -55);
          ctx.lineTo(-9, -55);
          ctx.stroke();
        }

        // Riveted obsidian kabuto bowl + armored visor (mabizashi)
        const helmGrad = ctx.createLinearGradient(-16, -84, 18, -64);
        if (isShadow) {
          helmGrad.addColorStop(0, '#362436');
          helmGrad.addColorStop(0.55, '#1D1522');
          helmGrad.addColorStop(1, '#100B14');
        } else {
          helmGrad.addColorStop(0, '#505968');
          helmGrad.addColorStop(0.5, '#2C323C');
          helmGrad.addColorStop(1, '#161A20');
        }
        ctx.fillStyle = hitFlash ? '#FFF7E8' : helmGrad;
        ctx.beginPath();
        ctx.arc(1, -67, 17.5, Math.PI * 0.96, Math.PI * 2.02);
        ctx.lineTo(20, -67);
        ctx.quadraticCurveTo(4, -71, -16, -65);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Silver visor rim highlight
        if (!hitFlash) {
          ctx.strokeStyle = isShadow ? '#FF5E7E' : '#E8F0F8';
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.moveTo(-12, -68);
          ctx.quadraticCurveTo(4, -72.5, 19, -68);
          ctx.stroke();
        }

        // Dramatic Sweeping Silver Crescent Moon Crest (Maedate) rising boldly from forehead!
        const crestGrad = ctx.createLinearGradient(-12, -98, 22, -74);
        if (isShadow) {
          crestGrad.addColorStop(0, '#FF7A94');
          crestGrad.addColorStop(0.5, '#C92B4A');
          crestGrad.addColorStop(1, '#681226');
        } else {
          crestGrad.addColorStop(0, '#FFFFFF');
          crestGrad.addColorStop(0.5, '#DCE6F2');
          crestGrad.addColorStop(1, '#8FA3B8');
        }
        ctx.fillStyle = hitFlash ? '#FFF7E8' : crestGrad;
        ctx.strokeStyle = outline;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(8, -73);
        ctx.quadraticCurveTo(22, -82, 24, -99);
        ctx.quadraticCurveTo(16, -86, 5, -79);
        ctx.quadraticCurveTo(-6, -85, -14, -95);
        ctx.quadraticCurveTo(-10, -79, 3, -72);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Dark armored half-mask cheek guard (menpo) & cool silver-moon samurai iris
        ctx.fillStyle = hitFlash ? '#FFF7E8' : isShadow ? '#1B1420' : '#262B34';
        ctx.beginPath();
        ctx.moveTo(4, -57);
        ctx.lineTo(15.5, -57);
        ctx.lineTo(14.5, -51);
        ctx.lineTo(3, -51);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        if (!hitFlash) {
          ctx.fillStyle = isShadow ? '#FF4668' : '#C8E2FF';
          ctx.fillRect(10.0, -65.2, 3.8, 3.4);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(10.6, -64.8, 1.5, 1.5);
        }
        ctx.restore();
      }

      // === 4. LEAD ARM, DRAPED SLEEVE & WEAPON ===
      ctx.save();
      ctx.translate(8, -36);
      ctx.rotate(armAngle);
      ctx.strokeStyle = outline;
      ctx.lineWidth = 2.9;

      // Tapered cel-shaded kimono/shinobi sleeve with subtle lower drape & rim light
      ctx.beginPath();
      ctx.moveTo(-6, -7);
      ctx.lineTo(26.5, -6.5);
      ctx.lineTo(26.5, 7.5);
      ctx.quadraticCurveTo(10, 12.5, -6, 10.5);
      ctx.closePath();
      const slvGrad = ctx.createLinearGradient(0, -7, 0, 11);
      slvGrad.addColorStop(0, bodyLit);
      slvGrad.addColorStop(0.55, bodyBase);
      slvGrad.addColorStop(1, bodyDark);
      ctx.fillStyle = slvGrad;
      ctx.fill();
      if (!hitFlash) {
        // Rim light along upper arm edge
        ctx.strokeStyle = hexAlpha(rimColor, 0.7);
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(-3, -5.8);
        ctx.lineTo(24, -5.5);
        ctx.stroke();
      }
      ctx.strokeStyle = outline;
      ctx.lineWidth = 2.9;
      ctx.stroke();

      // Wrist cuff / kote wrap trim
      ctx.fillStyle = accentBase;
      ctx.fillRect(19.5, -6.5, 5.8, 14);
      ctx.strokeRect(19.5, -6.5, 5.8, 14);

      // Sculpted Fist with knuckle shadow
      ctx.fillStyle = skinBase;
      ctx.beginPath();
      ctx.arc(28, 0, 6.5, 0, Math.PI * 2);
      ctx.fill();
      if (!hitFlash) {
        ctx.fillStyle = skinShadow;
        ctx.beginPath();
        ctx.arc(27, 2, 5.2, 0.2, Math.PI - 0.1);
        ctx.fill();
      }
      ctx.stroke();

      // Weapon held in fist (upgraded cel-metallic craftsmanship!)
      ctx.save();
      ctx.translate(28, 0);
      ctx.rotate(weaponAngle - armAngle);
      this.drawWeapon(ctx, f.data.weapon, pal, rimColor, t, isShadow);
      ctx.restore();

      ctx.restore(); // arm
      ctx.restore(); // torso

      // === 5. GUARD / MIKIRI PARRY SHIMMERING CALLIGRAPHIC BARRIER ===
      if (f.state === 'block' || f.parryTimer > 0) {
        ctx.save();
        const shieldY = f.crouching ? -46 : -68;
        if (f.parryTimer > 0) {
          // Luminous radiant Mikiri golden crescent aura + twin calligraphic arcs
          const pGlow = ctx.createRadialGradient(26, shieldY, 8, 26, shieldY, 64);
          pGlow.addColorStop(0, 'rgba(255, 245, 200, 0.55)');
          pGlow.addColorStop(0.55, 'rgba(232, 184, 75, 0.28)');
          pGlow.addColorStop(1, 'rgba(232, 184, 75, 0)');
          ctx.fillStyle = pGlow;
          ctx.beginPath();
          ctx.arc(26, shieldY, 64, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = '#FFF9E2';
          ctx.lineWidth = 8.5;
          ctx.globalAlpha = 0.92;
          ctx.beginPath();
          ctx.arc(24, shieldY, 46, -1.32, 1.32);
          ctx.stroke();

          ctx.strokeStyle = '#E8B84B';
          ctx.lineWidth = 4.5;
          ctx.globalAlpha = 1;
          ctx.beginPath();
          ctx.arc(24, shieldY, 39, -1.18, 1.18);
          ctx.stroke();

          ctx.strokeStyle = '#C82820';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(24, shieldY, 52, -0.95, 0.95);
          ctx.stroke();
        } else {
          ctx.strokeStyle = '#1E3A52';
          ctx.lineWidth = 5;
          ctx.globalAlpha = 0.72;
          ctx.beginPath();
          ctx.arc(24, shieldY, 41, -1.08, 1.08);
          ctx.stroke();
          ctx.strokeStyle = '#DCE8EE';
          ctx.lineWidth = 2;
          ctx.globalAlpha = 0.7;
          ctx.beginPath();
          ctx.arc(24, shieldY, 44, -0.88, 0.88);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Guard Break dizzy kanji above head
      if (f.guardBreakTimer > 0) {
        ctx.save();
        ctx.scale(f.facing, 1);
        ctx.fillStyle = '#141210';
        ctx.font = 'bold 26px serif';
        ctx.textAlign = 'center';
        const wobble = Math.sin(t * 0.4) * 10;
        ctx.fillText('暈', wobble + 2, -146);
        ctx.fillStyle = '#C82820';
        ctx.fillText('暈', wobble, -148);
        ctx.restore();
      }

      ctx.restore();
    }

    drawCloth(ctx, f, rimColor, palOverride) {
      if (!f.cloth || f.cloth.length < 2) return;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const px = (i) => f.x + (f.cloth[i].x - f.x) * VISUAL_SCALE;
      const py = (i) => f.y + (f.cloth[i].y - f.y) * VISUAL_SCALE;
      const isScarf = f.data.headgear === 'scarf';
      const activePal = palOverride || f.data.palette;
      const baseCol = isScarf ? activePal.primary : activePal.accent;

      // Smooth quadratic cloth path
      const tracePath = () => {
        ctx.beginPath();
        ctx.moveTo(px(0), py(0));
        for (let i = 1; i < f.cloth.length - 1; i++) {
          const mx = (px(i) + px(i + 1)) * 0.5;
          const my = (py(i) + py(i + 1)) * 0.5;
          ctx.quadraticCurveTo(px(i), py(i), mx, my);
        }
        const last = f.cloth.length - 1;
        ctx.lineTo(px(last), py(last));
      };

      // Outer sumi-e ink silhouette border
      tracePath();
      ctx.strokeStyle = '#141210';
      ctx.lineWidth = (isScarf ? 14 : 9.8);
      ctx.stroke();

      // Main cel-shaded cloth pigment
      tracePath();
      ctx.strokeStyle = shadeHex(baseCol, -0.18);
      ctx.lineWidth = isScarf ? 10.2 : 6.8;
      ctx.stroke();

      // Lit upper crest band
      ctx.save();
      ctx.translate(0, -1.5);
      tracePath();
      ctx.strokeStyle = shadeHex(baseCol, 0.22);
      ctx.lineWidth = isScarf ? 5.2 : 3.2;
      ctx.stroke();
      ctx.restore();

      // Subtle rim highlight along cloth edge
      ctx.save();
      ctx.translate(0, -2.5);
      tracePath();
      ctx.strokeStyle = hexAlpha(rimColor || '#FFF4D4', 0.45);
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();

      ctx.restore();
    }

    drawWeapon(ctx, weapon, pal, rimColor, t, isShadow) {
      ctx.strokeStyle = '#141210';
      ctx.lineWidth = 2.4;
      if (weapon === 'katana') {
        // Wrapped hilt (tsuka) with diamond tsuka-ito & ornate gold tsuba + habaki collar
        ctx.fillStyle = '#1A1816';
        ctx.fillRect(-19, -3.4, 21, 6.8);
        ctx.strokeRect(-19, -3.4, 21, 6.8);
        ctx.fillStyle = pal.accent;
        for (let hx = -16; hx <= -3; hx += 4.2) {
          ctx.beginPath();
          ctx.moveTo(hx, 0);
          ctx.lineTo(hx + 2, -2.4);
          ctx.lineTo(hx + 4, 0);
          ctx.lineTo(hx + 2, 2.4);
          ctx.closePath();
          ctx.fill();
        }
        // Gold tsuba guard & habaki blade collar
        ctx.fillStyle = '#E8B84B';
        ctx.fillRect(1, -10, 4.8, 20);
        ctx.strokeRect(1, -10, 4.8, 20);
        ctx.fillStyle = '#C9963B';
        ctx.fillRect(5.8, -3.6, 5, 7.2);
        ctx.strokeRect(5.8, -3.6, 5, 7.2);

        // Dual-tone cel-shaded curved steel blade
        const bladeGrad = ctx.createLinearGradient(8, -6, 86, 4);
        bladeGrad.addColorStop(0, '#D4DAE0');
        bladeGrad.addColorStop(0.5, '#F5F4F0');
        bladeGrad.addColorStop(1, '#FFFFFF');
        ctx.fillStyle = bladeGrad;
        ctx.beginPath();
        ctx.moveTo(10, -3.3);
        ctx.quadraticCurveTo(50, -7.2, 90, -1.6);
        ctx.lineTo(81.5, 4.4);
        ctx.quadraticCurveTo(46, 1.3, 10, 3.3);
        ctx.closePath();
        ctx.fill();

        // Dark cel-shaded spine (mune) along upper half
        ctx.fillStyle = 'rgba(72, 82, 96, 0.42)';
        ctx.beginPath();
        ctx.moveTo(10, -3.2);
        ctx.quadraticCurveTo(50, -7.0, 88, -1.6);
        ctx.quadraticCurveTo(50, -2.2, 10, -0.4);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 2.3;
        ctx.beginPath();
        ctx.moveTo(10, -3.3);
        ctx.quadraticCurveTo(50, -7.2, 90, -1.6);
        ctx.lineTo(81.5, 4.4);
        ctx.quadraticCurveTo(46, 1.3, 10, 3.3);
        ctx.closePath();
        ctx.stroke();

        // Luminous scalloped hamon temper edge
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(12, 2.0);
        ctx.quadraticCurveTo(48, 0.3, 81, 2.8);
        ctx.stroke();
      } else if (weapon === 'kanabo') {
        // Massive cel-faceted iron studded war-club
        ctx.fillStyle = '#4A3728';
        ctx.fillRect(-22, -4.2, 32, 8.4);
        ctx.strokeRect(-22, -4.2, 32, 8.4);
        ctx.fillStyle = '#E8B84B';
        ctx.fillRect(-22, -4.8, 5.5, 9.6);
        ctx.fillRect(5, -4.8, 5.5, 9.6);

        const clubGrad = ctx.createLinearGradient(10, -14, 10, 14);
        clubGrad.addColorStop(0, '#5A626E');
        clubGrad.addColorStop(0.42, '#343A44');
        clubGrad.addColorStop(1, '#181B20');
        ctx.fillStyle = clubGrad;
        ctx.beginPath();
        ctx.moveTo(10, -5.8);
        ctx.lineTo(96, -14);
        ctx.lineTo(104, 0);
        ctx.lineTo(96, 14);
        ctx.lineTo(10, 5.8);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Crisp metallic facet sheen & rim edge
        ctx.strokeStyle = 'rgba(235, 242, 250, 0.45)';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(14, -2.5);
        ctx.lineTo(95, -6.5);
        ctx.stroke();

        // 3D-shaded brass studs (3 rows)
        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 1.2;
        for (let sx = 24; sx <= 88; sx += 16) {
          for (const sy of [-14.2, -2.5, 9.2]) {
            ctx.fillStyle = '#E8B84B';
            ctx.fillRect(sx - 2.4, sy, 5.2, 5.2);
            ctx.fillStyle = '#FFF4C8';
            ctx.fillRect(sx - 1.6, sy + 0.6, 2, 1.8);
            ctx.strokeRect(sx - 2.4, sy, 5.2, 5.2);
          }
        }
      } else if (weapon === 'kunai') {
        // Braided ring pommel + animated crimson ribbon + diamond-beveled steel blade
        const ribWave = Math.sin((t || 0) * 0.22) * 3;
        ctx.strokeStyle = '#C82820';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(-19, 0);
        ctx.quadraticCurveTo(-28, -5 + ribWave, -36, 3 - ribWave * 0.5);
        ctx.stroke();
        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(-14, 0, 5.2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#262426';
        ctx.fillRect(-9, -2.6, 9, 5.2);

        // Diamond split-tone steel blade
        ctx.fillStyle = '#F6F4EE';
        ctx.beginPath();
        ctx.moveTo(0, -6.8);
        ctx.lineTo(47, 0);
        ctx.lineTo(0, 6.8);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(76, 86, 102, 0.48)';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(46, 0);
        ctx.lineTo(0, 6.5);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 2.3;
        ctx.beginPath();
        ctx.moveTo(0, -6.8);
        ctx.lineTo(47, 0);
        ctx.lineTo(0, 6.8);
        ctx.closePath();
        ctx.stroke();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(4, -4.5);
        ctx.lineTo(41, -0.5);
        ctx.stroke();
      } else if (weapon === 'naginata') {
        // Lacquered hardwood pole with gold ferrules, lush crimson tassel & cel-shaded curved glaive
        const poleGrad = ctx.createLinearGradient(0, -4, 0, 4);
        poleGrad.addColorStop(0, '#5A3D2E');
        poleGrad.addColorStop(1, '#261811');
        ctx.fillStyle = poleGrad;
        ctx.fillRect(-44, -3.6, 114, 7.2);
        ctx.strokeRect(-44, -3.6, 114, 7.2);
        ctx.fillStyle = '#F0C45C';
        ctx.fillRect(-44, -4.2, 7.5, 8.4);
        ctx.fillRect(62, -4.8, 8.5, 9.6);
        ctx.strokeRect(62, -4.8, 8.5, 9.6);

        // Swaying multi-strand crimson tassel
        const tSway = Math.sin((t || 0) * 0.16) * 2.5;
        ctx.fillStyle = '#C82820';
        ctx.beginPath();
        ctx.moveTo(68, 2);
        ctx.lineTo(51 + tSway, 22);
        ctx.lineTo(63 + tSway * 0.6, 16);
        ctx.lineTo(75 + tSway * 0.4, 20);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Sweeping curved cel-shaded steel glaive
        const glvGrad = ctx.createLinearGradient(70, -10, 136, 6);
        glvGrad.addColorStop(0, '#D6DCE2');
        glvGrad.addColorStop(0.55, '#F8F6F0');
        glvGrad.addColorStop(1, '#FFFFFF');
        ctx.fillStyle = glvGrad;
        ctx.beginPath();
        ctx.moveTo(70, -4.2);
        ctx.quadraticCurveTo(106, -13, 138, -4.6);
        ctx.quadraticCurveTo(111, 8.2, 70, 5.2);
        ctx.closePath();
        ctx.fill();
        // Darker fuller shadow on spine
        ctx.fillStyle = 'rgba(72, 82, 96, 0.4)';
        ctx.beginPath();
        ctx.moveTo(70, -4.0);
        ctx.quadraticCurveTo(106, -12.6, 135, -4.6);
        ctx.quadraticCurveTo(105, -4.5, 70, -0.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Razor edge highlight
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(74, 3.2);
        ctx.quadraticCurveTo(108, 4.8, 133, -3.5);
        ctx.stroke();
      } else if (weapon === 'frost_naginata') {
        // YUKI: Frost-Crescent Naginata (氷月薙刀) — indigo-ivory pole, crescent guard, fluttering ice ribbons & wide broad crescent glaive!
        const poleGrad = ctx.createLinearGradient(0, -4, 0, 4);
        if (isShadow) {
          poleGrad.addColorStop(0, '#5A4A64');
          poleGrad.addColorStop(0.5, '#292030');
          poleGrad.addColorStop(1, '#120E18');
        } else {
          poleGrad.addColorStop(0, '#DCECF8');
          poleGrad.addColorStop(0.5, '#527EA3');
          poleGrad.addColorStop(1, '#1A2D42');
        }
        ctx.fillStyle = poleGrad;
        ctx.fillRect(-46, -3.6, 114, 7.2);
        ctx.strokeRect(-46, -3.6, 114, 7.2);
        // Silver-ice ferrules & pommel spike
        ctx.fillStyle = isShadow ? '#C92B4A' : '#EBF7FF';
        ctx.fillRect(-48, -4.4, 8, 8.8);
        ctx.strokeRect(-48, -4.4, 8, 8.8);
        ctx.fillRect(60, -5.2, 8.5, 10.4);
        ctx.strokeRect(60, -5.2, 8.5, 10.4);

        // Twin fluttering pale-cyan silk sash streamers (distinct from Suzaku's crimson tassel)
        const rWave = Math.sin((t || 0) * 0.18) * 3.2;
        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 5.4;
        ctx.beginPath();
        ctx.moveTo(64, 4);
        ctx.quadraticCurveTo(50 + rWave, 16, 36 + rWave * 1.2, 23);
        ctx.stroke();
        ctx.strokeStyle = isShadow ? '#C92B4A' : '#7EC4E8';
        ctx.lineWidth = 3.0;
        ctx.stroke();
        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 4.4;
        ctx.beginPath();
        ctx.moveTo(66, 4);
        ctx.quadraticCurveTo(60 - rWave * 0.6, 17, 52 - rWave, 27);
        ctx.stroke();
        ctx.strokeStyle = isShadow ? '#FF7A94' : '#EBF8FF';
        ctx.lineWidth = 2.2;
        ctx.stroke();

        // Ornate crescent-moon crossguard collar
        ctx.fillStyle = isShadow ? '#B82542' : '#B8E4FA';
        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(69, 0, 10.5, -Math.PI * 0.45, Math.PI * 0.45, true);
        ctx.lineTo(72, 6);
        ctx.arc(71, 0, 6.2, Math.PI * 0.45, -Math.PI * 0.45, false);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Wide broad sweeping Frost-Steel Crescent Glaive (distinct broader belly & crystalline cyan sheen!)
        const frostGrad = ctx.createLinearGradient(68, -14, 144, 10);
        if (isShadow) {
          frostGrad.addColorStop(0, '#362A3E');
          frostGrad.addColorStop(0.5, '#59445F');
          frostGrad.addColorStop(1, '#A66A7E');
        } else {
          frostGrad.addColorStop(0, '#9AD4F2');
          frostGrad.addColorStop(0.45, '#E4F6FF');
          frostGrad.addColorStop(1, '#FFFFFF');
        }
        ctx.fillStyle = frostGrad;
        ctx.beginPath();
        ctx.moveTo(68, -5.0);
        ctx.quadraticCurveTo(106, -15.5, 142, -7.2);
        ctx.quadraticCurveTo(128, 8.5, 98, 10.2);
        ctx.quadraticCurveTo(80, 9.5, 68, 5.5);
        ctx.closePath();
        ctx.fill();

        // Glacier-blue cel shadow spine along upper fuller
        ctx.fillStyle = isShadow ? 'rgba(22, 14, 28, 0.65)' : 'rgba(42, 102, 152, 0.44)';
        ctx.beginPath();
        ctx.moveTo(68, -4.8);
        ctx.quadraticCurveTo(106, -15.0, 139, -7.0);
        ctx.quadraticCurveTo(108, -3.8, 68, -0.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Luminous ice-white razor edge highlight
        ctx.strokeStyle = isShadow ? '#FF7A94' : '#FFFFFF';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(73, 4.2);
        ctx.quadraticCurveTo(104, 8.8, 136, -5.4);
        ctx.stroke();
      } else if (weapon === 'shakujo') {
        // GENJO: Ringed Bronze Monk Staff (錫杖) — lacquered pole, iron spike, saffron tassel, ornate lotus arch finial & 6 jingling rings!
        const shaftGrad = ctx.createLinearGradient(0, -4.5, 0, 4.5);
        shaftGrad.addColorStop(0, isShadow ? '#4B3A4E' : '#7A4A28');
        shaftGrad.addColorStop(0.5, isShadow ? '#241C28' : '#4A2B18');
        shaftGrad.addColorStop(1, '#161116');
        ctx.fillStyle = shaftGrad;
        ctx.fillRect(-48, -3.8, 126, 7.6);
        ctx.strokeRect(-48, -3.8, 126, 7.6);

        // Forged iron butt-spike (Ishizuki)
        ctx.fillStyle = isShadow ? '#3A3242' : '#96A0AB';
        ctx.beginPath();
        ctx.moveTo(-48, -4.2);
        ctx.lineTo(-62, 0);
        ctx.lineTo(-48, 4.2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Gilded bronze ferrules & grip wraps
        const bronzeHi = isShadow ? '#E04868' : '#FFE496';
        const bronzeMid = isShadow ? '#A6203E' : '#D99B30';
        const bronzeDark = isShadow ? '#4A101E' : '#7A4E10';
        ctx.fillStyle = bronzeMid;
        ctx.fillRect(-34, -4.4, 7, 8.8);
        ctx.strokeRect(-34, -4.4, 7, 8.8);
        ctx.fillRect(68, -5.4, 11, 10.8);
        ctx.strokeRect(68, -5.4, 11, 10.8);

        // Lotus-petal collar socket at finial base
        ctx.fillStyle = bronzeHi;
        ctx.beginPath();
        ctx.moveTo(76, -8.5);
        ctx.lineTo(86, -5.5);
        ctx.lineTo(86, 5.5);
        ctx.lineTo(76, 8.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Flowing saffron/vermilion temple tassel tied beneath collar
        const sway = Math.sin((t || 0) * 0.2) * 3.5;
        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 5.4;
        ctx.beginPath();
        ctx.moveTo(73, 5);
        ctx.quadraticCurveTo(64 + sway, 18, 52 + sway * 1.1, 25);
        ctx.stroke();
        ctx.strokeStyle = isShadow ? '#C92B4A' : '#E6A83A';
        ctx.lineWidth = 3.0;
        ctx.stroke();
        ctx.strokeStyle = isShadow ? '#FF708C' : '#C82820';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(73, 5);
        ctx.quadraticCurveTo(69 - sway * 0.5, 16, 63 - sway * 0.7, 23);
        ctx.stroke();

        // Ornate Arched Shakujo Finial Hoop (Stupa crown + twin curved metal loops)
        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 7.4;
        ctx.beginPath();
        ctx.moveTo(84, -4);
        ctx.bezierCurveTo(92, -25, 126, -24, 134, 0);
        ctx.bezierCurveTo(126, 24, 92, 25, 84, 4);
        ctx.stroke();
        ctx.strokeStyle = bronzeMid;
        ctx.lineWidth = 4.2;
        ctx.stroke();
        ctx.strokeStyle = bronzeHi;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Central Stupa jewel spire inside hoop
        const spireGrad = ctx.createLinearGradient(85, -4, 130, 4);
        spireGrad.addColorStop(0, bronzeDark);
        spireGrad.addColorStop(0.5, bronzeMid);
        spireGrad.addColorStop(1, bronzeHi);
        ctx.fillStyle = spireGrad;
        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(85, -3);
        ctx.lineTo(124, 0);
        ctx.lineTo(85, 3);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Six gleaming jingling bronze rings (3 upper, 3 lower) gently vibrating with animation time
        const jingle = Math.sin((t || 0) * 0.32) * 1.6;
        const ringPositions = [
          [98, -17 + jingle * 0.4],
          [110, -19 - jingle * 0.5],
          [122, -14 + jingle * 0.6],
          [98, 17 - jingle * 0.4],
          [110, 19 + jingle * 0.5],
          [122, 14 - jingle * 0.6],
        ];
        for (let r = 0; r < ringPositions.length; r++) {
          const rx = ringPositions[r][0];
          const ry = ringPositions[r][1];
          ctx.strokeStyle = '#141210';
          ctx.lineWidth = 4.2;
          ctx.beginPath();
          ctx.arc(rx, ry, 5.4, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = r % 2 === 0 ? bronzeHi : bronzeMid;
          ctx.lineWidth = 2.1;
          ctx.stroke();
        }

        // Tip lotus finial bead
        ctx.fillStyle = bronzeHi;
        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.arc(138, 0, 4.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (weapon === 'tessen') {
        // TSUBAKI: Folding Iron War Fan (鉄扇) — wide pleated semicircular fan, camellia emblem, gilded ribs & razor steel outer rim!
        const fanR = 62;
        const fanSpan = 1.06; // ~61 degrees each side -> unmistakable wide pleated arc!
        const sway = Math.sin((t || 0) * 0.22) * 3.0;

        // Dangling rose-gold silk wrist tassel behind pivot
        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 5.0;
        ctx.beginPath();
        ctx.moveTo(-4, 2);
        ctx.quadraticCurveTo(-18, 14 + sway, -30, 22 + sway * 0.8);
        ctx.stroke();
        ctx.strokeStyle = isShadow ? '#C92B4A' : '#E55B88';
        ctx.lineWidth = 2.8;
        ctx.stroke();

        // Wide pleated semicircular fan leaf (cel-shaded gradient: ivory inner to camellia rose outer)
        const fanGrad = ctx.createRadialGradient(8, 0, 12, 8, 0, fanR);
        if (isShadow) {
          fanGrad.addColorStop(0, '#2B1826');
          fanGrad.addColorStop(0.55, '#681A32');
          fanGrad.addColorStop(0.88, '#B82648');
          fanGrad.addColorStop(1, '#FF6B88');
        } else {
          fanGrad.addColorStop(0, '#FAF0E2');
          fanGrad.addColorStop(0.42, '#F4C6D6');
          fanGrad.addColorStop(0.84, '#C94A74');
          fanGrad.addColorStop(1, '#E6EEF5');
        }
        ctx.fillStyle = fanGrad;
        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, fanR, -fanSpan, fanSpan);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Razor-edged steel outer rim along fan perimeter
        ctx.strokeStyle = isShadow ? '#FF7A94' : '#F4F8FC';
        ctx.lineWidth = 3.6;
        ctx.beginPath();
        ctx.arc(0, 0, fanR - 2.2, -fanSpan + 0.04, fanSpan - 0.04);
        ctx.stroke();
        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, fanR - 4.8, -fanSpan + 0.04, fanSpan - 0.04);
        ctx.stroke();

        // Golden decorative band & crimson camellia emblem centered on fan leaf
        ctx.fillStyle = isShadow ? '#FF5E7E' : '#F2C65A';
        ctx.beginPath();
        ctx.arc(36, 0, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = isShadow ? '#2A0C18' : '#C82820';
        for (let p = 0; p < 5; p++) {
          const ang = (p * Math.PI * 2) / 5;
          ctx.beginPath();
          ctx.arc(36 + Math.cos(ang) * 5.2, Math.sin(ang) * 5.2, 3.6, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#FFF4C8';
        ctx.beginPath();
        ctx.arc(36, 0, 2.8, 0, Math.PI * 2);
        ctx.fill();

        // 7 radiating forged-iron & gilded fan ribs (hone)
        for (let r = 0; r <= 6; r++) {
          const ang = -fanSpan + (r / 6) * (fanSpan * 2);
          const isOuter = r === 0 || r === 6;
          ctx.strokeStyle = '#141210';
          ctx.lineWidth = isOuter ? 6.2 : 2.6;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(ang) * (fanR - 1), Math.sin(ang) * (fanR - 1));
          ctx.stroke();
          ctx.strokeStyle = isOuter
            ? isShadow
              ? '#8E203C'
              : '#3A3538'
            : isShadow
            ? '#E05270'
            : '#E5B24C';
          ctx.lineWidth = isOuter ? 3.0 : 1.3;
          ctx.stroke();
        }

        // Gilded rivet pivot clasp (kaname) in palm
        ctx.fillStyle = isShadow ? '#FF708C' : '#FFE39C';
        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.arc(0, 0, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (weapon === 'yumi') {
        // GIN: Asymmetric Japanese Greatbow (和弓) — tall recurved obsidian-and-silver stave, taut bowstring & nocked silver war arrow!
        // Taut hemp/moonlight bowstring (tsuru) pulled cleanly behind grip
        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 3.4;
        ctx.beginPath();
        ctx.moveTo(14, -74);
        ctx.lineTo(-14, -4);
        ctx.lineTo(12, 54);
        ctx.stroke();
        ctx.strokeStyle = isShadow ? '#FF6B88' : '#F4F8FC';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Tall asymmetric recurved bow stave (upper limb taller than lower, true traditional yumi profile!)
        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 9.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(14, -74);
        ctx.bezierCurveTo(34, -52, 26, -24, 14, -4);
        ctx.bezierCurveTo(22, 16, 28, 36, 12, 54);
        ctx.stroke();

        ctx.strokeStyle = isShadow ? '#2D1A2C' : '#262C36';
        ctx.lineWidth = 5.4;
        ctx.stroke();

        // Silver-white birch-bark lacquer binding bands along bow limbs (to-maki)
        const silverBand = isShadow ? '#E05270' : '#E4EEF8';
        ctx.strokeStyle = silverBand;
        ctx.lineWidth = 5.2;
        const bandPts = [
          [22, -58, 25, -49],
          [23, -34, 21, -25],
          [14, -10, 14, 2],
          [19, 24, 21, 33],
        ];
        for (let b = 0; b < bandPts.length; b++) {
          ctx.beginPath();
          ctx.moveTo(bandPts[b][0], bandPts[b][1]);
          ctx.lineTo(bandPts[b][2], bandPts[b][3]);
          ctx.stroke();
        }

        // Gleaming silver bow tips (yahazu nocks)
        ctx.fillStyle = isShadow ? '#FF708C' : '#FFFFFF';
        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(14, -74, 3.6, 0, Math.PI * 2);
        ctx.arc(12, 54, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Nocked Silver War Arrow (矢) pointing horizontally forward across the bow!
        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 5.4;
        ctx.beginPath();
        ctx.moveTo(-14, -4);
        ctx.lineTo(66, -4);
        ctx.stroke();
        ctx.strokeStyle = isShadow ? '#C92B4A' : '#DCE6F2';
        ctx.lineWidth = 2.6;
        ctx.stroke();

        // Hawk-feather fletching vanes at nock tail
        ctx.fillStyle = isShadow ? '#FF5E7E' : '#FFFFFF';
        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-12, -4);
        ctx.lineTo(-2, -11);
        ctx.lineTo(7, -5);
        ctx.lineTo(-2, 3);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Razor steel broadhead arrowhead (yajiri) gleaming ahead of bow stave
        const headGrad = ctx.createLinearGradient(58, -10, 86, 2);
        headGrad.addColorStop(0, isShadow ? '#FF809A' : '#FFFFFF');
        headGrad.addColorStop(0.5, isShadow ? '#C92B4A' : '#CBD8E8');
        headGrad.addColorStop(1, isShadow ? '#5C1022' : '#58687C');
        ctx.fillStyle = headGrad;
        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(60, -10.5);
        ctx.lineTo(86, -4);
        ctx.lineTo(60, 2.5);
        ctx.lineTo(65, -4);
        ctx.closePath();
        ctx.fill();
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
          // Layered glowing crescent wind-blade
          ctx.strokeStyle = '#141210';
          ctx.lineWidth = 13;
          ctx.beginPath();
          ctx.arc(-7, 0, p.radius + 1, -1.08, 1.08);
          ctx.stroke();
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 6.5;
          ctx.beginPath();
          ctx.arc(-3, 0, p.radius - 2, -1.0, 1.0);
          ctx.stroke();
          ctx.strokeStyle = '#FFF9E8';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(0, 0, p.radius - 4, -0.82, 0.82);
          ctx.stroke();
        } else if (p.style === 'quake') {
          ctx.fillStyle = '#181513';
          ctx.beginPath();
          ctx.moveTo(-28, 20);
          ctx.lineTo(-10, -28);
          ctx.lineTo(5, -13);
          ctx.lineTo(19, -35);
          ctx.lineTo(32, 20);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = '#E8B84B';
          ctx.lineWidth = 3.2;
          ctx.stroke();
          ctx.strokeStyle = '#FFF3C4';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(-10, -26);
          ctx.lineTo(-4, 10);
          ctx.moveTo(19, -32);
          ctx.lineTo(14, 10);
          ctx.stroke();
        } else if (p.style === 'kunai') {
          ctx.rotate(Math.sin(frame * 0.5) * 0.08);
          ctx.strokeStyle = 'rgba(200, 40, 32, 0.55)';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(-42, 0);
          ctx.lineTo(-16, 0);
          ctx.stroke();
          ctx.fillStyle = '#141210';
          ctx.beginPath();
          ctx.moveTo(-18, -5.5);
          ctx.lineTo(24, 0);
          ctx.lineTo(-18, 5.5);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#FFF8E8';
          ctx.beginPath();
          ctx.moveTo(-12, -2.2);
          ctx.lineTo(20, 0);
          ctx.lineTo(-12, 0.2);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#E8B84B';
          ctx.fillRect(-24, -2.2, 12, 4.4);
        } else if (p.style === 'frost') {
          // YUKI: Spinning luminous Frost Crescent wave + 6-point crystalline ice core
          const fGlow = ctx.createRadialGradient(0, 0, 4, 0, 0, p.radius * 1.45);
          fGlow.addColorStop(0, 'rgba(200, 240, 255, 0.65)');
          fGlow.addColorStop(0.55, 'rgba(60, 138, 198, 0.32)');
          fGlow.addColorStop(1, 'rgba(60, 138, 198, 0)');
          ctx.fillStyle = fGlow;
          ctx.beginPath();
          ctx.arc(0, 0, p.radius * 1.45, 0, Math.PI * 2);
          ctx.fill();

          // Outer dark sumi crescent + glacier-blue body + ice-white leading rim
          ctx.strokeStyle = '#141210';
          ctx.lineWidth = 13;
          ctx.beginPath();
          ctx.arc(-6, 0, p.radius, -1.22, 1.22);
          ctx.stroke();
          ctx.strokeStyle = '#5BB3E6';
          ctx.lineWidth = 7.5;
          ctx.beginPath();
          ctx.arc(-2, 0, p.radius - 2, -1.14, 1.14);
          ctx.stroke();
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 2.8;
          ctx.beginPath();
          ctx.arc(1, 0, p.radius - 4, -0.95, 0.95);
          ctx.stroke();

          // Spinning 6-pointed snowflake core inside wave
          ctx.save();
          ctx.rotate(frame * 0.22);
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 2.2;
          for (let a = 0; a < 3; a++) {
            const ang = (a * Math.PI) / 3;
            ctx.beginPath();
            ctx.moveTo(-Math.cos(ang) * 12, -Math.sin(ang) * 12);
            ctx.lineTo(Math.cos(ang) * 12, Math.sin(ang) * 12);
            ctx.stroke();
          }
          ctx.restore();
        } else if (p.style === 'lotus') {
          // GENJO: Spinning Golden-Violet Dharma Ring / Resonant Bell Wave (響輪)
          const lGlow = ctx.createRadialGradient(0, 0, 4, 0, 0, p.radius * 1.5);
          lGlow.addColorStop(0, 'rgba(255, 224, 128, 0.7)');
          lGlow.addColorStop(0.55, 'rgba(106, 56, 120, 0.36)');
          lGlow.addColorStop(1, 'rgba(106, 56, 120, 0)');
          ctx.fillStyle = lGlow;
          ctx.beginPath();
          ctx.arc(0, 0, p.radius * 1.5, 0, Math.PI * 2);
          ctx.fill();

          ctx.save();
          ctx.rotate(frame * 0.24);
          // Outer dark sumi dharma hoop + golden bronze ring + inner temple-violet mandala
          ctx.strokeStyle = '#141210';
          ctx.lineWidth = 8.5;
          ctx.beginPath();
          ctx.arc(0, 0, p.radius - 3, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = '#E6A83A';
          ctx.lineWidth = 4.6;
          ctx.stroke();
          ctx.strokeStyle = '#FFF4C4';
          ctx.lineWidth = 1.6;
          ctx.stroke();

          // 6 radial dharma spokes + chiming bead nodes
          for (let k = 0; k < 6; k++) {
            const ang = (k * Math.PI) / 3;
            const sx = Math.cos(ang) * (p.radius - 4);
            const sy = Math.sin(ang) * (p.radius - 4);
            ctx.strokeStyle = '#FFE39C';
            ctx.lineWidth = 2.0;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(sx, sy);
            ctx.stroke();
            ctx.fillStyle = '#6A3878';
            ctx.strokeStyle = '#141210';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.arc(sx, sy, 4.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
          // Inner center lotus core
          ctx.fillStyle = '#FFF5D0';
          ctx.strokeStyle = '#141210';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        } else if (p.style === 'petal') {
          // TSUBAKI: Whirling Camellia Petal Gust Vortex (花嵐)
          const pGlow = ctx.createRadialGradient(0, 0, 4, 0, 0, p.radius * 1.55);
          pGlow.addColorStop(0, 'rgba(255, 210, 228, 0.72)');
          pGlow.addColorStop(0.55, 'rgba(201, 74, 116, 0.36)');
          pGlow.addColorStop(1, 'rgba(201, 74, 116, 0)');
          ctx.fillStyle = pGlow;
          ctx.beginPath();
          ctx.arc(0, 0, p.radius * 1.55, 0, Math.PI * 2);
          ctx.fill();

          ctx.save();
          ctx.rotate(frame * 0.28);
          // Twin razor wind-crescent arcs
          ctx.strokeStyle = '#141210';
          ctx.lineWidth = 8.5;
          ctx.beginPath();
          ctx.arc(0, 0, p.radius - 3, -0.9, 1.3);
          ctx.stroke();
          ctx.strokeStyle = '#E8739A';
          ctx.lineWidth = 4.6;
          ctx.stroke();
          ctx.strokeStyle = '#FFF2F6';
          ctx.lineWidth = 1.8;
          ctx.stroke();

          // 5 orbiting camellia petals around golden stamen core
          for (let k = 0; k < 5; k++) {
            const ang = (k * Math.PI * 2) / 5;
            const px2 = Math.cos(ang) * (p.radius * 0.62);
            const py2 = Math.sin(ang) * (p.radius * 0.62);
            ctx.save();
            ctx.translate(px2, py2);
            ctx.rotate(ang);
            ctx.fillStyle = k % 2 === 0 ? '#F7B8CE' : '#C94A74';
            ctx.strokeStyle = '#141210';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.ellipse(0, 0, 8.5, 4.6, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          }
          ctx.fillStyle = '#FFE39C';
          ctx.strokeStyle = '#141210';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(0, 0, 5.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        } else if (p.style === 'arrow') {
          // GIN: High-Velocity Silver Moon War Arrow (銀矢) with luminous lunar slipstream cone
          const aGlow = ctx.createLinearGradient(-46, 0, 32, 0);
          aGlow.addColorStop(0, 'rgba(180, 210, 240, 0)');
          aGlow.addColorStop(0.65, 'rgba(216, 234, 252, 0.55)');
          aGlow.addColorStop(1, 'rgba(255, 255, 255, 0.85)');
          ctx.fillStyle = aGlow;
          ctx.beginPath();
          ctx.moveTo(32, 0);
          ctx.lineTo(-44, -14);
          ctx.lineTo(-34, 0);
          ctx.lineTo(-44, 14);
          ctx.closePath();
          ctx.fill();

          // Arrow shaft
          ctx.strokeStyle = '#141210';
          ctx.lineWidth = 6.2;
          ctx.beginPath();
          ctx.moveTo(-34, 0);
          ctx.lineTo(22, 0);
          ctx.stroke();
          ctx.strokeStyle = '#E6F0FA';
          ctx.lineWidth = 2.8;
          ctx.stroke();

          // Silver hawk-feather fletching
          ctx.fillStyle = '#FFFFFF';
          ctx.strokeStyle = '#141210';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(-32, 0);
          ctx.lineTo(-20, -9);
          ctx.lineTo(-10, -2);
          ctx.lineTo(-20, 9);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          // Razor steel broadhead tip
          ctx.fillStyle = '#FFFFFF';
          ctx.strokeStyle = '#141210';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(14, -8);
          ctx.lineTo(36, 0);
          ctx.lineTo(14, 8);
          ctx.lineTo(19, 0);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else {
          // Glowing vermilion spirit talisman with aura
          const tGlow = ctx.createRadialGradient(0, 0, 4, 0, 0, 36);
          tGlow.addColorStop(0, 'rgba(232, 72, 42, 0.45)');
          tGlow.addColorStop(1, 'rgba(232, 72, 42, 0)');
          ctx.fillStyle = tGlow;
          ctx.beginPath();
          ctx.arc(0, 0, 36, 0, Math.PI * 2);
          ctx.fill();

          ctx.rotate(frame * 0.18);
          ctx.fillStyle = '#FAF2E2';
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

    // =========================================================================
    //  HIGH-IMPACT CALLIGRAPHIC SLASHES, ENSO RINGS, CEL FLARES & INK PARTICLES
    // =========================================================================
    drawSlashes(ctx) {
      for (let i = 0; i < IB.vfx.slashes.length; i++) {
        const sl = IB.vfx.slashes[i];
        const alpha = sl.life / sl.maxLife;
        ctx.save();
        ctx.translate(sl.x, sl.y);
        ctx.scale(sl.facing, 1);
        ctx.globalAlpha = Math.min(1, alpha * 1.15);

        let startA = -1.28;
        let endA = 1.08;
        let ccw = false;
        if (sl.style === 'rising') {
          startA = 0.72;
          endA = -1.98;
          ccw = true;
        } else if (sl.style === 'low') {
          startA = -0.35;
          endA = 0.75;
        } else if (sl.style === 'super') {
          startA = -2.32;
          endA = 1.72;
        }

        const rOuter = sl.radius + (sl.heavy ? 12 : 6);
        const thickness = (sl.heavy ? 28 : 15) * (0.55 + 0.45 * alpha);
        const rInner = Math.max(12, rOuter - thickness);
        const midA = (startA + endA) * 0.5;
        const innerShift = thickness * 0.68;
        const ix = -Math.cos(midA) * innerShift;
        const iy = -Math.sin(midA) * innerShift;

        // 1. Bold sumi-ink outer tapered crescent
        ctx.fillStyle = '#141210';
        ctx.beginPath();
        ctx.arc(0, 0, rOuter + 2, startA, endA, ccw);
        ctx.arc(ix, iy, rInner, endA, startA, !ccw);
        ctx.closePath();
        ctx.fill();

        // 2. Vivid mineral pigment brush body
        ctx.fillStyle = sl.color;
        ctx.beginPath();
        ctx.arc(0, 0, rOuter - 3, startA + (ccw ? -0.09 : 0.09), endA - (ccw ? -0.09 : 0.09), ccw);
        ctx.arc(
          ix * 0.72,
          iy * 0.72,
          rInner + 2.5,
          endA - (ccw ? -0.09 : 0.09),
          startA + (ccw ? -0.09 : 0.09),
          !ccw
        );
        ctx.closePath();
        ctx.fill();

        // 3. Feibai dry-brush parallel bristle streaks
        ctx.strokeStyle = hexAlpha('#FFF9EC', 0.55 * alpha);
        ctx.lineWidth = sl.heavy ? 2.2 : 1.4;
        ctx.beginPath();
        ctx.arc(0, 0, rOuter - thickness * 0.34, startA + (ccw ? -0.22 : 0.22), endA - (ccw ? -0.18 : 0.18), ccw);
        ctx.stroke();

        // 4. Blazing razor steel highlight edge on heavy/super cuts
        if (sl.heavy) {
          ctx.strokeStyle = '#FFFDF5';
          ctx.lineWidth = 3.4 * alpha;
          ctx.beginPath();
          ctx.arc(0, 0, rOuter - 1.5, startA + (ccw ? -0.18 : 0.18), endA - (ccw ? -0.18 : 0.18), ccw);
          ctx.stroke();
        }

        ctx.restore();
      }
    }

    drawRings(ctx) {
      for (let i = 0; i < IB.vfx.rings.length; i++) {
        const r = IB.vfx.rings[i];
        const alpha = r.life / r.maxLife;
        const sa = r.startAng || 0;
        ctx.save();
        ctx.translate(r.x, r.y);
        ctx.globalAlpha = Math.min(1, alpha * 1.1);

        // Calligraphic Enso brush-stroke shockwave ring (tapered arc + outer crisp halo)
        ctx.strokeStyle = r.color;
        ctx.lineWidth = Math.max(1.2, r.lineWidth * (0.45 + 0.55 * alpha));
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, r.r, sa, sa + Math.PI * 1.72);
        ctx.stroke();

        // Secondary delicate inner whisper ring
        ctx.strokeStyle = '#FFF9E8';
        ctx.globalAlpha = alpha * 0.55;
        ctx.lineWidth = Math.max(1, r.lineWidth * 0.35 * alpha);
        ctx.beginPath();
        ctx.arc(0, 0, r.r * 0.88, sa + 0.5, sa + Math.PI * 1.35);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Cel-shaded anime/ukiyo-e starburst impact flares
    drawFlares(ctx) {
      if (!IB.vfx.flares) return;
      for (let i = 0; i < IB.vfx.flares.length; i++) {
        const fl = IB.vfx.flares[i];
        const t = fl.life / fl.maxLife;
        const grow = t > 0.72 ? 0.55 + ((1 - t) / 0.28) * 0.65 : 0.72 + t * 0.45;
        const R = fl.size * grow;
        const spikes = fl.spikes || 4;

        ctx.save();
        ctx.translate(fl.x, fl.y);
        ctx.rotate(fl.rot);
        ctx.globalAlpha = Math.min(1, t * 1.35);

        // Soft glowing impact halo
        const hGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, R * 0.9);
        hGrad.addColorStop(0, hexAlpha(fl.color, 0.72));
        hGrad.addColorStop(0.5, hexAlpha(fl.secondary, 0.32));
        hGrad.addColorStop(1, hexAlpha(fl.secondary, 0));
        ctx.fillStyle = hGrad;
        ctx.beginPath();
        ctx.arc(0, 0, R * 0.9, 0, Math.PI * 2);
        ctx.fill();

        // Outer colored calligraphic star spikes with ink outline
        const drawStar = (outerR, innerR, nSpikes) => {
          ctx.beginPath();
          for (let s = 0; s < nSpikes * 2; s++) {
            const ang = (s * Math.PI) / nSpikes;
            const rad = s % 2 === 0 ? outerR * (s % 4 === 0 ? 1.15 : 0.84) : innerR;
            const sx = Math.cos(ang) * rad;
            const sy = Math.sin(ang) * rad;
            if (s === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.closePath();
        };

        drawStar(R, R * 0.14, spikes);
        ctx.fillStyle = fl.secondary;
        ctx.fill();
        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 2.0;
        ctx.stroke();

        // Blinding razor-white inner cross-star core
        drawStar(R * 0.72, R * 0.1, spikes);
        ctx.fillStyle = fl.color;
        ctx.fill();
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
          // Tapered razor spark needle with hot core
          const tx = p.x - p.vx * 2.4;
          const ty = p.y - p.vy * 2.4;
          const ang = Math.atan2(p.vy, p.vx);
          const nx = -Math.sin(ang) * Math.max(1.2, p.size * 0.36);
          const ny = Math.cos(ang) * Math.max(1.2, p.size * 0.36);
          ctx.beginPath();
          ctx.moveTo(p.x + p.vx * 0.45, p.y + p.vy * 0.45);
          ctx.lineTo(p.x + nx, p.y + ny);
          ctx.lineTo(tx, ty);
          ctx.lineTo(p.x - nx, p.y - ny);
          ctx.closePath();
          ctx.fill();
        } else if (p.shape === 'inkdrop') {
          // Directional teardrop sumi-e ink splatter droplet!
          const ang = Math.atan2(p.vy, p.vx);
          const r = p.size * 0.55;
          ctx.translate(p.x, p.y);
          ctx.rotate(ang);
          ctx.beginPath();
          ctx.moveTo(r * 1.4, 0);
          ctx.quadraticCurveTo(0, r * 0.95, -r * 2.2, 0);
          ctx.quadraticCurveTo(0, -r * 0.95, r * 1.4, 0);
          ctx.closePath();
          ctx.fill();
        } else if (p.shape === 'ember') {
          // Glowing diamond spark
          ctx.translate(p.x, p.y);
          ctx.rotate(Math.atan2(p.vy, p.vx));
          const r = p.size * 0.65;
          ctx.beginPath();
          ctx.moveTo(r * 1.5, 0);
          ctx.lineTo(0, r * 0.7);
          ctx.lineTo(-r * 1.5, 0);
          ctx.lineTo(0, -r * 0.7);
          ctx.closePath();
          ctx.fill();
        } else if (p.shape === 'smoke') {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (1.25 - alpha * 0.32), 0, Math.PI * 2);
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
        const scale = progress < 0.16 ? 1.65 - (progress / 0.16) * 0.65 : 1.0;
        const alpha = progress > 0.7 ? (1 - progress) / 0.3 : 1;
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(s.tilt || 0);
        ctx.scale(scale, scale);
        ctx.globalAlpha = Math.max(0, alpha);

        // Adaptive hanko seal box with crisp ink shadow & inner gold hairline
        const halfW = s.kanji && s.kanji.length > 1 ? 34 : 26;
        ctx.fillStyle = '#141210';
        ctx.fillRect(-halfW - 3, -27, halfW * 2 + 6, 54);
        ctx.fillStyle = s.color;
        ctx.fillRect(-halfW, -24, halfW * 2, 48);
        ctx.strokeStyle = '#F6EDD9';
        ctx.lineWidth = 2.4;
        ctx.strokeRect(-halfW + 4, -20, halfW * 2 - 8, 40);

        ctx.fillStyle = '#FFF9EC';
        ctx.font = s.kanji && s.kanji.length > 1 ? 'bold 23px serif' : 'bold 29px serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(s.kanji, 0, 1);

        if (s.sub) {
          ctx.font = 'bold 13px monospace';
          const tw = ctx.measureText(s.sub).width;
          ctx.fillStyle = 'rgba(20, 18, 16, 0.84)';
          ctx.fillRect(-tw * 0.5 - 8, 28, tw + 16, 20);
          ctx.strokeStyle = s.color;
          ctx.lineWidth = 1.5;
          ctx.strokeRect(-tw * 0.5 - 8, 28, tw + 16, 20);
          ctx.fillStyle = '#FFF6E0';
          ctx.fillText(s.sub, 0, 38.5);
        }
        ctx.restore();
      }
    }

    drawDebugBoxes(ctx, p1, p2, projectiles) {
      ctx.save();
      const fighters = [p1, p2];
      for (const f of fighters) {
        const hurt = f.getHurtbox();
        ctx.strokeStyle = '#29B858';
        ctx.fillStyle = 'rgba(41, 184, 88, 0.20)';
        ctx.lineWidth = 2.5;
        ctx.fillRect(hurt.x, hurt.y, hurt.w, hurt.h);
        ctx.strokeRect(hurt.x, hurt.y, hurt.w, hurt.h);

        // Crisp corner ticks & tiny HURT tag for instant readability
        ctx.fillStyle = 'rgba(20, 42, 26, 0.85)';
        ctx.fillRect(hurt.x, hurt.y - 14, 38, 13);
        ctx.fillStyle = '#8CF5AE';
        ctx.font = 'bold 9px monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText('HURT', hurt.x + 4, hurt.y - 7);

        const hit = f.getHitbox();
        if (hit) {
          ctx.strokeStyle = '#FF382E';
          ctx.fillStyle = 'rgba(255, 56, 46, 0.30)';
          ctx.lineWidth = 2.8;
          ctx.fillRect(hit.x, hit.y, hit.w, hit.h);
          ctx.strokeRect(hit.x, hit.y, hit.w, hit.h);

          ctx.fillStyle = 'rgba(130, 14, 14, 0.92)';
          ctx.fillRect(hit.x, hit.y - 15, 36, 14);
          ctx.fillStyle = '#FFE4A8';
          ctx.font = 'bold 9.5px monospace';
          ctx.fillText('HIT', hit.x + 5, hit.y - 7.5);
        }
      }
      for (const pr of projectiles) {
        ctx.strokeStyle = '#FF382E';
        ctx.fillStyle = 'rgba(255, 56, 46, 0.25)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(pr.x, pr.y, pr.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    drawPaperOverlay(ctx, W, H) {
      const pat = this.ensurePaperPattern();
      if (pat) {
        ctx.save();
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }
      // Subtle woodblock ink vignette & frame border
      ctx.save();
      const vig = ctx.createRadialGradient(W * 0.5, H * 0.5, W * 0.36, W * 0.5, H * 0.5, W * 0.68);
      vig.addColorStop(0, 'rgba(20, 18, 16, 0)');
      vig.addColorStop(1, 'rgba(18, 15, 12, 0.24)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, W, H);

      ctx.strokeStyle = 'rgba(20, 18, 16, 0.78)';
      ctx.lineWidth = 10;
      ctx.strokeRect(5, 5, W - 10, H - 10);
      ctx.restore();
    }

    // =========================================================================
    //  SIGNATURE CEL-SHADED SUPER ART CUT-IN BANNER & CLOSE-UP PORTRAIT
    // =========================================================================
    drawSuperBanner(ctx, W, H, caster, move, superFreeze, frame) {
      if (!caster) return;
      const isLeft = caster.playerIndex === 0;
      const pal = caster.data.palette;
      const bandTop = H * 0.23;
      const bandH = 178;
      // Snappy slide-in ease during initial frames of superFreeze (28 -> 0)
      const progress = Math.min(1, (28 - (superFreeze || 0)) / 7);
      const easeOut = 1 - Math.pow(1 - progress, 3);
      const slideOffset = (1 - easeOut) * (isLeft ? -260 : 260);

      ctx.save();

      // 1. Angled full-width dark lacquer slash band
      const skew = isLeft ? -16 : 16;
      ctx.beginPath();
      ctx.moveTo(-20, bandTop + skew);
      ctx.lineTo(W + 20, bandTop - skew);
      ctx.lineTo(W + 20, bandTop + bandH - skew);
      ctx.lineTo(-20, bandTop + bandH + skew);
      ctx.closePath();

      const bandGrad = ctx.createLinearGradient(0, bandTop, W, bandTop);
      if (isLeft) {
        bandGrad.addColorStop(0, shadeHex(pal.primary, -0.45));
        bandGrad.addColorStop(0.32, '#171416');
        bandGrad.addColorStop(1, 'rgba(14, 12, 14, 0.94)');
      } else {
        bandGrad.addColorStop(0, 'rgba(14, 12, 14, 0.94)');
        bandGrad.addColorStop(0.68, '#171416');
        bandGrad.addColorStop(1, shadeHex(pal.primary, -0.45));
      }
      ctx.fillStyle = bandGrad;
      ctx.fill();

      // Clipped animated speed lines & oversized glowing Kanji watermark inside cut-in band
      ctx.save();
      ctx.clip();
      const speedShift = ((frame || 0) * 34) % 340;
      for (let i = 0; i < 16; i++) {
        const ly = bandTop - 10 + i * 13;
        const lx = ((i * 197 + speedShift * (isLeft ? 1 : -1)) % (W + 400)) - 200;
        const lw = 110 + (i % 4) * 75;
        ctx.fillStyle = i % 3 === 0 ? hexAlpha('#FFE28A', 0.22) : hexAlpha(pal.primary, 0.25);
        ctx.fillRect(lx, ly, lw, i % 3 === 0 ? 3 : 2);
      }

      // Dramatic oversized Kanji watermark
      ctx.fillStyle = hexAlpha('#E8B84B', 0.11);
      ctx.font = 'bold 210px serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(move.kanji, isLeft ? W * 0.66 : W * 0.34, bandTop + bandH * 0.52);

      // 2. BESPOKE CEL-SHADED FIGHTER PORTRAIT CUT-IN WINDOW
      const portW = 365;
      const portX = (isLeft ? 48 : W - 48 - portW) + slideOffset;
      const portY = bandTop - 16;
      const portH = bandH + 32;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(portX + 28, portY);
      ctx.lineTo(portX + portW, portY);
      ctx.lineTo(portX + portW - 28, portY + portH);
      ctx.lineTo(portX, portY + portH);
      ctx.closePath();

      // Portrait backdrop with dramatic radial lighting
      const pBg = ctx.createRadialGradient(
        portX + portW * 0.5,
        portY + portH * 0.5,
        24,
        portX + portW * 0.5,
        portY + portH * 0.5,
        240
      );
      pBg.addColorStop(0, shadeHex(pal.primary, 0.12));
      pBg.addColorStop(0.65, shadeHex(pal.primary, -0.32));
      pBg.addColorStop(1, '#121010');
      ctx.fillStyle = pBg;
      ctx.fill();

      ctx.save();
      ctx.clip();
      this.drawCutInPortrait(ctx, caster, portX + portW * 0.5, portY + portH * 0.54, isLeft ? 1 : -1, frame || 0);
      ctx.restore();

      // Slanted gold-foil cut-in portrait border
      ctx.strokeStyle = '#FFE28A';
      ctx.lineWidth = 4.5;
      ctx.stroke();
      ctx.restore();

      ctx.restore(); // end main band clip

      // Bold vermilion & gold double trim borders along top & bottom of cut-in slash
      ctx.strokeStyle = '#C82820';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(-20, bandTop + skew);
      ctx.lineTo(W + 20, bandTop - skew);
      ctx.moveTo(-20, bandTop + bandH + skew);
      ctx.lineTo(W + 20, bandTop + bandH - skew);
      ctx.stroke();

      ctx.strokeStyle = '#FFE28A';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-20, bandTop + skew + 6);
      ctx.lineTo(W + 20, bandTop - skew + 6);
      ctx.moveTo(-20, bandTop + bandH + skew - 6);
      ctx.lineTo(W + 20, bandTop + bandH - skew - 6);
      ctx.stroke();

      // 3. Calligraphic Super Art Typography & Non-Overlapping Hanko Seal
      const titleStr = move.kanji + ' · ' + move.name;
      ctx.font = 'bold 48px serif';
      const titleW = ctx.measureText(titleStr).width;
      const textCenterX = (isLeft ? W * 0.66 : W * 0.34) - slideOffset * 0.35;
      const textCenterY = bandTop + bandH * 0.5;

      // Embossed gold-foil Secret Art Kanji + Name
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#141210';
      ctx.fillText(titleStr, textCenterX + 4, textCenterY - 14);
      const titleGrad = ctx.createLinearGradient(0, textCenterY - 40, 0, textCenterY + 14);
      titleGrad.addColorStop(0, '#FFF8D6');
      titleGrad.addColorStop(0.5, '#F2C14E');
      titleGrad.addColorStop(1, '#C98A28');
      ctx.fillStyle = titleGrad;
      ctx.fillText(titleStr, textCenterX, textCenterY - 18);

      // Decorative gold ink divider line under title
      const lineHalf = Math.min(260, titleW * 0.48);
      ctx.strokeStyle = 'rgba(232, 184, 75, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(textCenterX - lineHalf, textCenterY + 12);
      ctx.lineTo(textCenterX + lineHalf, textCenterY + 12);
      ctx.stroke();

      // Hanko seal cleanly positioned alongside subtitle (zero overlap with title text!)
      const subText = `${caster.data.name}  ·  奥義 SECRET ART`;
      ctx.font = 'bold 16px monospace';
      const subW = ctx.measureText(subText).width;
      const sealX = textCenterX - subW * 0.5 - 26;
      const sealY = textCenterY + 38;
      ctx.fillStyle = pal.primary;
      ctx.fillRect(sealX - 15, sealY - 15, 30, 30);
      ctx.strokeStyle = '#FFE28A';
      ctx.lineWidth = 2;
      ctx.strokeRect(sealX - 15, sealY - 15, 30, 30);
      ctx.fillStyle = '#FFF9EC';
      ctx.font = 'bold 18px serif';
      ctx.fillText(caster.data.kanji, sealX, sealY + 1);

      ctx.font = 'bold 16px monospace';
      ctx.fillStyle = '#F6EFE0';
      ctx.fillText(subText, textCenterX + 12, sealY + 1);

      ctx.restore();
    }

    // Procedural Cel-Shaded Dramatic Eye-Focus Fighter Portrait for Super Cut-Ins!
    drawCutInPortrait(ctx, caster, cx, cy, dir, frame) {
      const pal = caster.data.palette;
      const id = caster.data.id;
      const outline = '#12100F';

      ctx.save();
      ctx.translate(cx, cy + 8);
      ctx.scale(dir, 1);

      // Dramatic diagonal speed-gleam & dark ink hatching lines in portrait background
      ctx.fillStyle = 'rgba(255, 240, 190, 0.14)';
      ctx.beginPath();
      ctx.moveTo(-210, -40);
      ctx.lineTo(210, -105);
      ctx.lineTo(210, -18);
      ctx.lineTo(-210, 48);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(18, 15, 14, 0.35)';
      ctx.lineWidth = 2.5;
      for (let h = -160; h <= 160; h += 26) {
        ctx.beginPath();
        ctx.moveTo(h, -110);
        ctx.lineTo(h - 40, 110);
        ctx.stroke();
      }

      // Dramatic shoulder & high haori collar silhouette framing lower portrait
      ctx.fillStyle = shadeHex(pal.primary, -0.15);
      ctx.strokeStyle = outline;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(-175, 125);
      ctx.quadraticCurveTo(-110, 52, -48, 46);
      ctx.lineTo(68, 46);
      ctx.quadraticCurveTo(130, 58, 175, 125);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Inner white juban collar
      ctx.fillStyle = '#F4ECE0';
      ctx.beginPath();
      ctx.moveTo(-38, 46);
      ctx.lineTo(18, 115);
      ctx.lineTo(54, 46);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Sculpted anime/ukiyo-e 3/4 face & crisp angular jawline
      const faceGrad = ctx.createLinearGradient(-72, -62, 74, 52);
      faceGrad.addColorStop(0, shadeHex(pal.skin, -0.28));
      faceGrad.addColorStop(0.5, pal.skin);
      faceGrad.addColorStop(1, shadeHex(pal.skin, 0.16));
      ctx.fillStyle = faceGrad;
      ctx.beginPath();
      ctx.moveTo(-64, -64);
      ctx.lineTo(64, -64);
      ctx.lineTo(74, -8);
      ctx.lineTo(64, 24);
      ctx.quadraticCurveTo(32, 62, -2, 66);
      ctx.quadraticCurveTo(-48, 52, -68, 2);
      ctx.closePath();
      ctx.fill();

      // Sculpted cel shadow along temple, cheek & nose bridge
      ctx.fillStyle = 'rgba(72, 42, 24, 0.3)';
      ctx.beginPath();
      ctx.moveTo(-66, -64);
      ctx.lineTo(-14, -64);
      ctx.quadraticCurveTo(-24, -4, -18, 62);
      ctx.quadraticCurveTo(-50, 48, -68, 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Luminous gold rim light along cheek & jaw edge
      ctx.strokeStyle = '#FFE8A0';
      ctx.lineWidth = 3.6;
      ctx.beginPath();
      ctx.moveTo(68, -28);
      ctx.lineTo(73, -8);
      ctx.lineTo(63, 24);
      ctx.quadraticCurveTo(34, 58, 4, 64);
      ctx.stroke();

      if (id === 'kaze') {
        // Wind-whipped razor-sharp sumi hair locks sweeping across brow & shoulders
        ctx.fillStyle = '#181614';
        ctx.strokeStyle = outline;
        ctx.lineWidth = 3.8;
        ctx.beginPath();
        ctx.moveTo(-88, 34);
        ctx.lineTo(-136, -18);
        ctx.lineTo(-92, -36);
        ctx.lineTo(-124, -84);
        ctx.lineTo(-52, -74);
        ctx.lineTo(-28, -118);
        ctx.lineTo(14, -82);
        ctx.lineTo(78, -112);
        ctx.lineTo(66, -56);
        ctx.lineTo(106, -42);
        ctx.lineTo(62, -26);
        ctx.lineTo(-68, -28);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Vermilion hachimaki headband + gleaming brass forehead plate
        ctx.fillStyle = pal.primary;
        ctx.beginPath();
        ctx.moveTo(-78, -62);
        ctx.lineTo(78, -54);
        ctx.lineTo(74, -26);
        ctx.lineTo(-76, -34);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#F3CA68';
        ctx.beginPath();
        ctx.moveTo(4, -55);
        ctx.lineTo(48, -52);
        ctx.lineTo(46, -30);
        ctx.lineTo(2, -33);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Hair fringe lock sweeping over headband
        ctx.fillStyle = '#181614';
        ctx.beginPath();
        ctx.moveTo(-36, -64);
        ctx.lineTo(-14, -18);
        ctx.lineTo(-6, -58);
        ctx.closePath();
        ctx.fill();

        // Piercing intense anime/ukiyo-e warrior eye with luminous golden iris flare!
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.moveTo(-8, -8);
        ctx.lineTo(54, -20);
        ctx.lineTo(48, 6);
        ctx.lineTo(-2, 4);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = outline;
        ctx.lineWidth = 3.5;
        ctx.stroke();
        // Multi-layered crimson-gold iris + sharp pupil + white specular spark
        ctx.fillStyle = '#1C1816';
        ctx.beginPath();
        ctx.arc(27, -7, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#E8A838';
        ctx.beginPath();
        ctx.arc(28, -7, 6.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#141210';
        ctx.beginPath();
        ctx.arc(29, -7, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(24, -11, 2.8, 0, Math.PI * 2);
        ctx.fill();

        // Bold furrowed calligraphic eyebrow + nose ridge + fierce subtle smirk/grit stroke
        ctx.strokeStyle = outline;
        ctx.lineWidth = 6.5;
        ctx.beginPath();
        ctx.moveTo(-18, -22);
        ctx.lineTo(58, -10);
        ctx.stroke();
        // Crisp nose shadow & determined battle mouth stroke (no boxy rectangle!)
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(42, 6);
        ctx.lineTo(52, 22);
        ctx.lineTo(44, 26);
        ctx.stroke();
        ctx.lineWidth = 3.6;
        ctx.beginPath();
        ctx.moveTo(8, 38);
        ctx.quadraticCurveTo(26, 33, 44, 39);
        ctx.stroke();
        // Intense eye-glint horizontal flare!
        ctx.strokeStyle = 'rgba(255, 240, 178, 0.85)';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(-6, -8);
        ctx.lineTo(78, -14);
        ctx.stroke();
      } else if (id === 'tetsu') {
        // Deep dramatic shadow under giant conical kasa + blazing twin amber eyes + horizontal anime gleam!
        ctx.fillStyle = 'rgba(14, 12, 12, 0.88)';
        ctx.beginPath();
        ctx.moveTo(-72, -56);
        ctx.lineTo(74, -56);
        ctx.lineTo(68, 14);
        ctx.lineTo(-70, 14);
        ctx.closePath();
        ctx.fill();

        // Blazing amber eye + glowing flare
        ctx.fillStyle = '#FFE478';
        ctx.beginPath();
        ctx.moveTo(2, -10);
        ctx.lineTo(52, -18);
        ctx.lineTo(46, -2);
        ctx.lineTo(6, -2);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(20, -12, 14, 5);
        ctx.strokeStyle = 'rgba(255, 232, 130, 0.85)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-24, -9);
        ctx.lineTo(95, -13);
        ctx.stroke();

        // Giant angled conical kasa straw hat slashing dramatically across top
        const kasaGrad = ctx.createLinearGradient(-170, -68, 160, -34);
        kasaGrad.addColorStop(0, '#7E6034');
        kasaGrad.addColorStop(0.55, '#D4B470');
        kasaGrad.addColorStop(1, '#F5E0A8');
        ctx.fillStyle = kasaGrad;
        ctx.strokeStyle = outline;
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.moveTo(-185, -34);
        ctx.quadraticCurveTo(0, -60, 185, -28);
        ctx.lineTo(0, -125);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = 'rgba(66, 46, 22, 0.52)';
        ctx.lineWidth = 2.2;
        for (const rx of [-110, -55, 0, 55, 110]) {
          ctx.beginPath();
          ctx.moveTo(0, -120);
          ctx.lineTo(rx, -42);
          ctx.stroke();
        }
        // Gleaming prayer beads across collar
        for (let bx = -44; bx <= 50; bx += 28) {
          ctx.fillStyle = '#E8B84B';
          ctx.beginPath();
          ctx.arc(bx, 62, 13, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      } else if (id === 'hotaru') {
        // Sleek contoured ninja cowl + crimson forehead ribbon + razor glowing amber kunoichi eye + sculpted cloth mask
        ctx.fillStyle = '#181822';
        ctx.strokeStyle = outline;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(-4, -24, 76, Math.PI * 0.82, Math.PI * 2.18);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#C82820';
        ctx.fillRect(-68, -56, 134, 18);
        ctx.fillStyle = '#F2C96B';
        ctx.fillRect(14, -54, 30, 14);

        // Razor-sharp glowing amber eye
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.moveTo(0, -10);
        ctx.lineTo(54, -22);
        ctx.lineTo(48, 2);
        ctx.lineTo(6, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#D98A24';
        ctx.beginPath();
        ctx.arc(29, -9, 8.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFF9DC';
        ctx.beginPath();
        ctx.arc(26, -12, 3, 0, Math.PI * 2);
        ctx.fill();

        // Sculpted lower face mask with cloth folds
        ctx.fillStyle = pal.primary;
        ctx.beginPath();
        ctx.moveTo(-66, 8);
        ctx.lineTo(68, 2);
        ctx.lineTo(58, 66);
        ctx.lineTo(-56, 66);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = 'rgba(20, 18, 16, 0.35)';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(-42, 24);
        ctx.quadraticCurveTo(8, 32, 50, 20);
        ctx.moveTo(-36, 44);
        ctx.quadraticCurveTo(8, 50, 44, 40);
        ctx.stroke();
      } else if (id === 'suzaku') {
        // SUZAKU: Sculpted porcelain Kitsune fox mask close-up with glowing golden fox eye & crimson brushwork
        ctx.fillStyle = '#181614';
        ctx.beginPath();
        ctx.moveTo(-60, -54);
        ctx.quadraticCurveTo(-110, 18, -82, 112);
        ctx.lineTo(-12, 72);
        ctx.closePath();
        ctx.fill();

        const fGrad = ctx.createLinearGradient(-60, -90, 72, 48);
        fGrad.addColorStop(0, '#DDD2BE');
        fGrad.addColorStop(0.5, '#F9F3E6');
        fGrad.addColorStop(1, '#FFFFFF');
        ctx.fillStyle = fGrad;
        ctx.strokeStyle = outline;
        ctx.lineWidth = 4.2;
        ctx.beginPath();
        ctx.moveTo(-58, -44);
        ctx.lineTo(-38, -116);
        ctx.lineTo(6, -58);
        ctx.lineTo(48, -116);
        ctx.lineTo(68, -40);
        ctx.lineTo(78, 14);
        ctx.lineTo(14, 58);
        ctx.lineTo(-54, 16);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Crimson inner ears
        ctx.fillStyle = '#C82820';
        ctx.beginPath();
        ctx.moveTo(-46, -54);
        ctx.lineTo(-34, -96);
        ctx.lineTo(-10, -60);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(20, -58);
        ctx.lineTo(44, -96);
        ctx.lineTo(56, -50);
        ctx.closePath();
        ctx.fill();

        // Slanted fox eye with luminous golden gleam & crimson whisker strokes
        ctx.fillStyle = '#141210';
        ctx.beginPath();
        ctx.moveTo(2, -12);
        ctx.lineTo(56, -24);
        ctx.lineTo(48, -4);
        ctx.lineTo(8, -4);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#FFE285';
        ctx.beginPath();
        ctx.arc(30, -12, 6, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#C82820';
        ctx.fillRect(0, -34, 52, 7);
        ctx.fillRect(20, 8, 38, 7);
        ctx.fillRect(28, 22, 28, 6);

        ctx.fillStyle = '#E8B84B';
        ctx.beginPath();
        ctx.moveTo(14, -60);
        ctx.lineTo(28, -44);
        ctx.lineTo(14, -28);
        ctx.lineTo(0, -44);
        ctx.closePath();
        ctx.fill();
      } else if (id === 'yuki') {
        // YUKI: Flowing cel-shaded silver-white hair + snow-fur collar + ice-crystal kanzashi + serene glacier-blue warrior eye!
        // Snow-fur winter collar framing shoulders
        ctx.fillStyle = '#EDF7FF';
        ctx.strokeStyle = outline;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(-120, 96);
        ctx.quadraticCurveTo(-48, 34, 6, 46);
        ctx.quadraticCurveTo(64, 34, 118, 94);
        ctx.quadraticCurveTo(54, 114, 0, 98);
        ctx.quadraticCurveTo(-56, 114, -120, 96);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Sweeping silver-white hair cascade
        const yHairGrad = ctx.createLinearGradient(-120, -110, 90, 80);
        yHairGrad.addColorStop(0, '#FFFFFF');
        yHairGrad.addColorStop(0.58, '#D7EAF7');
        yHairGrad.addColorStop(1, '#8CB6D4');
        ctx.fillStyle = yHairGrad;
        ctx.strokeStyle = outline;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(-88, 96);
        ctx.quadraticCurveTo(-132, 18, -114, -56);
        ctx.lineTo(-68, -106);
        ctx.lineTo(14, -96);
        ctx.lineTo(76, -84);
        ctx.lineTo(66, -34);
        ctx.lineTo(18, -46);
        ctx.lineTo(-14, -12);
        ctx.lineTo(-34, -46);
        ctx.lineTo(-56, 62);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Ice-blue silk headband ribbon + ornate silver-crystal kanzashi hairpin
        ctx.fillStyle = '#3C7CA8';
        ctx.beginPath();
        ctx.moveTo(-78, -68);
        ctx.lineTo(72, -58);
        ctx.lineTo(68, -36);
        ctx.lineTo(-74, -46);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = outline;
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(-124, -104);
        ctx.lineTo(-10, -48);
        ctx.stroke();
        ctx.strokeStyle = '#9CE0FF';
        ctx.lineWidth = 3.2;
        ctx.stroke();

        // Crystalline ice-diamond blossom on kanzashi
        ctx.fillStyle = '#E0F6FF';
        ctx.strokeStyle = outline;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(-102, -118);
        ctx.lineTo(-82, -92);
        ctx.lineTo(-102, -66);
        ctx.lineTo(-122, -92);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Sharp, poised glacier-blue eye with luminous crystalline flare
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.moveTo(-4, -8);
        ctx.lineTo(56, -20);
        ctx.lineTo(49, 5);
        ctx.lineTo(2, 4);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = outline;
        ctx.lineWidth = 3.5;
        ctx.stroke();
        ctx.fillStyle = '#1C4B73';
        ctx.beginPath();
        ctx.arc(29, -7, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#6BD0FF';
        ctx.beginPath();
        ctx.arc(30, -7, 6.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#12263A';
        ctx.beginPath();
        ctx.arc(31, -7, 3.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(26, -11, 2.8, 0, Math.PI * 2);
        ctx.fill();

        // Graceful angled brow, nose bridge & composed resolute mouth
        ctx.strokeStyle = outline;
        ctx.lineWidth = 5.2;
        ctx.beginPath();
        ctx.moveTo(-12, -22);
        ctx.lineTo(58, -13);
        ctx.stroke();
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(42, 8);
        ctx.lineTo(50, 22);
        ctx.lineTo(43, 25);
        ctx.stroke();
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(12, 38);
        ctx.quadraticCurveTo(28, 35, 42, 39);
        ctx.stroke();

        // Crystalline cyan horizontal eye gleam
        ctx.strokeStyle = 'rgba(182, 238, 255, 0.9)';
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(-6, -8);
        ctx.lineTo(86, -14);
        ctx.stroke();
      } else if (id === 'genjo') {
        // GENJO: Tonsured ascetic warrior-monk close-up + saffron kesa collar + vermilion dharma bindu + chiming golden shakujo rings!
        // Luminous dharma mandala halo behind shoulders
        ctx.save();
        ctx.strokeStyle = 'rgba(232, 184, 75, 0.62)';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(-18, -10, 108, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(148, 86, 174, 0.45)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(-18, -10, 94, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        // Saffron-gold Kasaya collar & violet-plum monk shoulder robe
        ctx.fillStyle = '#6A3878';
        ctx.strokeStyle = outline;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(-125, 98);
        ctx.lineTo(-74, 48);
        ctx.lineTo(86, 48);
        ctx.lineTo(125, 98);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#E6A83A';
        ctx.beginPath();
        ctx.moveTo(-105, 98);
        ctx.lineTo(-42, 42);
        ctx.lineTo(16, 46);
        ctx.lineTo(-24, 98);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Braided temple forehead cord & vermilion lotus dharma mark
        ctx.fillStyle = '#E6A83A';
        ctx.strokeStyle = outline;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(-82, -62);
        ctx.quadraticCurveTo(0, -76, 74, -56);
        ctx.lineTo(70, -40);
        ctx.quadraticCurveTo(0, -58, -78, -46);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Vermilion lotus bindu + 6-dot incense marks above brow
        ctx.fillStyle = '#C82820';
        ctx.beginPath();
        ctx.moveTo(28, -74);
        ctx.lineTo(39, -56);
        ctx.lineTo(28, -40);
        ctx.lineTo(17, -56);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#5C2C1A';
        for (let d = 0; d < 3; d++) {
          ctx.beginPath();
          ctx.arc(-26 + d * 18, -78 + d * 2, 4.2, 0, Math.PI * 2);
          ctx.fill();
        }

        // Focused fierce golden-amber ascetic eye
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.moveTo(-6, -8);
        ctx.lineTo(54, -18);
        ctx.lineTo(48, 7);
        ctx.lineTo(0, 6);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = outline;
        ctx.lineWidth = 3.8;
        ctx.stroke();
        ctx.fillStyle = '#8A4A10';
        ctx.beginPath();
        ctx.arc(28, -6, 10.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#F2B83C';
        ctx.beginPath();
        ctx.arc(29, -6, 6.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#181210';
        ctx.beginPath();
        ctx.arc(30, -6, 3.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(25, -10, 2.8, 0, Math.PI * 2);
        ctx.fill();

        // Heavy calligraphic monk brow, nose bridge & resolute jaw line
        ctx.strokeStyle = outline;
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(-18, -24);
        ctx.lineTo(58, -14);
        ctx.stroke();
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(42, 8);
        ctx.lineTo(52, 23);
        ctx.lineTo(43, 27);
        ctx.stroke();
        ctx.lineWidth = 3.8;
        ctx.beginPath();
        ctx.moveTo(10, 40);
        ctx.lineTo(44, 38);
        ctx.stroke();

        // Floating foreground bronze shakujo chime rings
        for (let r = 0; r < 2; r++) {
          const rx = -88 + r * 26;
          const ry = 22 + r * 18;
          ctx.strokeStyle = outline;
          ctx.lineWidth = 9;
          ctx.beginPath();
          ctx.arc(rx, ry, 18, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = '#FFE084';
          ctx.lineWidth = 4.5;
          ctx.stroke();
        }

        // Golden dharma horizontal eye flare
        ctx.strokeStyle = 'rgba(255, 224, 128, 0.92)';
        ctx.lineWidth = 3.0;
        ctx.beginPath();
        ctx.moveTo(-8, -6);
        ctx.lineTo(92, -12);
        ctx.stroke();
      } else if (id === 'tsubaki') {
        // TSUBAKI: Courtly iron-fan noble close-up — raven hair + golden kanzashi + camellia ornament + sweeping iron fan!
        // Layered ivory & camellia-rose furisode collar
        ctx.fillStyle = '#C94A74';
        ctx.strokeStyle = outline;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(-125, 98);
        ctx.lineTo(-74, 46);
        ctx.lineTo(86, 46);
        ctx.lineTo(125, 98);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Sweeping glossy raven Edo coiffure & crossed golden kanzashi hairpins
        ctx.fillStyle = '#1C1720';
        ctx.beginPath();
        ctx.moveTo(-98, 20);
        ctx.quadraticCurveTo(-112, -88, -16, -98);
        ctx.quadraticCurveTo(68, -94, 78, -42);
        ctx.quadraticCurveTo(22, -56, -28, -46);
        ctx.quadraticCurveTo(-68, -22, -78, 36);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = outline;
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.moveTo(-126, -78);
        ctx.lineTo(24, -48);
        ctx.stroke();
        ctx.strokeStyle = '#F2C65A';
        ctx.lineWidth = 5.2;
        ctx.stroke();

        // Camellia flower hair clasp
        ctx.fillStyle = '#E55B88';
        ctx.strokeStyle = outline;
        ctx.lineWidth = 3;
        for (let p = 0; p < 5; p++) {
          const ang = (p * Math.PI * 2) / 5;
          ctx.beginPath();
          ctx.arc(-52 + Math.cos(ang) * 14, -56 + Math.sin(ang) * 14, 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.fillStyle = '#FFE39C';
        ctx.beginPath();
        ctx.arc(-52, -56, 8, 0, Math.PI * 2);
        ctx.fill();

        // Sharp fierce rose-crimson noble eye
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.moveTo(-4, -8);
        ctx.lineTo(54, -20);
        ctx.lineTo(48, 6);
        ctx.lineTo(2, 6);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = outline;
        ctx.lineWidth = 3.6;
        ctx.stroke();
        ctx.fillStyle = '#8F1E48';
        ctx.beginPath();
        ctx.arc(28, -7, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#F06A96';
        ctx.beginPath();
        ctx.arc(29, -7, 6.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#181210';
        ctx.beginPath();
        ctx.arc(30, -7, 3.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(25, -11, 2.8, 0, Math.PI * 2);
        ctx.fill();

        // Sweeping foreground open iron war-fan corner
        ctx.fillStyle = '#F7DCE6';
        ctx.strokeStyle = outline;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(-140, 108);
        ctx.arc(-140, 108, 128, -1.25, -0.18);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#C94A74';
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.arc(-140, 108, 114, -1.2, -0.22);
        ctx.stroke();

        // Rose-gold eye flare
        ctx.strokeStyle = 'rgba(255, 186, 210, 0.94)';
        ctx.lineWidth = 3.0;
        ctx.beginPath();
        ctx.moveTo(-8, -7);
        ctx.lineTo(94, -15);
        ctx.stroke();
      } else if (id === 'gin') {
        // GIN: Obsidian-clad samurai marksman close-up — silver moon-crest kabuto + lunar eye flare + drawn silver arrow!
        // Silver lamellar collar armor
        ctx.fillStyle = '#2E333C';
        ctx.strokeStyle = outline;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(-125, 98);
        ctx.lineTo(-74, 46);
        ctx.lineTo(86, 46);
        ctx.lineTo(125, 98);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Obsidian kabuto visor & sweeping silver crescent moon crest
        ctx.fillStyle = '#242932';
        ctx.beginPath();
        ctx.moveTo(-92, -32);
        ctx.quadraticCurveTo(-84, -104, 4, -106);
        ctx.quadraticCurveTo(86, -98, 92, -34);
        ctx.quadraticCurveTo(8, -54, -92, -32);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#E6F0FA';
        ctx.beginPath();
        ctx.moveTo(22, -52);
        ctx.quadraticCurveTo(82, -74, 96, -118);
        ctx.quadraticCurveTo(60, -82, 8, -70);
        ctx.quadraticCurveTo(-48, -80, -86, -112);
        ctx.quadraticCurveTo(-68, -68, -4, -50);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Piercing cool silver-moon marksman eye
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.moveTo(-6, -8);
        ctx.lineTo(54, -18);
        ctx.lineTo(48, 6);
        ctx.lineTo(0, 6);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = outline;
        ctx.lineWidth = 3.8;
        ctx.stroke();
        ctx.fillStyle = '#3A5A7C';
        ctx.beginPath();
        ctx.arc(28, -6, 10.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#C8E6FF';
        ctx.beginPath();
        ctx.arc(29, -6, 6.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#141820';
        ctx.beginPath();
        ctx.arc(30, -6, 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(25, -10, 2.8, 0, Math.PI * 2);
        ctx.fill();

        // Dark armored menpo jaw guard
        ctx.fillStyle = '#242932';
        ctx.beginPath();
        ctx.moveTo(-48, 22);
        ctx.lineTo(66, 16);
        ctx.lineTo(52, 58);
        ctx.quadraticCurveTo(4, 72, -46, 52);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Foreground gleaming silver arrowhead & taut bowstring
        ctx.strokeStyle = '#E6F0FA';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(-88, -96);
        ctx.lineTo(-96, 108);
        ctx.stroke();
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = outline;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(-120, 42);
        ctx.lineTo(36, 36);
        ctx.lineTo(18, 22);
        ctx.lineTo(68, 36);
        ctx.lineTo(18, 50);
        ctx.lineTo(36, 36);
        ctx.stroke();
        ctx.fill();

        // Moonlight silver horizontal eye flare
        ctx.strokeStyle = 'rgba(220, 240, 255, 0.94)';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(-8, -6);
        ctx.lineTo(96, -12);
        ctx.stroke();
      }

      // Dynamic diagonal blade sheen slashing across portrait corner
      const glintShift = ((frame || 0) * 14) % 240;
      ctx.strokeStyle = 'rgba(255, 250, 232, 0.72)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-165 + glintShift * 0.45, 105);
      ctx.lineTo(165 + glintShift * 0.45, -85);
      ctx.stroke();

      ctx.restore();
    }

    // =========================================================================
    //  ARCADE HUD & WOODBLOCK CENTER CALLOUTS
    // =========================================================================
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
      const isTrials = !!(game.trialsStatus && game.trialsStatus.active);
      const roundLabel = isTrials
        ? 'TRIALS'
        : game.mode === 'training'
        ? 'DOJO'
        : game.wins[0] === 1 && game.wins[1] === 1
        ? 'FINAL ROUND'
        : 'ROUND ' + game.roundNum;
      ctx.fillText(roundLabel, W * 0.5, 98);

      // === ARCADE LADDER PROGRESS BADGE (sits cleanly beneath ROUND box, zero HP bar overlap) ===
      if (game.ladderStatus && game.ladderStatus.active) {
        const ls = game.ladderStatus;
        const bx = W * 0.5 - 52;
        const by = 110;
        const bw = 104;
        const bh = 20;
        ctx.fillStyle = '#921B16';
        ctx.fillRect(bx, by, bw, bh);
        ctx.strokeStyle = '#E8B84B';
        ctx.lineWidth = 1.6;
        ctx.strokeRect(bx + 0.8, by + 0.8, bw - 1.6, bh - 1.6);
        ctx.fillStyle = '#FFF5DC';
        ctx.font = 'bold 11px monospace';
        ctx.fillText(`LADDER ${ls.stageNum}/${ls.totalStages}`, W * 0.5, by + 10.5);
      }
      ctx.restore();

      // === HEALTH BARS ===
      this.drawFighterHUD(ctx, p1, 0, W * 0.5 - centerW * 0.5 - 12 - barW, barY, barW, barH, game);
      this.drawFighterHUD(ctx, p2, 1, W * 0.5 + centerW * 0.5 + 12, barY, barW, barH, game);

      // === SPIRIT SUPER METERS ===
      this.drawMeterHUD(ctx, p1, 0, 36, H - 54, 300, 18, game.frame);
      this.drawMeterHUD(ctx, p2, 1, W - 36 - 300, H - 54, 300, 18, game.frame);

      // === COMBO COUNTERS ===
      if (p2.comboCount >= 2) {
        this.drawComboCallout(ctx, 118, 178, p2.comboCount, p2.comboDamage, '#C82820', 'left');
      }
      if (p1.comboCount >= 2) {
        this.drawComboCallout(ctx, W - 118, 178, p1.comboCount, p1.comboDamage, '#1E3A52', 'right');
      }

      // Combo Trials Sequence HUD (top-sky banner + bottom tip bar)
      if (game.trialsStatus && game.trialsStatus.active) {
        this.drawTrialsHUD(ctx, W, H, p1, p2, game);
      }

      // Training Mode Frame Data Lab Strip (pure read-only telemetry)
      if ((game.mode === 'training' && !(game.trialsStatus && game.trialsStatus.active)) || game.showHitboxes) {
        this.drawDojoFrameData(ctx, W, H, p1, p2, game);
      }
    }

    drawTrialsHUD(ctx, W, H, p1, p2, game) {
      const ts = game.trialsStatus;
      if (!ts || !ts.active) return;

      const steps = ts.steps || [];
      const stepCount = steps.length;
      const pw = Math.min(760, Math.max(580, stepCount * 168 + 64));
      const ph = 90;
      const px = W * 0.5 - pw * 0.5;
      const py = 114;

      ctx.save();
      // Woodblock lacquer combo trial scroll panel
      ctx.fillStyle = ts.failFlashTimer > 0 ? 'rgba(62, 16, 18, 0.93)' : 'rgba(18, 16, 14, 0.91)';
      ctx.fillRect(px, py, pw, ph);
      ctx.strokeStyle = ts.clearedNow ? '#7BF1A8' : ts.failFlashTimer > 0 ? '#E6392E' : '#C9963B';
      ctx.lineWidth = 2.4;
      ctx.strokeRect(px, py, pw, ph);
      ctx.strokeStyle = 'rgba(242, 233, 216, 0.2)';
      ctx.lineWidth = 1;
      ctx.strokeRect(px + 3, py + 3, pw - 6, ph - 6);

      // Header row: Trial badge + name + completion status
      ctx.fillStyle = ts.clearedNow ? '#2E7D4F' : '#C82820';
      ctx.fillRect(px + 9, py + 8, 124, 19);
      ctx.fillStyle = '#FFF5DC';
      ctx.font = 'bold 10.5px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`TRIAL ${ts.trialNum}/${ts.trialTotal} · ${ts.tier}`, px + 71, py + 17.5);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#FFE39C';
      ctx.font = 'bold 13px monospace';
      ctx.fillText(`${ts.fighterName} · ${ts.name} (${ts.nameJp})`, px + 142, py + 17.5);

      ctx.textAlign = 'right';
      if (ts.clearedNow) {
        ctx.fillStyle = '#7BF1A8';
        ctx.font = 'bold 12px monospace';
        ctx.fillText(`✓ CLEARED! (${ts.clearDamage} DMG)`, px + pw - 12, py + 17.5);
      } else if (ts.failFlashTimer > 0) {
        ctx.fillStyle = '#FF8A7A';
        ctx.font = 'bold 11.5px monospace';
        ctx.fillText('COMBO DROPPED · RESET', px + pw - 12, py + 17.5);
      } else if (ts.completed) {
        ctx.fillStyle = '#7BF1A8';
        ctx.font = 'bold 11.5px monospace';
        ctx.fillText(`✓ CLEARED · STEP ${ts.stepIndex}/${stepCount}`, px + pw - 12, py + 17.5);
      } else {
        ctx.fillStyle = '#E5DAC5';
        ctx.font = 'bold 11.5px monospace';
        ctx.fillText(`STEP ${ts.stepIndex}/${stepCount}`, px + pw - 12, py + 17.5);
      }

      // Step-by-step sequence boxes
      const arrowW = 22;
      const innerW = pw - 24;
      const cardW = Math.floor((innerW - arrowW * Math.max(0, stepCount - 1)) / Math.max(1, stepCount));
      const cardH = 48;
      const cardY = py + 33;
      const startX = px + 12 + Math.floor((innerW - (cardW * stepCount + arrowW * Math.max(0, stepCount - 1))) * 0.5);

      for (let i = 0; i < stepCount; i++) {
        const st = steps[i];
        const cx = startX + i * (cardW + arrowW);
        const isDone = i < ts.stepIndex || ts.clearedNow;
        const isCurrent = !ts.clearedNow && i === ts.stepIndex;

        // Card fill & border
        ctx.fillStyle = isDone
          ? 'rgba(42, 118, 72, 0.92)'
          : isCurrent
          ? 'rgba(176, 46, 32, 0.90)'
          : 'rgba(36, 32, 28, 0.92)';
        ctx.fillRect(cx, cardY, cardW, cardH);

        ctx.strokeStyle = isDone ? '#7BF1A8' : isCurrent ? '#FFE084' : 'rgba(201, 150, 59, 0.45)';
        ctx.lineWidth = isCurrent ? 2.4 : 1.5;
        ctx.strokeRect(cx, cardY, cardW, cardH);

        // Input key badge pill
        const pillW = Math.min(cardW - 12, Math.max(44, st.input.length * 8 + 14));
        ctx.fillStyle = isDone ? '#E8FFE8' : isCurrent ? '#FFE084' : '#F2E9D8';
        ctx.fillRect(cx + 6, cardY + 6, pillW, 17);
        ctx.fillStyle = '#141210';
        ctx.font = 'bold 10.5px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(st.input, cx + 6 + pillW * 0.5, cardY + 14.8);

        // Checkmark or step number in top-right of card
        ctx.textAlign = 'right';
        ctx.fillStyle = isDone ? '#9CF7BE' : isCurrent ? '#FFF4C8' : '#A69A86';
        ctx.font = 'bold 12px monospace';
        ctx.fillText(isDone ? '✓' : String(i + 1), cx + cardW - 7, cardY + 15);

        // Move kanji + name
        ctx.textAlign = 'left';
        ctx.fillStyle = '#FFF7E8';
        ctx.font = 'bold 11px monospace';
        const label = `${st.kanji} ${st.name}`;
        const maxChars = Math.max(8, Math.floor((cardW - 12) / 6.7));
        const clipped = label.length > maxChars ? label.slice(0, maxChars - 1) + '…' : label;
        ctx.fillText(clipped, cx + 6, cardY + 36);

        // Connector arrow between steps
        if (i < stepCount - 1) {
          ctx.fillStyle = isDone ? '#7BF1A8' : '#E8B84B';
          ctx.font = 'bold 15px monospace';
          ctx.textAlign = 'center';
          ctx.fillText('→', cx + cardW + arrowW * 0.5, cardY + cardH * 0.5 + 1);
        }
      }

      // Bottom compact Tip & Hotkeys strip (when Frame Data Lab isn't occupying bottom-center)
      if (!game.showHitboxes) {
        const bw = 548;
        const bh = 48;
        const bx = W * 0.5 - bw * 0.5;
        const by = H - bh - 12;
        ctx.fillStyle = 'rgba(18, 16, 14, 0.88)';
        ctx.fillRect(bx, by, bw, bh);
        ctx.strokeStyle = '#C9963B';
        ctx.lineWidth = 1.8;
        ctx.strokeRect(bx, by, bw, bh);

        ctx.textAlign = 'center';
        ctx.fillStyle = '#FFE39C';
        ctx.font = 'bold 11px monospace';
        ctx.fillText(ts.tip || '', W * 0.5, by + 16);
        ctx.fillStyle = '#D5C7AD';
        ctx.font = 'bold 10px monospace';
        ctx.fillText('[TAB] RESET POS  ·  [P/N] PREV/NEXT TRIAL  ·  [L] TRIAL LIST  ·  [B] FRAME DATA', W * 0.5, by + 35);
      }
      ctx.restore();
    }

    drawDojoFrameData(ctx, W, H, p1, p2, game) {
      if (this._lastDojoFighterId !== p1.data.id) {
        this._lastDojoFighterId = p1.data.id;
        this._lastDojoMove = null;
      }
      if (p1.currentMove) {
        this._lastDojoMove = {
          move: p1.currentMove,
          frame: p1.moveFrame,
          activeNow: true,
          hit: !!p1.moveHasHit,
          blocked: !!p1.moveWasBlocked,
        };
      } else if (this._lastDojoMove) {
        this._lastDojoMove.activeNow = false;
      }

      const pw = 548;
      const ph = 70;
      const px = W * 0.5 - pw * 0.5;
      const py = H - ph - 12;

      ctx.save();
      // Lacquer woodblock panel frame
      ctx.fillStyle = 'rgba(18, 16, 14, 0.90)';
      ctx.fillRect(px, py, pw, ph);
      ctx.strokeStyle = '#C9963B';
      ctx.lineWidth = 2;
      ctx.strokeRect(px, py, pw, ph);
      ctx.strokeStyle = 'rgba(242, 233, 216, 0.22)';
      ctx.lineWidth = 1;
      ctx.strokeRect(px + 3, py + 3, pw - 6, ph - 6);

      // Top-left LAB badge
      ctx.fillStyle = '#C82820';
      ctx.fillRect(px + 8, py + 7, 108, 17);
      ctx.fillStyle = '#FFF5E0';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('FRAME DATA LAB', px + 62, py + 15.5);

      const rec = this._lastDojoMove;
      if (rec && rec.move) {
        const m = rec.move;
        const startup = m.startup || 0;
        const active = m.active || 0;
        const recovery = m.recovery || 0;
        const total = Math.max(1, startup + active + recovery);
        const remAfterFirstActive = Math.max(0, active - 1) + recovery;
        const onHitVal = m.knockdown ? 'KD' : (m.hitstun || 0) - remAfterFirstActive;
        const onBlkVal = m.type === 'unblockable' ? 'UNBLK' : (m.blockstun || 0) - remAfterFirstActive;
        const fmtAdv = (v) => (typeof v === 'string' ? v : (v >= 0 ? '+' + v + 'f' : v + 'f'));

        // Move name & damage
        ctx.textAlign = 'left';
        ctx.fillStyle = '#FFE39C';
        ctx.font = 'bold 12px monospace';
        ctx.fillText(`${p1.data.name} · ${m.kanji || ''} ${m.name}`, px + 124, py + 15.5);

        // Right-aligned On-Hit / On-Block / Damage chips
        ctx.textAlign = 'right';
        const advHitStr = `HIT ${fmtAdv(onHitVal)}`;
        const advBlkStr = `BLK ${fmtAdv(onBlkVal)}`;
        ctx.font = 'bold 11px monospace';
        ctx.fillStyle = '#F2E9D8';
        ctx.fillText(`DMG ${m.damage}`, px + pw - 10, py + 15.5);

        ctx.fillStyle = typeof onBlkVal === 'number' && onBlkVal >= 0 ? '#7BF1A8' : '#F4B961';
        ctx.fillText(advBlkStr, px + pw - 74, py + 15.5);

        ctx.fillStyle = onHitVal === 'KD' || (typeof onHitVal === 'number' && onHitVal >= 0) ? '#7BF1A8' : '#FF8A7A';
        ctx.fillText(advHitStr, px + pw - 146, py + 15.5);

        // Visual color-coded Startup / Active / Recovery frame bar
        const bx = px + 10;
        const by = py + 29;
        const bw = pw - 20;
        const bh = 16;
        ctx.fillStyle = '#100E0D';
        ctx.fillRect(bx, by, bw, bh);

        const segW = bw / total;
        for (let f = 0; f < total; f++) {
          let col = '#D99B38'; // Recovery
          if (f < startup) col = '#4EA3D1'; // Startup
          else if (f < startup + active) col = '#E6392E'; // Active
          const sx = bx + f * segW;
          ctx.fillStyle = col;
          ctx.fillRect(sx + 0.6, by + 1.5, Math.max(1.2, segW - 1.2), bh - 3);
        }

        // Playhead highlight for current move frame
        const curF = Math.min(total - 1, Math.max(0, rec.frame));
        const cx = bx + (curF + 0.5) * segW;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(cx - 1.5, by - 2, 3, bh + 4);
        ctx.strokeStyle = '#141210';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx, by, bw, bh);

        // Bottom metrics & legend row
        ctx.font = 'bold 10.5px monospace';
        ctx.textAlign = 'left';
        const phase =
          curF < startup ? 'STARTUP' : curF < startup + active ? 'ACTIVE' : 'RECOVERY';
        const statusTag = rec.hit ? ' · HIT!' : rec.blocked ? ' · BLOCKED' : '';
        ctx.fillStyle = '#8CCDF2';
        ctx.fillText(`S:${startup}f`, px + 10, py + 56);
        ctx.fillStyle = '#FF7B70';
        ctx.fillText(`A:${active}f`, px + 62, py + 56);
        ctx.fillStyle = '#F2C36B';
        ctx.fillText(`R:${recovery}f`, px + 114, py + 56);
        ctx.fillStyle = '#E5DAC5';
        ctx.fillText(`TOT:${total}f`, px + 170, py + 56);
        ctx.fillStyle = rec.hit ? '#7BF1A8' : '#FFE39C';
        ctx.fillText(`${phase} f${curF + 1}/${total}${statusTag}`, px + 242, py + 56);

        // Right legend swatches
        ctx.textAlign = 'right';
        ctx.fillStyle = '#8CF5AE';
        ctx.fillText('■ HURT', px + pw - 62, py + 56);
        ctx.fillStyle = '#FF6961';
        ctx.fillText('■ HIT', px + pw - 10, py + 56);
      } else {
        // Idle Dojo guide before first attack
        ctx.textAlign = 'left';
        ctx.fillStyle = '#F2E9D8';
        ctx.font = 'bold 11.5px monospace';
        ctx.fillText('PERFORM ANY ATTACK TO INSPECT LIVE FRAME DATA', px + 124, py + 15.5);

        ctx.fillStyle = '#D5C7AD';
        ctx.font = 'bold 10.5px monospace';
        ctx.fillText('[F] Light  [G] Heavy  [R] Special  [S+R] Super  [B] Toggle Hitboxes', px + 10, py + 42);
        ctx.fillStyle = '#8CF5AE';
        ctx.fillText('■ HURTBOX', px + 10, py + 58);
        ctx.fillStyle = '#FF6961';
        ctx.fillText('■ HITBOX', px + 92, py + 58);
        ctx.fillStyle = '#8CCDF2';
        ctx.fillText('■ STARTUP', px + 172, py + 58);
        ctx.fillStyle = '#F2C36B';
        ctx.fillText('■ RECOVERY  |  Auto-Heal & Full Spirit ON', px + 256, py + 58);
      }
      ctx.restore();
    }

    renderRosterCard(targetCanvas, fighterIdx, opts) {
      if (!targetCanvas) return;
      const fData = IB.FIGHTERS[fighterIdx];
      if (!fData) return;
      const ctx = targetCanvas.getContext('2d');
      const W = targetCanvas.width;
      const H = targetCanvas.height;
      const pal = fData.palette;

      ctx.save();
      ctx.clearRect(0, 0, W, H);

      // Woodblock sky/washi gradient tinted with fighter's signature ink hue
      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#F5ECD8');
      bg.addColorStop(0.68, '#E7D9BD');
      bg.addColorStop(1, '#D6C4A3');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // Subtle rising-sun / moon ink disc behind warrior
      ctx.fillStyle = hexAlpha(pal.primary, 0.22);
      ctx.beginPath();
      ctx.arc(W * 0.5, H * 0.44, Math.min(W, H) * 0.36, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = hexAlpha(pal.primary, 0.42);
      ctx.lineWidth = 2;
      ctx.stroke();

      // Subtle diagonal sumi-e speed accents
      ctx.strokeStyle = 'rgba(20, 18, 16, 0.06)';
      ctx.lineWidth = 3;
      for (let i = -2; i < 6; i++) {
        ctx.beginPath();
        ctx.moveTo(i * 46, H);
        ctx.lineTo(i * 46 + 75, 0);
        ctx.stroke();
      }

      // Large translucent Kanji watermark
      ctx.fillStyle = hexAlpha(pal.primary, 0.14);
      ctx.font = `900 ${Math.round(H * 0.66)}px serif`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(fData.kanji, W - 8, H * 0.50);

      // Ground ink band (scales cleanly across 4:3 and 16:9 portrait canvases)
      const groundH = Math.max(14, Math.round(H * 0.11));
      ctx.fillStyle = '#2B241E';
      ctx.fillRect(0, H - groundH, W, groundH);
      ctx.fillStyle = '#C9963B';
      ctx.fillRect(0, H - groundH - 1, W, 2);

      // Render actual cel-shaded Fighter sprite with full weapon & flowing cloth
      const mockFighter = new IB.Fighter(0, fData, 640, 1);
      mockFighter.animTime = 14 + fighterIdx * 7;
      for (let step = 0; step < 8; step++) {
        mockFighter.updateCloth();
      }
      const mockGame = { stage: IB.STAGES[0], frame: 20, superFreeze: 0, koFlash: 0 };

      const hScale = H / 180;
      const baseScale =
        (opts && opts.scale) ||
        (fData.id === 'tetsu'
          ? 0.54
          : fData.id === 'suzaku' || fData.id === 'yuki' || fData.id === 'genjo' || fData.id === 'gin'
          ? 0.55
          : fData.id === 'tsubaki'
          ? 0.59
          : 0.61) * hScale;
      const anchorX =
        (opts && opts.anchorX) ||
        (fData.id === 'yuki'
          ? W * 0.40
          : fData.id === 'genjo' || fData.id === 'gin'
          ? W * 0.42
          : fData.id === 'tsubaki'
          ? W * 0.43
          : W * 0.44);
      const anchorY = (opts && opts.anchorY) || H - Math.round(groundH * 0.68);

      ctx.save();
      ctx.translate(anchorX, anchorY);
      ctx.scale(baseScale, baseScale);
      ctx.translate(-mockFighter.x, -IB.CONFIG.GROUND_Y);
      this.drawFighter(ctx, mockFighter, mockGame);
      ctx.restore();

      // Crisp inner woodblock border
      ctx.strokeStyle = '#141210';
      ctx.lineWidth = 3;
      ctx.strokeRect(1.5, 1.5, W - 3, H - 3);
      ctx.restore();
    }

    drawFighterHUD(ctx, f, idx, x, y, w, h, game) {
      const isP1 = idx === 0;
      const hpRatio = Math.max(0, f.hp / f.data.maxHp);
      const dispRatio = Math.max(0, f.displayHp / f.data.maxHp);

      ctx.save();
      ctx.fillStyle = '#181614';
      ctx.fillRect(x - 4, y - 4, w + 8, h + 8);
      ctx.fillStyle = '#2B2622';
      ctx.fillRect(x, y, w, h);

      // Delayed damage trail
      ctx.fillStyle = '#C82820';
      if (isP1) {
        ctx.fillRect(x + w * (1 - dispRatio), y, w * dispRatio, h);
      } else {
        ctx.fillRect(x, y, w * dispRatio, h);
      }

      // Actual HP fill with subtle cel top-highlight bevel
      const hpBase = hpRatio < 0.25 ? '#E0422A' : isP1 ? '#E0A832' : '#3C846E';
      const hpGrad = ctx.createLinearGradient(0, y, 0, y + h);
      hpGrad.addColorStop(0, shadeHex(hpBase, 0.22));
      hpGrad.addColorStop(0.45, hpBase);
      hpGrad.addColorStop(1, shadeHex(hpBase, -0.22));
      ctx.fillStyle = hpGrad;
      if (isP1) {
        ctx.fillRect(x + w * (1 - hpRatio), y, w * hpRatio, h);
      } else {
        ctx.fillRect(x, y, w * hpRatio, h);
      }

      // Segment notches every 25%
      ctx.fillStyle = 'rgba(20, 18, 16, 0.28)';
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
      const isShadowHud = isShadowMirrorFighter(f, game);
      const sealX = isP1 ? x - 44 : x + w + 8;
      ctx.fillStyle = isShadowHud ? '#16121C' : f.data.palette.primary;
      ctx.fillRect(sealX, y - 4, 36, 36);
      ctx.strokeStyle = isShadowHud ? '#C92B4A' : '#181614';
      ctx.lineWidth = 3;
      ctx.strokeRect(sealX, y - 4, 36, 36);
      ctx.fillStyle = isShadowHud ? '#FF6B88' : '#F4EAD5';
      ctx.font = 'bold 22px serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(isShadowHud ? '影' : f.data.kanji, sealX + 18, y + 15);

      const tag = isP1 ? 'P1' : game.p2IsCpu ? 'CPU (' + IB.cpu.difficulty.toUpperCase() + ')' : 'P2';
      const displayName = isShadowHud ? `影 ${f.data.name}` : f.data.name;
      ctx.font = 'bold 15px monospace';
      ctx.textAlign = isP1 ? 'left' : 'right';
      const labelText = `${displayName}  [${tag}]`;
      const labelX = isP1 ? x + 4 : x + w - 4;
      const labelY = y + h + 22;
      if (game.superFreeze > 0) {
        ctx.fillStyle = '#F4EAD5';
      } else {
        ctx.strokeStyle = 'rgba(244, 234, 213, 0.88)';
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

      const pulse = full ? 0.82 + Math.sin(frame * 0.25) * 0.18 : 1;
      const mGrad = ctx.createLinearGradient(0, y, 0, y + h);
      if (full) {
        mGrad.addColorStop(0, `rgba(255, 240, 170, ${pulse})`);
        mGrad.addColorStop(1, `rgba(218, 158, 42, ${pulse})`);
      } else {
        mGrad.addColorStop(0, '#E24432');
        mGrad.addColorStop(1, '#9E1D16');
      }
      ctx.fillStyle = mGrad;
      if (isP1) {
        ctx.fillRect(x, y, w * ratio, h);
      } else {
        ctx.fillRect(x + w * (1 - ratio), y, w * ratio, h);
      }

      ctx.font = 'bold 12px monospace';
      ctx.textAlign = isP1 ? 'left' : 'right';
      ctx.fillStyle = full ? '#FFE084' : '#F4EAD5';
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
      ctx.font = 'bold 46px serif';
      ctx.fillText(`${count} HIT!`, x + 3, y + 3);
      ctx.fillStyle = color;
      ctx.fillText(`${count} HIT!`, x, y);
      ctx.strokeStyle = '#FFF5DD';
      ctx.lineWidth = 1.2;
      ctx.strokeText(`${count} HIT!`, x, y);
      ctx.font = 'bold 15px monospace';
      ctx.fillStyle = '#141210';
      ctx.fillText(`${dmg} DMG`, x, y + 25);
      ctx.restore();
    }

    drawCenterBanner(ctx, W, H, text, kanji, sub, timer) {
      ctx.save();
      const alpha = timer < 12 ? timer / 12 : 1;
      ctx.globalAlpha = alpha;

      const by = H * 0.36 - 44;
      const bh = 124;

      // Bold brush-slashed dark lacquer ribbon
      ctx.fillStyle = 'rgba(18, 15, 14, 0.9)';
      ctx.beginPath();
      ctx.moveTo(0, by + 6);
      ctx.lineTo(W, by - 6);
      ctx.lineTo(W, by + bh - 6);
      ctx.lineTo(0, by + bh + 6);
      ctx.closePath();
      ctx.fill();

      // Vermilion & gold double trim borders
      ctx.strokeStyle = '#C82820';
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.moveTo(0, by + 6);
      ctx.lineTo(W, by - 6);
      ctx.moveTo(0, by + bh + 6);
      ctx.lineTo(W, by + bh - 6);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(232, 184, 75, 0.65)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, by + 13);
      ctx.lineTo(W, by + 1);
      ctx.moveTo(0, by + bh - 1);
      ctx.lineTo(W, by + bh - 13);
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      if (kanji) {
        ctx.fillStyle = '#E0382C';
        ctx.font = 'bold 34px serif';
        ctx.fillText(kanji, W * 0.5, by + 30);
      }
      ctx.fillStyle = '#141210';
      ctx.font = 'bold 54px serif';
      ctx.fillText(text, W * 0.5 + 3, by + 73);
      ctx.fillStyle = '#FFF7E6';
      ctx.fillText(text, W * 0.5, by + 70);

      if (sub) {
        ctx.fillStyle = '#F2C96B';
        ctx.font = 'bold 15px monospace';
        ctx.fillText(sub, W * 0.5, by + 105);
      }
      ctx.restore();
    }

    // Non-blocking woodblock opponent battle taunt strip during Ladder Round 1 intro
    drawLadderTaunt(ctx, W, H, game) {
      const ls = game.ladderStatus;
      if (!ls || !ls.taunt) return;
      const t = game.roundStateTimer || 0;
      const alpha = t < 12 ? Math.max(0, t / 12) : t > 70 ? Math.max(0, (78 - t) / 8) : 1;
      if (alpha <= 0.02) return;

      const opp = IB.FIGHTERS[ls.opponentIdx] || game.fighters[1].data;
      const boxW = 680;
      const boxH = 56;
      const bx = W * 0.5 - boxW * 0.5;
      const by = 142;

      ctx.save();
      ctx.globalAlpha = alpha;

      // Dark sumi lacquer subtitle plate with gold double-border (sits cleanly between LADDER badge and ROUND banner)
      ctx.fillStyle = 'rgba(18, 15, 14, 0.90)';
      ctx.fillRect(bx, by, boxW, boxH);
      ctx.strokeStyle = '#C9963B';
      ctx.lineWidth = 2.4;
      ctx.strokeRect(bx, by, boxW, boxH);
      ctx.strokeStyle = 'rgba(242, 233, 216, 0.25)';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + 3.5, by + 3.5, boxW - 7, boxH - 7);

      // Left opponent kanji hanko seal
      const sealCol = opp && opp.palette ? opp.palette.primary : '#C82820';
      ctx.fillStyle = sealCol;
      ctx.fillRect(bx + 10, by + 9, 38, 38);
      ctx.strokeStyle = '#141210';
      ctx.lineWidth = 2;
      ctx.strokeRect(bx + 10, by + 9, 38, 38);
      ctx.fillStyle = '#FFF7E6';
      ctx.font = 'bold 22px serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(opp ? opp.kanji : '敵', bx + 29, by + 28);

      // Speaker tag + Stage title
      ctx.textAlign = 'left';
      ctx.fillStyle = '#E8B84B';
      ctx.font = 'bold 11px monospace';
      const header = `${opp ? opp.name : 'OPPONENT'} · LADDER ${ls.stageNum}/${ls.totalStages} (${ls.title || ls.difficulty.toUpperCase()})`;
      ctx.fillText(header, bx + 60, by + 18);

      // Spoken taunt quote
      ctx.fillStyle = '#FFF7E8';
      ctx.font = 'italic bold 15.5px Georgia, serif';
      ctx.fillText(`“${ls.taunt}”`, bx + 60, by + 39);

      ctx.restore();
    }
  }

  IB.Renderer = Renderer;
})(window);
