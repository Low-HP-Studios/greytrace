"""The Arc's shots in Strake: see make_collection_sounds.py. A higher and quieter ring than the Forge's: long, thin plates."""

SPEC = dict(
    modes=[(214, 26, 0.5), (322, 24, 0.7), (538, 20, 0.6), (1290, 11, 0.4), (2140, 7, 0.3)],
    body=(1.0, 24), sub=(150, 62, 20), push=0.42, ticks=(14, 21, 30), action=(95, 135), plates=True, gap=105, shots=10,
)
