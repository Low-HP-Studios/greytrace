# Performance

## What We Measure (Current)

- FPS, frame time (ms) and 1% low
- CPU and GPU time of a frame against the time between frames
- Draw calls
- Triangles
- Geometry count
- Texture count

## Built-in Tools

- In-app stats bar (`P`)
- `?perfprobe` for per-frame JS times and draw counts

## Test Procedure (Manual)

1. Capture baseline FPS / frame time
2. Toggle shadows on/off and compare
3. Test pixel ratio scales (`0.75`, `1`, `1.25`)
4. Move, sprint, jump, fire continuously to test combined load
5. Repeat in both:
   - web (`pnpm dev:web`)
   - electron (`pnpm dev`)

## Performance Log Template

Use this format for notes:

```md
## YYYY-MM-DD - Machine / OS
- Build: web|electron
- Resolution / fullscreen:
- Shadows: on|off
- Pixel ratio:
- FPS range:
- Frame time range:
- Notes:
```

## Common Bottlenecks (Likely)

- Shadows (directional light + shadow map)
- High DPR / retina displays
- Overdraw from effects / transparent materials
- Too many unique meshes/materials (draw-call pressure)

## Trade-off Reminder

Prototype feel matters more than synthetic FPS bragging.
A perfectly optimized bad-feeling controller is still a bad prototype.
