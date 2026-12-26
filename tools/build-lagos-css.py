"""Builds sites/lagos/public/styles.css: Lagos base + the assistant styles shared with Oakwood + Lagos tail."""
from pathlib import Path
root = Path(__file__).resolve().parent.parent
a = (root / "sites/oakwood/public/styles.css").read_text(encoding="utf8")
assistant = a[a.index("/* Assistant */"):a.index("/* Outbox */")]
for old, new in (("--ns-primary: #0f766e;", "--ns-primary: #14532d;"), ("--ns-accent: #0b5a54;", "--ns-accent: #0f3d21;"),
                 ("--ns-fg: #0b2a27;", "--ns-fg: #1c1a14;"), ("--ns-msgbg: #eef7f5;", "--ns-msgbg: #f5efe0;")):
    assistant = assistant.replace(old, new)
css = (root / "tools/css/lagos-base.css").read_text(encoding="utf8") + assistant + (root / "tools/css/lagos-tail.css").read_text(encoding="utf8")
(root / "sites/lagos/public/styles.css").write_text(css, encoding="utf8")
print("wrote sites/lagos/public/styles.css")
