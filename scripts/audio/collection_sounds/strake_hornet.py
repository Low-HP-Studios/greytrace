"""The Hornet's shots in Strake: see make_collection_sounds.py. Short and high: its shots come every 56 ms."""

SPEC = dict(
    modes=[(330, 10, 0.55), (520, 10, 0.85), (870, 8, 0.85), (1490, 7, 0.65), (2350, 5, 0.5)],
    body=(0.95, 10), sub=(190, 90, 9), push=0.34, ticks=(9, 14), action=(30, 50), plates=False, gap=56, shots=20,
)
