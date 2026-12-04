"""Require the prepared name index in the final APK, in either aapt's plain or gzip form."""

import gzip
import json
import sys
from pathlib import Path
from zipfile import ZipFile

content = Path("apps/app/public/content")
expected = gzip.decompress((content / "core-name-index.json.gz").read_bytes())
report = json.loads((content / "core-report.json").read_text(encoding="utf-8"))
assert json.loads(expected)["coreChecksum"] == report["outputChecksum"], (
    "Index edition mismatch"
)
with ZipFile(sys.argv[1]) as apk:
    plain = "assets/public/content/core-name-index.json"
    encoded = plain + ".gz"
    if plain in apk.namelist():
        actual = apk.read(plain)
    elif encoded in apk.namelist():
        actual = gzip.decompress(apk.read(encoded))
    else:
        raise RuntimeError("Prepared discovery name index is missing from APK")
    assert actual == expected, (
        "APK prepared name index differs from the compiled edition"
    )
print("APK carries the verified prepared discovery name index.")
