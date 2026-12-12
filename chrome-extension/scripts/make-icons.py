"""Vẽ biểu tượng đơn giản (ổ khoá trên nền xanh) ra PNG, không cần thư viện ngoài."""
import struct, sys, zlib, math

def png(size, path):
    s = size
    rows = []
    for y in range(s):
        row = bytearray([0])
        for x in range(s):
            u, v = (x + .5) / s, (y + .5) / s
            # nền bo góc
            r = .22
            dx, dy = max(abs(u - .5) - (.5 - r), 0), max(abs(v - .5) - (.5 - r), 0)
            inside = dx * dx + dy * dy <= r * r
            col = (47, 111, 222, 255) if inside else (0, 0, 0, 0)
            # thân ổ khoá
            if .28 <= u <= .72 and .46 <= v <= .80:
                col = (255, 255, 255, 255)
                if math.hypot(u - .5, v - .58) < .055 or (abs(u - .5) < .022 and .58 <= v <= .70):
                    col = (47, 111, 222, 255)
            # quai khoá
            d = math.hypot(u - .5, v - .46)
            if v <= .46 and .13 <= d <= .20:
                col = (255, 255, 255, 255)
            row += bytes(col)
        rows.append(bytes(row))
    raw = zlib.compress(b"".join(rows), 9)
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", s, s, 8, 6, 0, 0, 0)) + chunk(b"IDAT", raw) + chunk(b"IEND", b""))

for n in (16, 32, 48, 128):
    png(n, f"{sys.argv[1]}/{n}.png")
