"""The Grinder's shots in Strake: see make_collection_sounds.py. It fires fast, so the ring is short and high and the push shorter still."""

SPEC = dict(
    modes=[(262, 15, 0.6), (395, 14, 0.8), (640, 11, 0.7), (1090, 8, 0.5), (1810, 6, 0.4)],
    body=(0.95, 10), sub=(150, 66, 9), push=0.36, ticks=(12, 19), action=(55, 85), plates=True, gap=85, shots=14,
)
