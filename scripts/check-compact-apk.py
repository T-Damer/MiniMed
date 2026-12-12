"""Check the compact local release against the active catalog and decimal size budget."""

import gzip
import json
import sys
from pathlib import Path
from zipfile import ZipFile

app = Path(__file__).resolve().parents[1] / "apps/app"
apk = Path(sys.argv[1])
catalog = json.loads((app / "src/features/modules/catalog.preview.json").read_text())
names = {
    Path(artifact["url"]).name
    for module in catalog["modules"]
    for artifact in module["artifacts"]
    if artifact.get("url")
}
with ZipFile(apk) as archive:
    for path in archive.namelist():
        if path.startswith(("assets/public/models/kd1-query-encoder/", "assets/public/models/skin/")):
            raise SystemExit(f"Optional model included in compact build: {path}")
    for source in (app / "dist/content/modules").iterdir():
        if source.name in names and source.name.endswith((".db", ".db.gz")):
            path = f"assets/public/content/modules/{source.name}"
            expected = source.read_bytes()
            if path.endswith(".gz") and path not in archive.namelist():
                path = path[:-3]
                expected = gzip.decompress(expected)
            if archive.read(path) != expected:
                raise SystemExit(f"Catalog artifact changed: {path}")
size = apk.stat().st_size
if size > 300_000_000:
    raise SystemExit(f"Compact APK exceeds 300 MB ({size} bytes)")
print(f"Compact APK verified ({size} bytes)")
