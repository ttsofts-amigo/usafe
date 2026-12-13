"""Đọc log của xcodebuild / swift và in lỗi theo dạng chú thích của GitHub Actions (::error ...),
để xem lỗi ngay trên GitHub mà không cần tải log về. Dùng trong .github/workflows/ios.yml."""
import re, sys

seen = set()
pat = re.compile(r"^(?P<file>/[^:\n]+\.(?:swift|plist|xcconfig|pbxproj|entitlements|yml)):(?P<line>\d+):(?:(?P<col>\d+):)?\s*(?P<kind>error|warning): (?P<msg>.+)$")
other = re.compile(r"^(?:error|xcodebuild: error|fatal error|.*\*\* BUILD FAILED \*\*|.*error: .+)$")
root = "/Users/runner/work/"
count = 0
for line in open(sys.argv[1], encoding="utf-8", errors="replace"):
    line = line.rstrip()
    m = pat.match(line)
    if m:
        f = m["file"]
        rel = re.sub(r"^/Users/runner/work/[^/]+/[^/]+/", "", f)
        key = (rel, m["line"], m["msg"])
        if key in seen or m["kind"] != "error":
            continue
        seen.add(key)
        print(f"::error file={rel},line={m['line']},col={m['col'] or 1}::{m['msg']}")
        count += 1
    elif other.match(line) and line not in seen and count < 60:
        seen.add(line)
        print(f"::error::{line[:900]}")
        count += 1
    if count >= 60:
        break
if not count:
    # Không nhận ra dòng lỗi nào: đưa 30 dòng cuối lên để vẫn biết chuyện gì xảy ra.
    tail = open(sys.argv[1], encoding="utf-8", errors="replace").read().splitlines()[-30:]
    for l in tail:
        if l.strip():
            print(f"::error::{l[:900]}")
