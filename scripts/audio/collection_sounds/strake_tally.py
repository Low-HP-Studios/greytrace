"""The Tally's shots in Strake: see make_collection_sounds.py. Two clear tones a fifth apart over a short, dry blow: one shot at a time."""

SPEC = dict(
    modes=[(176, 34, 0.6), (264, 34, 0.8), (430, 26, 0.6), (792, 17, 0.5), (1320, 13, 0.6), (1980, 10, 0.55)],
    body=(0.98, 26), sub=(135, 51, 28), push=0.48, ticks=(16, 24, 32), action=(110, 155), plates=True, gap=300, shots=6,
)
