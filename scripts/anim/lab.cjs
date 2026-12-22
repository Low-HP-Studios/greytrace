/**
 * Contact sheets and measurements from the animation lab (review/anim), without
 * a visible browser. Needs a running dev server and puppeteer-core, which is not
 * a dependency of this repo: run it from a folder that has it installed.
 *
 *   node <repo>/scripts/anim/lab.cjs sheet jog-fr peek-l --out shots
 *   node <repo>/scripts/anim/lab.cjs sheet all --out shots --body firstPerson
 *   node <repo>/scripts/anim/lab.cjs measure --out numbers.json
 *   node <repo>/scripts/anim/lab.cjs smooth random-all --seeds 1-10 --hz 60
 *   node <repo>/scripts/anim/lab.cjs states
 *
 * `smooth` lists thrown feet, kinks, slide (mean/worst), how low the eye gets and its largest
 * way up or down in one frame, per state; with --seeds a random state is played once per seed, and
 * a scene with one key to time takes the moment: walk-jog@0.35. Leave the states out for all of them.
 *
 * Options:
 *   --base URL        dev server (or GAME_BASE; default http://localhost:1420)
 *   --out PATH        folder for sheets, or file for the measurements
 *   --prefix NAME     put before every sheet's file name
 *   --source a,b      old, new (default: both that exist)
 *   --views a,b       firstPerson, front, side, threeQuarter, back
 *   --body NAME       thirdPerson or firstPerson, for the outside views
 *   --speeds NAME     today or planned, for the old clips (default today)
 *   --columns N       pictures per cycle (default 8)   --width N   one picture's width (default 240)
 *   --from N --to N   part of the cycle, 0..1          --no-marks  leave the footprints out
 *   --hz N            steps a second for smooth (default 60)
 *   --gun ID          gun in the hands                 --pitch N   look up (+) or down, degrees
 *   --character ID    body to show: m-noedge (default) or f-swat
 *   --chrome PATH     Chrome's program file (or CHROME_PATH)
 */
const fs = require("node:fs");
const path = require("node:path");

const VALUE_OPTIONS = new Set([
  "base", "out", "prefix", "source", "views", "body", "speeds", "columns", "width", "from", "to", "gun", "pitch", "chrome", "character",
  "seeds", "hz",
]);

function readArguments(argv) {
  const words = [];
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith("--")) {
      words.push(argv[i]);
      continue;
    }
    const name = argv[i].slice(2);
    if (name === "no-marks") options.marks = false;
    else if (VALUE_OPTIONS.has(name) && i + 1 < argv.length) options[name] = argv[(i += 1)];
    else throw new Error(`Unknown option or missing value: --${name}`);
  }
  return { command: words[0], states: words.slice(1), options };
}

const list = (value) => (value ? value.split(",") : undefined);
const number = (value) => (value === undefined ? undefined : Number(value));

async function main() {
  const { command, states, options } = readArguments(process.argv.slice(2));
  if (!["sheet", "measure", "smooth", "states"].includes(command) || (command === "sheet" && states.length === 0)) {
    throw new Error("Say what to do: sheet <state ...|all>, measure, smooth [state ...], or states");
  }
  // From the folder it is run in, not from this repo.
  const puppeteer = require(require.resolve("puppeteer-core", { paths: [process.cwd()] }));
  const browser = await puppeteer.launch({
    executablePath: options.chrome ?? process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
    headless: true,
    args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--mute-audio"],
  });
  try {
    const page = await browser.newPage();
    page.on("pageerror", (error) => console.error(`page: ${error}`));
    const base = options.base ?? process.env.GAME_BASE ?? "http://localhost:1420";
    const query = new URLSearchParams({ play: "0" });
    if (options.character) query.set("character", options.character);
    if (options.gun) query.set("gun", options.gun);
    if (options.pitch) query.set("pitch", options.pitch);
    await page.goto(`${base}/review/anim/?${query}`, { waitUntil: "load" });
    await page.waitForFunction(() => window.__animLab !== undefined, { timeout: 90000 });
    const problem = await page.evaluate(() => (typeof window.__animLab === "string" ? window.__animLab : null));
    if (problem) throw new Error(problem);
    // The first picture gives the look pitch to the characters.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const gun = await page.evaluate(() => window.__animLab.gun);
    if (options.gun && gun !== options.gun) throw new Error(`There is no gun "${options.gun}"`);

    const known = await page.evaluate(() => window.__animLab.states);
    if (command === "states") {
      console.log(known.join("\n"));
    } else if (command === "sheet") {
      const folder = options.out ?? ".";
      fs.mkdirSync(folder, { recursive: true });
      for (const state of states[0] === "all" ? known : states) {
        const picture = await page.evaluate((request) => window.__animLab.sheet(request), {
          state, sources: list(options.source), views: list(options.views), body: options.body,
          speeds: options.speeds ? { old: options.speeds } : undefined, columns: number(options.columns),
          tileWidth: number(options.width), from: number(options.from), to: number(options.to), marks: options.marks,
        });
        const file = path.join(folder, `${options.prefix ?? ""}${state}.png`);
        fs.writeFileSync(file, Buffer.from(picture.split(",")[1], "base64"));
        console.log(file);
      }
    } else if (command === "smooth") {
      const [first, last = first] = (options.seeds ?? "").split("-").map(Number);
      const seeds = first ? Array.from({ length: last - first + 1 }, (_, i) => first + i) : [];
      const wanted = (states.length > 0 ? states : known).flatMap((state) =>
        state.startsWith("random-") && seeds.length > 0 ? seeds.map((seed) => `${state}@${seed}`) : [state]);
      for (const source of list(options.source) ?? ["old", "new"]) {
        const rows = await page.evaluate(
          (request) => window.__animLab.smoothness(request.source, request.body, request.states, request.hz),
          { source, body: options.body ?? "thirdPerson", states: wanted, hz: number(options.hz) ?? 60 },
        );
        for (const { state, footJump, kinks, view, twistDeg, sinkCm, slideCm, worstSlideCm } of rows) {
          console.log(
            `${source} ${state.padEnd(18)} foot jump ${footJump.cm.toFixed(1).padStart(5)} cm at ${footJump.at.toFixed(2)} s, ` +
              `thrown ${footJump.thrown}; knee kink ${kinks.kneeDeg.toFixed(1)} at ${kinks.kneeAt.toFixed(2)}; ` +
              `twist ${twistDeg.toFixed(0)}; sink ${sinkCm.toFixed(1)} cm; slide ${slideCm.toFixed(1)}/${worstSlideCm.toFixed(1)} cm; ` +
              `eye low ${view.eyeLowCm.toFixed(0)}, step ${view.eyeStepCm.toFixed(1)} at ${view.eyeStepAt.toFixed(2)}; ` +
              `hips low ${view.hipsLowCm.toFixed(0)}; gun step ${view.gunStepCm.toFixed(1)} at ${view.gunStepAt.toFixed(2)}, turn ${view.barrelStepDeg.toFixed(1)} at ${view.barrelStepAt.toFixed(2)}`,
          );
        }
      }
    } else {
      const reports = await page.evaluate((speeds) => {
        const lab = window.__animLab;
        return {
          old: lab.measureAll("old", speeds),
          new: lab.hasNewMotion ? lab.measureAll("new") : null,
        };
      }, options.speeds);
      const text = JSON.stringify(reports, (_, value) => (typeof value === "number" ? Number(value.toFixed(3)) : value), 1);
      if (options.out) fs.writeFileSync(options.out, text);
      else console.log(text);
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
