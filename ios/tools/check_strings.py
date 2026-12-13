"""Kiểm tra mọi String(localized: "...") trong mã Swift đều có bản dịch en và vi.

Chạy: python3 ios/tools/check_strings.py   (không cần Mac)
"""
import glob, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TABLES = {"app": ["Shared"], "core": ["VaultCore/Sources/VaultCore/Resources"]}

def literals(src):
    """Lấy chuỗi đầu tiên sau String(localized: , đổi \\(...) thành %."""
    for m in re.finditer(r'String\(localized:\s*"', src):
        i, out = m.end(), []
        while src[i] != '"':
            if src.startswith("\\(", i):
                depth, i = 1, i + 2
                while depth:
                    depth += {"(": 1, ")": -1}.get(src[i], 0)
                    i += 1
                out.append("%")
            elif src[i] == "\\":
                out.append(src[i + 1]); i += 2
            else:
                out.append(src[i]); i += 1
        yield "".join(out)

def table(path):
    text = open(path, encoding="utf-8").read()
    pairs = re.findall(r'^"((?:[^"\\]|\\.)*)"\s*=\s*"((?:[^"\\]|\\.)*)";\s*$', text, re.M)
    unesc = lambda s: re.sub(r"\\(.)", r"\1", s)
    return {re.sub(r"%(?:@|lld|d)", "%", unesc(k)): unesc(v) for k, v in pairs}

problems = 0
for kind, dirs in TABLES.items():
    files = glob.glob(f"{ROOT}/VaultCore/Sources/**/*.swift", recursive=True) if kind == "core" else \
        [f for d in ("USafe", "AutoFill", "Shared") for f in glob.glob(f"{ROOT}/{d}/*.swift")]
    used = {lit: f for f in files for lit in literals(open(f, encoding="utf-8").read())}
    for d in dirs:
        for lang in ("en", "vi"):
            t = table(f"{ROOT}/{d}/{lang}.lproj/Localizable.strings")
            for lit, f in sorted(used.items()):
                if lit not in t:
                    problems += 1
                    print(f"thiếu [{lang}] {os.path.relpath(f, ROOT)}: {lit!r}")
            for k in sorted(set(t) - set(used)):
                print(f"thừa  [{lang}] {d}: {k!r}")
print("OK" if not problems else f"{problems} chỗ thiếu bản dịch")
sys.exit(1 if problems else 0)
