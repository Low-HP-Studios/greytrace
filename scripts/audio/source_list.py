"""The list of recordings behind the guns' sounds, public/assets/audio/weapons/SOURCES.md. Each script writes its own part."""
from pathlib import Path

SOURCES = Path(__file__).resolve().parents[2] / "public" / "assets" / "audio" / "weapons" / "SOURCES.md"


def write_part(title, lines):
    """Puts `lines` under the heading `## title` and leaves everything else as it is."""
    text = SOURCES.read_text(encoding="utf-8")
    parts = text.split("\n## ")
    part = f"{title}\n\n" + "\n".join(lines) + "\n"
    at = next((i for i, old in enumerate(parts) if i and old.split("\n", 1)[0] == title), None)
    if at is None:
        parts.append(part)
    else:
        parts[at] = part
    text = "\n## ".join(p.rstrip("\n") + "\n" for p in parts)
    SOURCES.write_text(text, encoding="utf-8", newline="\r\n")
    print(f"wrote {SOURCES.name}: {title}")
