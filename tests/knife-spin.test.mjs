// The key pressed quickly: the knife round the finger, as fast as he presses. By the rules alone, with a hand, and on real bodies.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createClawFencer, FIGHTERS } from "./claw-fencer.mjs";
import { loadModule } from "../scripts/load-module.mjs";
import { createTrickPlayer, THREE, TRICK_BODIES, TRICK_LOOK } from "./trick-player.mjs";

const { KnifeSpin, SPIN } = await loadModule("/src/game/melee/knife-spin.ts");
const { SPIN_WAY } = await loadModule("/src/game/scene/runtime/trick-moves.ts");
const TIP = TRICK_LOOK.sockets.tip.at;

/** Presses `apart` ms from each other for so long, and then lets go: `each(ms)` every `every` ms until it is over. */
function spins(apart, presses, every = 2, each = () => {}) {
  const spin = new KnifeSpin();
  spin.begin(0, apart);
  let pressed = 1;
  for (let ms = 0; !spin.over; ms += every) {
    assert.ok(ms < 60000, "it ends");
    if (pressed < presses && ms >= pressed * apart) {
      spin.press(ms);
      pressed += 1;
    }
    spin.step(ms);
    each(ms, spin);
  }
  return spin;
}

describe("the knife round the finger", () => {
  test("slow, fast, crazy: as fast as he presses", () => {
    const paces = [440, 360, 280, 200, 160, 125, 100].map((apart) => {
      const got = [];
      const presses = Math.ceil(4000 / apart);
      spins(apart, presses, 2, (ms, { speed }) => { if (ms > 2000 && ms < 3800) got.push(speed); });
      assert.ok(Math.max(...got) - Math.min(...got) < 0.05, `even while he presses evenly, every ${apart} ms`);
      return got[0];
    });
    assert.ok(paces[0] >= 2.4 && paces[0] < 2.7 && paces[1] < 3.1, `calm: ${paces}`);
    paces.slice(1).forEach((pace, i) => assert.ok(pace > paces[i] + 0.2 || pace > 6.9, `${paces}`));
    assert.ok(paces[5] > 6.8 && paces[6] <= 7.001, `never faster than that: ${paces}`);
    // It takes a few presses to be up there, and is felt at once.
    const [first, third, tenth] = [2, 4, 12].map((n) => {
      let speed = 0;
      spins(110, 40, 2, (ms, spin) => { if (ms <= n * 110) speed = spin.speed; });
      return speed;
    });
    assert.ok(first > 3.5 && third > first + 1 && tenth > 6.5, `${[first, third, tenth]}`);
  });

  test("nothing jumps as it gets faster and slower, and it never goes back before it is caught", () => {
    let seed = 0.3;
    const random = () => (seed = (seed * 9301 + 0.4929) % 1);
    for (let run = 0; run < 60; run += 1) {
      const spin = new KnifeSpin();
      spin.begin(0, 60 + random() * 380);
      let next = 60 + random() * 380;
      let left = 5 + Math.floor(random() * 20);
      let last = { turns: 0, speed: spin.speed };
      for (let ms = 0; !spin.over; ms += 2) {
        assert.ok(ms < 30000);
        if (left > 0 && ms >= next) {
          spin.press(ms);
          left -= 1;
          next = ms + 60 + random() ** 2 * 480;
        }
        spin.step(ms);
        const { turns, speed, caughtMs } = spin;
        assert.ok(Number.isFinite(turns + speed));
        // A whole turn in 0.14 s is 7 a second; what it gains or loses in a frame of 60 is less than one of them.
        assert.ok(Math.abs(speed - last.speed) < (caughtMs > -2 ? 0.2 : 0.12), `run ${run} after ${ms} ms: ${last.speed} and then ${speed}`);
        assert.ok(turns >= last.turns - (caughtMs >= 0 ? 0.01 : 0) && turns - last.turns < 0.016, `run ${run} after ${ms} ms`);
        last = { turns, speed };
      }
    }
  });

  test("he lets go: it runs out to the end of its turn in half a second, and is caught, or goes on into a flourish", () => {
    for (let apart = 90; apart <= 440; apart += 7) {
      for (const presses of [4, 9, 17]) {
        let [pressed, out, ends, slowest] = [0, 0, 0, 9];
        let was = -1;
        const spin = spins(apart, presses, 2, (ms, { speed, caughtMs, over }) => {
          if (ms <= (presses - 1) * apart) pressed = ms;
          else if (out === 0 && caughtMs > -5000) out = ms;
          if (caughtMs >= 0 && was < 0) ends = ms;
          was = caughtMs;
          if (!over && caughtMs < -SPIN.shuts * 1000) slowest = Math.min(slowest, speed);
        });
        const what = `every ${apart} ms, ${presses} times`;
        const late = spin.flourish ? null : ends - out;
        if (late !== null) assert.ok(late >= 295 && late <= 625, `${what}: ${late} ms`);
        // The key says nothing more for this long before he has let go.
        const waits = (spin.flourish ? spin.ms - 625 : out) - pressed;
        assert.ok(waits <= SPIN.late.most + 5, `${what}: goes on for ${waits} ms`);
        assert.ok(Math.abs(spin.turns - Math.round(spin.turns)) < 0.02, `${what}: ${spin.turns} turns`);
        assert.ok(slowest > 0.5, `${what}: it does not stand before it is caught`);
        assert.equal(spin.shut, spin.flourish ? 0 : 1, what);
      }
    }
    assert.equal(spins(400, 12).flourish, false);
    assert.equal(spins(250, 12).flourish, false);
    assert.equal(spins(110, 12).flourish, true);
  });

  test("pressed again while it runs out it goes on", () => {
    for (let late = 360; late < 760; late += 20) {
      const spin = new KnifeSpin();
      spin.begin(0, 200);
      for (let ms = 0; ms < 1000; ms += 200) spin.press(ms);
      const at = 800 + late;
      let last = 0;
      for (let ms = 0; ms < at + 100; ms += 2) {
        if (ms === at) spin.press(ms);
        spin.step(ms);
        assert.ok(spin.turns - last < 0.016 && !spin.over);
        last = spin.turns;
      }
      assert.ok(spin.shut < 0.5 && spin.speed > 2, `${late}: ${spin.speed}`);
    }
  });

  test("the same at 60, 144 and 240 frames a second, and it stands in a pause", () => {
    // (All of them have a frame at every twelfth of a second.)
    const TWELFTH = 1000 / 12;
    const seen = [60, 144, 240].map((rate) => {
      const he = createTrickPlayer();
      for (let i = -rate; i <= 0; i += 1) he.step((i * 1000) / rate, 1 / rate);
      const list = [];
      for (let i = 1; i <= rate * 4; i += 1) {
        const now = (i * 1000) / rate;
        const beat = Math.round(now / TWELFTH);
        const on = Math.abs(now - beat * TWELFTH) < 1e-6;
        if (on && [2, 5, 7, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18].includes(beat)) he.press();
        he.step(now, 1 / rate);
        if (on) list.push([he.state.view.doing, he.state.view.trick, he.state.view.spin.turns, he.on(TIP), he.hand.at.clone()]);
        if (beat !== 12) continue;
        // Nobody steps while the game stands; a still step changes nothing.
        const tip = he.on(TIP);
        for (let n = 0; n < 5; n += 1) he.step(now, 0);
        assert.ok(he.on(TIP).distanceTo(tip) < 1e-9 && he.out.sounds.length === 0);
      }
      return list;
    });
    assert.ok(seen[2].some(([, trick]) => trick === "spin") && seen[2].some(([, trick]) => trick === "toss" || trick === "roll"));
    for (const list of seen.slice(0, 2)) {
      list.forEach(([doing, trick, turns, tip, hand], i) => {
        const [aDoing, aTrick, aTurns, aTip, aHand] = seen[2][i];
        assert.deepEqual([doing, trick], [aDoing, aTrick], `${i}`);
        assert.ok(Math.abs(turns - aTurns) < 1e-6, `${i}: ${turns} and ${aTurns}`);
        assert.ok(tip.distanceTo(aTip) < 0.004 && hand.distanceTo(aHand) < 0.002, `${i}: ${tip.distanceTo(aTip)} and ${hand.distanceTo(aHand)}`);
      });
    }
  });

  test("no press is lost: the second quick one sends it round in that very frame, out of whatever is on", () => {
    const goes = (rate, before) => {
      const he = createTrickPlayer();
      let now = 0;
      for (; now < 1000; now += 1000 / rate) he.step(now, 1 / rate);
      const wait = (ms) => { for (const until = now + ms; now < until; now += 1000 / rate) he.step(now, 1 / rate); };
      before(he, wait);
      return [he, wait, () => now];
    };
    for (const rate of [30, 60, 144]) {
      const cases = [
        () => {},
        (he, wait) => { he.trick("bothHands"); wait(5200); },
        (he, wait) => { he.trick("chain"); wait(900); },
        (he, wait) => { he.trick("toss"); wait(300); },
        (he, wait) => { he.trick("sail"); wait(500); },
        (he, wait) => { he.trick("dip"); wait(500); },
      ];
      for (const [i, before] of cases.entries()) {
        const [he, wait] = goes(rate, before);
        // (Whatever it was was over 450 ms ago, or began by a press.)
        wait(460);
        he.press();
        wait(200);
        assert.notEqual(he.state.view.trick, "spin", `${i}`);
        he.press();
        wait(1);
        assert.deepEqual([he.state.view.doing, he.state.view.trick], ["looking", "spin"], `${i} at ${rate}`);
        const [speed] = [he.state.view.spin.speed];
        for (let n = 0; n < 8; n += 1) {
          wait(120);
          he.press();
          wait(1);
          assert.equal(he.state.view.trick, "spin");
        }
        assert.ok(he.state.view.spin.speed > speed + 1.5);
      }
      // Pressed twice in one frame, and in the draw.
      const [he, wait] = goes(rate, () => {});
      he.press();
      he.press();
      wait(1);
      assert.equal(he.state.view.trick, "spin");
      const other = createTrickPlayer();
      other.step(0, 0);
      other.press();
      other.step(50, 0.05);
      other.press();
      for (let now = 100; now < 300; now += 1000 / rate) other.step(now, 1 / rate);
      assert.equal(other.state.view.trick, "spin", "as soon as the draw lets go of it");
    }
  });

  test("a slow press waits for the end of the turn, and calm ones are no spin", () => {
    const he = createTrickPlayer();
    let now = 0;
    const wait = (ms) => { for (const until = now + ms; now < until; now += 1000 / 60) he.step(now, 1 / 60); };
    wait(1000);
    for (let i = 0; i < 12; i += 1) {
      he.press();
      wait(480);
      assert.notEqual(he.state.view.trick, "spin");
    }
    wait(3000);
    for (let i = 0; i < 6; i += 1) {
      he.press();
      wait(300);
    }
    wait(300);
    assert.equal(he.state.view.trick, "spin");
    he.press();
    let turns = 0;
    while (he.state.view.trick === "spin") {
      turns = he.state.view.spin.turns;
      wait(1);
    }
    assert.ok(Math.abs(turns - Math.round(turns)) < 0.05, `${turns}`);
    assert.equal(he.state.view.doing, "looking");
    assert.ok(["wheel", "snap", "toss", "back", "roll", "sail"].includes(he.state.view.trick), `${he.state.view.trick} ${he.state.view.inRow}`);
  });

  test("a tick for every turn, quieter as it gets faster, and it is caught once", () => {
    for (const [apart, flourish] of [[400, false], [260, false], [110, true]]) {
      const he = createTrickPlayer();
      let now = 0;
      for (; now < 1000; now += 1000 / 144) he.step(now, 1 / 144);
      const heard = [];
      let next = now;
      for (const from = now; now < from + 9000; now += 1000 / 144) {
        if (now >= next && now < from + 3000) {
          next += apart;
          he.press();
        }
        he.step(now, 1 / 144);
        for (const cue of he.out.sounds) heard.push([now, cue, he.state.view.trick, he.state.view.doing]);
      }
      const ticks = heard.filter(([, , trick, doing]) => trick === "spin" && doing === "looking");
      const rings = ticks.filter(([, { sound }]) => sound === "tick");
      const gaps = rings.slice(1).map(([at], i) => at - rings[i][0]);
      assert.ok(Math.min(...gaps) > 1000 / 9, `${Math.min(...gaps)} ms between two of them`);
      assert.ok(rings.length > (apart < 200 ? 16 : 7), `${rings.length}`);
      const steady = rings[Math.floor(rings.length / 2)][1];
      if (apart === 110) assert.ok(steady.level < 0.35 && steady.level > 0.2 && steady.rate > 1.08);
      if (apart === 400) assert.ok(steady.level > 0.6 && steady.rate < 1.03);
      assert.equal(ticks.filter(([, { sound }]) => sound === "catch").length, flourish ? 0 : 1);
      if (flourish) assert.ok(heard.some(([, { sound }, trick]) => sound === "catch" && (trick === "toss" || trick === "roll")));
      else assert.ok(he.state.view.doing === "held" || he.state.view.ms < 3000);
    }
  });

  test("the hand leaves the crosshair free, the wrist can do it, and it is in the picture", () => {
    for (const { at, turn: [along, palm] } of SPIN_WAY) {
      const [a, p] = [new THREE.Vector3(...along), new THREE.Vector3(...palm)];
      assert.ok(Math.abs(a.normalize().dot(p.normalize())) < 0.42);
      assert.ok(Math.hypot(...at) > 0.3 && Math.hypot(...at) < 0.5);
    }
    const ring = new THREE.Vector3(...TRICK_LOOK.sockets.ring.at);
    for (const id of TRICK_BODIES) {
      for (const apart of [400, 110]) {
        const he = createTrickPlayer({ id });
        let now = 0;
        for (; now < 1000; now += 1000 / 240) he.step(now, 1 / 240);
        const from = now;
        let [next, last, row] = [now, null, 0];
        for (; now < from + 5000; now += 1000 / 240) {
          if (now >= next && now < from + 2500) {
            next += apart;
            he.press();
          }
          he.step(now, 1 / 240);
          const now2 = [he.on(TIP), he.hand.at.clone()];
          if (last) {
            const [tip, hand] = now2.map((at, i) => at.distanceTo(last[i]) * 240);
            assert.ok(tip < 14 && hand < 4.2, `${id}, every ${apart}, ${now - from}: ${tip} and ${hand} m/s`);
          }
          last = now2;
          const { doing, trick, ms, spin } = he.state.view;
          if (doing !== "looking" || trick !== "spin" || ms < 250) continue;
          const wrist = he.inHand([0, 0, 0]);
          const [x, y] = [wrist.x / -wrist.z, wrist.y / -wrist.z];
          assert.ok(x > 0.12 && x < 0.62 && y < -0.15 && y > -0.62, `${x}, ${y}`);
          for (const at of [[0, 0.09, 0], [-0.02, 0.17, 0], [0, 0.1, 0.05]]) {
            const finger = he.inHand(at);
            assert.ok(Math.hypot(finger.x, finger.y) / -finger.z > 0.1);
          }
          const crosses = [0, 0.25, 0.5, 0.75, 1].some((t) => { const at = he.on(ring.clone().lerp(new THREE.Vector3(...TIP), t).toArray()); return Math.hypot(at.x, at.y) / -at.z < 0.02; });
          row = crosses ? row + 1000 / 240 : 0;
          assert.ok(row < 35, `it only goes past the crosshair: ${row} ms`);
          // On the finger all the time, and about nothing else.
          if (spin.shut === 0) {
            const { axleReverse: hook } = he.holds;
            const place = ring.clone().sub(hook.wrist).applyQuaternion(hook.turn.clone().invert());
            assert.ok(he.on(ring.toArray()).distanceTo(he.inHand(place.toArray())) < 0.004);
          }
        }
      }
    }
  });
});

/** Speed ahead, sprint, crouch; slides, flies. */
const WAYS = { stands: [0, 0, 0], jogs: [5.5, 0, 0], runs: [8.5, 1, 0], crouches: [0, 0, 1], slides: [8, 0, 1, true], jumps: [3, 0, 0, false, true] };

describe("the knife round the finger on a body", () => {
  for (const [name, way] of Object.entries(WAYS)) {
    test(`it goes round while he ${name}, and into it and out of it nothing jumps`, async () => {
      for (const id of Object.keys(FIGHTERS)) {
        for (const own of [1, 0]) {
          for (const [rate, apart] of [[60, 120], [144, 380], [240, 110]]) {
            const he = await createClawFencer(id, own);
            he.meets = "none";
            let now = he.draw(rate);
            const { input } = he;
            const [speed, sprint, crouch, slides = false, flies = false] = way;
            const from = now;
            let [next, last, turns, most] = [from + 700, null, 0, 0];
            for (; now < from + 4600; now += 1000 / rate) {
              const ms = now - from;
              const share = 1 - Math.exp(-1 / rate / 0.08);
              input.velocityForward += (speed - input.velocityForward) * share;
              input.sprint += (sprint - input.sprint) * share;
              input.crouch += (crouch - input.crouch) * share;
              input.sliding = slides && ms > 300;
              input.grounded = !flies || ms % 1000 < 300;
              input.verticalSpeed = input.grounded ? 0 : 5 - ((ms % 1000) - 300) / 70;
              if (now >= next && ms < 2700) {
                next += apart;
                he.state.ask();
              }
              he.step(now, 1 / rate);
              const { doing, trick, spin } = he.state.view;
              if (doing === "looking" && trick === "spin") [turns, most] = [Math.max(turns, spin.turns), Math.max(most, spin.speed)];
              const places = { hand: he.joint("hand"), elbow: he.joint("fore"), left: he.joint("hand", "left"), tip: he.tip() };
              for (const [key, at] of Object.entries(places)) {
                if (!last) continue;
                const pace = at.distanceTo(last[key]) * rate;
                assert.ok(pace < { hand: 8, elbow: 8, left: 9.5, tip: 17 }[key], `${id}, own ${own}, ${rate}: ${key} after ${Math.round(ms)} ms (${doing} ${trick}) at ${pace.toFixed(1)} m/s`);
              }
              assert.ok(he.bend() < (own ? 75 : 80), `${id}, own ${own}: the wrist bent by ${he.bend().toFixed(0)} after ${Math.round(ms)} ms (${trick})`);
              last = places;
            }
            assert.ok(turns > (apart < 200 ? 9 : 4) && most > (apart < 200 ? 6.4 : 2.4), `${turns} turns, ${most} a second`);
            assert.ok(he.state.view.doing === "held" || he.state.view.trick === "roll" || he.state.view.trick === "toss" || name === "stands", he.state.view.trick);
          }
        }
      }
    });
  }
});
