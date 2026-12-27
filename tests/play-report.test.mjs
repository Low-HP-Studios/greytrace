import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { PlayReport, readReport, writeReport } = await loadModule("/src/game/phone/play-report.ts");

describe("the report of a phone", () => {
  it("closes a minute of even frames", () => {
    const report = new PlayReport();
    let full = 0;
    for (let i = 0; i < 3600; i += 1) if (report.frame(1000 / 60, 8.2, 1)) full += 1;
    if (full === 0 && report.frame(1000 / 60, 8.2, 1)) full += 1;
    assert.equal(full, 1);
    const [minute] = report.saved.minutes;
    assert.ok(Math.abs(minute.fps - 60) < 0.1);
    assert.ok(Math.abs(minute.middle - 60) < 1 && Math.abs(minute.low - 60) < 1);
    assert.equal(minute.jerks, 0);
    assert.ok(Math.abs(minute.scriptMs - 8.25) < 0.01);
    assert.equal(report.now(), null);
  });

  it("shows the slowest frames, when they were and the smallest picture", () => {
    const report = new PlayReport();
    for (let i = 0; i < 200; i += 1) report.frame(i === 100 || i === 150 ? 300 + i : 16.7, 5, i === 120 ? 0.6 : 1);
    const now = report.now();
    assert.equal(now.jerks, 2);
    assert.equal(now.longestMs, 450);
    assert.ok(now.low < 3.4 && now.middle > 58, `${now.low} ${now.middle}`);
    assert.equal(now.picture, 0.6);
    const text = writeReport(report, ["Phone: made up"]);
    assert.match(text, /Phone: made up/);
    assert.match(text, /minute 1 \(4 s so far\).*picture down to 60%/);
    assert.match(text, /Longest frames: 450 ms at 0:03, 400 ms at 0:02/);
  });

  it("goes on after the page was loaded again, and starts anew with anything unknown", () => {
    const report = new PlayReport();
    while (!report.frame(20, 5, 1));
    const again = new PlayReport(readReport(JSON.stringify(report.saved)));
    again.frame(20, 5, 1);
    assert.equal(again.saved.minutes.length, 1);
    assert.equal(again.now().minute, 2);
    for (const bad of [null, "", "7", "null", '{"minutes":3}']) assert.equal(readReport(bad).playedMs, 0);
  });
});
