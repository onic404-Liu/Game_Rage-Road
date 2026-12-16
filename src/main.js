// src/main.js — Main loop coordinator, hit-stop timer, act timeline, HUD sync, and boot entrypoint

import { state, resetState, clamp } from './state.js';
import {
  initInput,
  updateInput,
  setVirtualSteer,
  triggerSnapSling,
  triggerSpineDecouple,
  triggerTailBomb,
} from './input.js';
import { updateScenery, updatePhysics } from './physics.js';
import { updateEntities } from './entities.js';
import { initRenderer, resizeRenderer, renderScene } from './renderer.js';
import { initAudio, updateAudio } from './audio.js';

let rafId = 0;
let lastTime = 0;
let initialized = false;
let hudEls = null;

function formatClock(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function getHudEls() {
  if (typeof document === 'undefined') return null;
  if (hudEls) return hudEls;
  const hpText = document.getElementById('hud-hp-text');
  if (!hpText) return null;
  hudEls = {
    hpText,
    hpBar: document.getElementById('hud-hp-bar'),
    tempStatus: document.getElementById('hud-temp-status'),
    tempBar: document.getElementById('hud-temp-bar'),
    spineTag: document.getElementById('hud-spine-tag'),
    spineMods: document.getElementById('hud-spine-mods'),
    synergy: document.getElementById('hud-synergy'),
    ultStatus: document.getElementById('hud-ult-status'),
    timer: document.getElementById('hud-timer'),
    act: document.getElementById('hud-act'),
    progressWrap: document.getElementById('hud-boss-progress-wrap'),
    progressLabel: document.getElementById('hud-progress-label'),
    progressBar: document.getElementById('hud-progress-bar'),
    bossWrap: document.getElementById('hud-boss-hp-wrap'),
    bossName: document.getElementById('hud-boss-name'),
    bossHpText: document.getElementById('hud-boss-hp-text'),
    bossBar: document.getElementById('hud-boss-bar'),
    muteBtn: document.getElementById('hud-mute-btn'),
    kills: document.getElementById('hud-kills'),
    grafts: document.getElementById('hud-grafts'),
    score: document.getElementById('hud-score'),
    combo: document.getElementById('hud-combo'),
    tutorial: document.getElementById('hud-tutorial'),
    touchSling: document.getElementById('touch-sling'),
    touchBomb: document.getElementById('touch-bomb'),
    touchUlt: document.getElementById('touch-ult'),
    endOverlay: document.getElementById('end-overlay'),
    endTitle: document.getElementById('end-title'),
    endSubtitle: document.getElementById('end-subtitle'),
    endGrade: document.getElementById('end-grade'),
    endScore: document.getElementById('end-score'),
    endCombo: document.getElementById('end-combo'),
    endTime: document.getElementById('end-time'),
    endKg: document.getElementById('end-kg'),
    endRestartBtn: document.getElementById('end-restart-btn'),
  };
  return hudEls;
}

function updateHud() {
  const els = getHudEls();
  if (!els) return;

  const head = state.spine && state.spine[0];
  const hp = head ? Math.max(0, Math.ceil(head.hp || 0)) : 0;
  const maxHp = head ? Math.max(1, Math.round(head.maxHp || 250)) : 250;
  const hpRatio = clamp(hp / maxHp, 0, 1);

  els.hpText.textContent = `${hp} / ${maxHp}`;
  els.hpBar.style.width = `${(hpRatio * 100).toFixed(1)}%`;
  const isLowHp = hpRatio < 0.35;
  els.hpBar.classList.toggle('low', isLowHp);
  els.hpText.classList.toggle('low', isLowHp);
  if (!isLowHp) {
    els.hpBar.style.background =
      hpRatio < 0.65
        ? 'linear-gradient(90deg, #f08c00, #ffd43b)'
        : 'linear-gradient(90deg, #2b8a3e, #51cf66)';
  } else {
    els.hpBar.style.background = '';
  }

  // Core temperature (-1.0 frozen stall -> +1.0 furnace hot)
  const temp = head ? clamp(head.temp ?? 0.48, -1, 1) : 0;
  const tempPct = clamp(((temp + 1) * 0.5) * 100, 0, 100);
  els.tempBar.style.width = `${tempPct.toFixed(1)}%`;
  const isFrost = temp < 0;
  els.tempStatus.classList.toggle('frost', isFrost);
  if (isFrost) {
    els.tempStatus.textContent = '⚠ 失速結霜中！';
    els.tempBar.style.background = 'linear-gradient(90deg, #22b8cf, #74c0fc)';
  } else if (temp >= 0.45) {
    els.tempStatus.textContent = '高溫穩定';
    els.tempBar.style.background = 'linear-gradient(90deg, #ff922b, #ff4d4d)';
  } else {
    els.tempStatus.textContent = '溫熱警戒';
    els.tempBar.style.background = 'linear-gradient(90deg, #fcc419, #ff922b)';
  }

  // Armed trailer cars (0..6) & module breakdown
  const cars = state.spine ? state.spine.slice(1) : [];
  const carCount = cars.length;
  if (carCount === 0) {
    els.spineTag.textContent = '隨行車廂 0/6・獵隼極速態';
    els.spineTag.style.color = '#74c0fc';
  } else if (carCount >= 6) {
    els.spineTag.textContent = `隨行車廂 ${carCount}/6・滿編全開！`;
    els.spineTag.style.color = '#ffe066';
  } else {
    els.spineTag.textContent = `隨行車廂 ${carCount}/6・武裝編隊`;
    els.spineTag.style.color = '#ffa94d';
  }

  let cryo = 0;
  let turbine = 0;
  let coil = 0;
  for (let i = 0; i < cars.length; i++) {
    if (cars[i].kind === 'cryo') cryo++;
    else if (cars[i].kind === 'turbine') turbine++;
    else if (cars[i].kind === 'coil') coil++;
  }
  const modParts = [];
  if (cryo > 0) modParts.push(`❄️${cryo}`);
  if (turbine > 0) modParts.push(`🔥${turbine}`);
  if (coil > 0) modParts.push(`⚡${coil}`);
  els.spineMods.textContent = modParts.join(' ');

  // Space overdrive pulse readiness
  const odTimer = state.overdriveTimer || 0;
  const odCd = state.overdriveCd || 0;
  els.ultStatus.classList.remove('ready', 'active', 'cd');
  if (odTimer > 0) {
    els.ultStatus.classList.add('active');
    els.ultStatus.textContent = `⚡ 超載中 ${odTimer.toFixed(1)}s`;
  } else if (odCd > 0) {
    els.ultStatus.classList.add('cd');
    els.ultStatus.textContent = `冷卻中 ${odCd.toFixed(1)}s`;
  } else {
    els.ultStatus.classList.add('ready');
    els.ultStatus.textContent = '就緒！';
  }

  // Clock & Act
  els.timer.textContent = formatClock(state.time);
  const actName =
    state.act >= 3
      ? '第三幕 黑日鏡海'
      : state.act === 2
        ? '第二幕 紫黑鹽暴'
        : '第一幕 蒼白鹽原';
  els.act.textContent = actName;

  // Boss HP or countdown progress
  if (state.boss) {
    els.progressWrap.classList.add('hidden');
    els.bossWrap.classList.remove('hidden');
    const isQueen = state.boss.kind === 'queen';
    els.bossName.textContent = isQueen ? '最終Boss《稜鏡女皇》' : '中盤Boss《靜默鐘擺》';
    const bHp = Math.max(0, Math.ceil(state.boss.hp || 0));
    const bMaxHp = Math.max(1, Math.round(state.boss.maxHp || (isQueen ? 720 : 420)));
    els.bossHpText.textContent = `${bHp} / ${bMaxHp}`;
    els.bossBar.style.width = `${(clamp(bHp / bMaxHp, 0, 1) * 100).toFixed(1)}%`;
  } else {
    els.bossWrap.classList.add('hidden');
    els.progressWrap.classList.remove('hidden');
    if (state.victory) {
      els.progressLabel.textContent = '黑日破滅・鹽原突圍成功！';
      els.progressBar.style.width = '100%';
    } else if (state.time < 75 && state.act < 2) {
      const rem = Math.max(0, 75 - state.time);
      els.progressLabel.textContent = `距離中盤Boss《靜默鐘擺》 ${formatClock(rem)}`;
      els.progressBar.style.width = `${(clamp(state.time / 75, 0, 1) * 100).toFixed(1)}%`;
    } else if (state.time < 165 && state.act < 3) {
      const rem = Math.max(0, 165 - state.time);
      const pct = clamp((state.time - 75) / (165 - 75), 0, 1) * 100;
      els.progressLabel.textContent = `距離最終Boss《稜鏡女皇》 ${formatClock(rem)}`;
      els.progressBar.style.width = `${pct.toFixed(1)}%`;
    } else {
      els.progressLabel.textContent = '警戒！高能目標逼近中…';
      els.progressBar.style.width = '100%';
    }
  }

  // Synergies
  if (els.synergy) {
    const syn = state.synergies || {};
    const synTags = [];
    if (syn.trinity) synTags.push('✨三色和弦(+20%傷)');
    if (syn.cryo2) synTags.push('❄️極寒共振');
    if (syn.turbine2) synTags.push('🔥雙核推進');
    if (syn.coil2) synTags.push('⚡磁場超頻');
    if (synTags.length > 0) {
      els.synergy.textContent = synTags.join('・');
      els.synergy.classList.remove('hidden');
    } else {
      els.synergy.classList.add('hidden');
    }
  }

  // Mute button & stats badges
  if (els.muteBtn) {
    const isMuted = !!state.muted;
    els.muteBtn.textContent = isMuted ? '🔇 靜音' : '🔊 音效';
    els.muteBtn.classList.toggle('muted', isMuted);
  }
  els.kills.textContent = `💀 擊殺 ${state.stats?.kills || 0}`;
  els.grafts.textContent = `🔧 嫁接 ${state.stats?.grafts || 0}`;
  if (els.score) {
    els.score.textContent = `★ ${state.stats?.score || 0}`;
  }
  if (els.combo) {
    const c = state.stats?.combo || 0;
    if (c >= 2) {
      els.combo.textContent = `🔥 x${c}`;
      els.combo.classList.remove('hidden');
    } else {
      els.combo.classList.add('hidden');
    }
  }

  // Opening mission briefing fade-out
  if (els.tutorial) {
    const tt = state.tutorialTimer || 0;
    if (state.gameOver || state.victory || tt <= 0) {
      els.tutorial.style.opacity = '0';
      els.tutorial.classList.add('hidden');
    } else {
      els.tutorial.classList.remove('hidden');
      els.tutorial.style.opacity = clamp(tt / 1.2, 0, 1).toFixed(2);
    }
  }

  // Mobile touch skill buttons sync
  if (els.touchUlt) {
    els.touchUlt.classList.remove('ready', 'active', 'cd');
    if (odTimer > 0) {
      els.touchUlt.classList.add('active');
      els.touchUlt.textContent = `⚡ ${odTimer.toFixed(1)}s`;
    } else if (odCd > 0) {
      els.touchUlt.classList.add('cd');
      els.touchUlt.textContent = `⏳ ${odCd.toFixed(1)}s`;
    } else {
      els.touchUlt.classList.add('ready');
      els.touchUlt.textContent = '⚡ 大招';
    }
  }

  if (els.touchBomb) {
    const qCd = state.qBombCd || 0;
    els.touchBomb.classList.remove('ready', 'cd', 'empty');
    if (carCount <= 0) {
      els.touchBomb.classList.add('empty');
      els.touchBomb.textContent = '💣 無車廂';
    } else if (qCd > 0) {
      els.touchBomb.classList.add('cd');
      els.touchBomb.textContent = `💣 ${qCd.toFixed(1)}s`;
    } else {
      els.touchBomb.classList.add('ready');
      els.touchBomb.textContent = '💣 斷尾彈';
    }
  }

  if (els.touchSling) {
    const hasTether = !!(
      head &&
      Array.isArray(state.tethers) &&
      state.tethers.some((t) => t && t.a === head && (t.mode === 'tether' || t.mode === 'reel'))
    );
    els.touchSling.classList.toggle('has-tether', hasTether);
  }

  // End-Screen Rating Panel
  if (els.endOverlay) {
    if (state.gameOver || state.victory) {
      els.endOverlay.classList.remove('hidden');
      const sc = state.stats?.score || 0;
      const grade = state.victory || sc >= 4500 ? 'S' : sc >= 2500 ? 'A' : sc >= 1200 ? 'B' : 'C';
      if (els.endTitle) {
        els.endTitle.textContent = state.victory ? '黑日破滅・鹽原突圍成功！' : '車隊覆滅・鹽原墜落';
        els.endTitle.classList.toggle('defeat', !state.victory);
      }
      if (els.endSubtitle) {
        els.endSubtitle.textContent = state.victory
          ? '萬聲稜鏡女皇已粉碎・自由公路暢通'
          : (head && head.temp <= -0.99 ? '敗因：爐心徹底失溫結霜' : '敗因：裝甲歸零');
      }
      if (els.endGrade) {
        els.endGrade.textContent = grade;
        els.endGrade.className = `end-grade grade-${grade.toLowerCase()}`;
      }
      if (els.endScore) els.endScore.textContent = String(sc);
      if (els.endCombo) els.endCombo.textContent = `x${state.stats?.maxCombo || 0}`;
      if (els.endTime) els.endTime.textContent = formatClock(state.time);
      if (els.endKg) els.endKg.textContent = `${state.stats?.kills || 0} / ${state.stats?.grafts || 0}`;
    } else {
      els.endOverlay.classList.add('hidden');
    }
  }
}

export function stepFrame(dt) {
  const safeDt = clamp(dt, 0.001, 0.05);

  if ((state.damageFlash || 0) > 0) {
    state.damageFlash = Math.max(0, state.damageFlash - safeDt * 1.8);
  }

  if (state.hitStopTimer > 0) {
    state.hitStopTimer = Math.max(0, state.hitStopTimer - safeDt);
    updateAudio(safeDt);
    renderScene(safeDt);
    updateHud();
    state.events.length = 0;
    return;
  }

  if (state.gameOver || state.victory || !state.started) {
    updateAudio(safeDt);
    renderScene(safeDt);
    updateHud();
    state.events.length = 0;
    return;
  }

  state.time += safeDt;
  if ((state.tutorialTimer || 0) > 0) {
    state.tutorialTimer = Math.max(0, state.tutorialTimer - safeDt);
  }
  if ((state.overdriveCd || 0) > 0) {
    state.overdriveCd = Math.max(0, state.overdriveCd - safeDt);
  }
  if ((state.qBombCd || 0) > 0) {
    state.qBombCd = Math.max(0, state.qBombCd - safeDt);
  }

  const timeAct = state.time >= 165 ? 3 : state.time >= 75 ? 2 : 1;
  if (timeAct > state.act) {
    state.act = timeAct;
  }

  updateInput(safeDt);
  updateScenery(safeDt);
  updatePhysics(safeDt);
  updateEntities(safeDt);
  updateAudio(safeDt);

  const spineLen = Math.max(0, state.spine.length - 1);
  if (spineLen > state.stats.maxSpine) {
    state.stats.maxSpine = spineLen;
  }

  renderScene(safeDt);
  updateHud();
  state.events.length = 0;
}

function frameLoop(now) {
  if (!lastTime) lastTime = now;
  const dt = (now - lastTime) / 1000;
  lastTime = now;

  stepFrame(dt);
  rafId = requestAnimationFrame(frameLoop);
}

export function startLoop() {
  if (initialized) return;
  if (typeof document === 'undefined') return;

  const canvas = document.getElementById('c');
  if (!canvas) return;

  initialized = true;
  hudEls = null;
  initRenderer(canvas);
  resizeRenderer();
  resetState();
  state.tutorialTimer = 6.0;
  initInput(canvas);
  initAudio();

  const muteBtn = document.getElementById('hud-mute-btn');
  if (muteBtn) {
    muteBtn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
    });
    muteBtn.addEventListener('mousedown', (e) => {
      e.stopPropagation();
    });
    muteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.muted = !state.muted;
      updateHud();
      muteBtn.blur();
    });
  }

  const bindSteerBtn = (btn, dir) => {
    if (!btn) return;
    const clearSteer = (e) => {
      e.stopPropagation();
      btn.classList.remove('pressed');
      setVirtualSteer(0);
    };
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      btn.classList.add('pressed');
      setVirtualSteer(dir);
    });
    btn.addEventListener('pointerup', clearSteer);
    btn.addEventListener('pointercancel', clearSteer);
    btn.addEventListener('pointerleave', clearSteer);
    btn.addEventListener('mousedown', (e) => e.stopPropagation());
    btn.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
    btn.addEventListener('click', (e) => e.stopPropagation());
    btn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
  };

  bindSteerBtn(document.getElementById('touch-left'), 1);
  bindSteerBtn(document.getElementById('touch-right'), -1);

  const touchSling = document.getElementById('touch-sling');
  if (touchSling) {
    touchSling.addEventListener('pointerdown', (e) => e.stopPropagation());
    touchSling.addEventListener('mousedown', (e) => e.stopPropagation());
    touchSling.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
    touchSling.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    touchSling.addEventListener('click', (e) => {
      e.stopPropagation();
      triggerSnapSling();
      updateHud();
      touchSling.blur();
    });
  }

  const touchBomb = document.getElementById('touch-bomb');
  if (touchBomb) {
    touchBomb.addEventListener('pointerdown', (e) => e.stopPropagation());
    touchBomb.addEventListener('mousedown', (e) => e.stopPropagation());
    touchBomb.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
    touchBomb.addEventListener('click', (e) => {
      e.stopPropagation();
      triggerTailBomb();
      updateHud();
      touchBomb.blur();
    });
  }

  const endRestartBtn = document.getElementById('end-restart-btn');
  if (endRestartBtn) {
    endRestartBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      resetState();
      state.tutorialTimer = 6.0;
      lastTime = performance.now();
      updateHud();
    });
  }

  const touchUlt = document.getElementById('touch-ult');
  if (touchUlt) {
    touchUlt.addEventListener('pointerdown', (e) => e.stopPropagation());
    touchUlt.addEventListener('mousedown', (e) => e.stopPropagation());
    touchUlt.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
    touchUlt.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    touchUlt.addEventListener('click', (e) => {
      e.stopPropagation();
      triggerSpineDecouple();
      updateHud();
      touchUlt.blur();
    });
  }

  window.addEventListener('resize', () => {
    resizeRenderer();
  });

  window.addEventListener('keydown', (ev) => {
    if ((state.gameOver || state.victory) && (ev.key === 'r' || ev.key === 'R')) {
      resetState();
      state.tutorialTimer = 6.0;
      lastTime = performance.now();
      updateHud();
    } else if (!state.gameOver && !state.victory && (state.tutorialTimer || 0) > 1.0) {
      state.tutorialTimer = 1.0;
    }
  });

  canvas.addEventListener('pointerdown', () => {
    if (state.gameOver || state.victory) {
      resetState();
      state.tutorialTimer = 6.0;
      lastTime = performance.now();
      updateHud();
    } else if ((state.tutorialTimer || 0) > 1.0) {
      state.tutorialTimer = 1.0;
    }
  });

  window.__KILN_HERTZ__ = {
    state,
    resetState,
    stepFrame,
  };

  updateHud();
  lastTime = performance.now();
  rafId = requestAnimationFrame(frameLoop);
}

export function stopLoop() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  initialized = false;
  hudEls = null;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startLoop);
  } else {
    startLoop();
  }
}
