"""The Viper's shots in Strake: see make_collection_sounds.py. Short and high: many shots a second have to stay apart."""

SPEC = dict(
    modes=[(248, 11, 0.6), (402, 10, 0.8), (735, 8, 0.8), (1290, 6, 0.6), (2140, 5, 0.45)],
    body=(0.95, 10), sub=(190, 84, 9), push=0.4, ticks=(11, 16), action=(48, 72), plates=True, gap=75, shots=12,
)
