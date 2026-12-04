/* 音效：WebAudio 合成，全部由可见事件触发；无外部音频资源。 */
"use strict";

function createAudio() {
  let on = true, ctx = null;
  const ac = () => ctx || (ctx = new (window.AudioContext || window.webkitAudioContext)());
  function tone(f, d, type, g, delay, slide) {
    if (!on) return;
    try {
      const c = ac(), t = c.currentTime + (delay || 0);
      const o = c.createOscillator(), gn = c.createGain();
      o.type = type || "sine";
      o.frequency.setValueAtTime(f, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + d);
      gn.gain.setValueAtTime(g || .15, t);
      gn.gain.exponentialRampToValueAtTime(.0001, t + d);
      o.connect(gn); gn.connect(c.destination);
      o.start(t); o.stop(t + d + .02);
    } catch (e) { /* 音频不可用时静默降级，不影响对局 */ }
  }
  return {
    unlock() { try { ac(); } catch (e) {} },
    setOn(v) { on = v; },
    get on() { return on; },
    eat() { tone(520, .1, "triangle", .16, 0, 880); tone(1040, .08, "sine", .07, .03); },
    bonus() { [660, 880, 1100, 1320].forEach((f, i) => tone(f, .14, "triangle", .13, i * .06)); },
    level() { [392, 523, 659, 784].forEach((f, i) => tone(f, .22, "sine", .12, i * .07)); },
    die() { tone(300, .5, "sawtooth", .12, 0, 60); tone(150, .6, "square", .07, .05, 40); },
    turn() { tone(240, .04, "sine", .04); },
    click() { tone(880, .05, "sine", .06); },
  };
}