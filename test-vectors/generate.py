"""Tạo bộ test vector cho định dạng vault v1.

Dùng thư viện độc lập với hai app (libsodium qua PyNaCl cho Argon2id,
pyca/cryptography cho AES-256-GCM) để kiểm tra chéo Swift và TypeScript.
Chạy: python3 generate.py > vectors.json
"""
import base64, json, unicodedata
import nacl.pwhash
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.hashes import SHA256
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

b64 = lambda b: base64.b64encode(b).decode()

PASSWORD = "Mật khẩu chính ✓ 2026"
SALT = bytes(range(16))
MEM_KIB, ITER = 32768, 4
VAULT_KEY = bytes(range(100, 132))
WRAP_NONCE = bytes(range(200, 212))

pw = unicodedata.normalize("NFC", PASSWORD).encode("utf-8")
master = nacl.pwhash.argon2id.kdf(32, pw, SALT, opslimit=ITER, memlimit=MEM_KIB * 1024)
# Khoá đăng nhập máy chủ đồng bộ: HKDF-SHA256(khoá chính, salt rỗng, info "usafe:v1:auth")
auth = HKDF(algorithm=SHA256(), length=32, salt=None, info=b"usafe:v1:auth").derive(master)
wrapped = WRAP_NONCE + AESGCM(master).encrypt(WRAP_NONCE, VAULT_KEY, b"pmvault:v1:vault-key")

items_plain = [
    {"id": "0F6B1C2E-6A55-4C8B-9D1E-3B7A2F0C9E11",
     "item": {"title": "Ví dụ", "username": "andy@example.com", "password": "Xy7!pQ2#rT9$",
              "urls": ["https://example.com/login"], "notes": "Ghi chú có dấu: Hà Nội",
              "createdAt": "2026-12-12T00:00:00Z", "updatedAt": "2026-12-12T00:00:00Z"}},
    {"id": "A1B2C3D4-0000-4000-8000-000000000002",
     "item": {"title": "GitHub", "username": "andy", "password": "correct horse battery staple",
              "urls": ["github.com"], "notes": "",
              "createdAt": "2026-12-12T01:00:00Z", "updatedAt": "2026-12-12T02:00:00Z"}},
]
items = []
for i, entry in enumerate(items_plain):
    nonce = bytes([i + 1]) * 12
    pt = json.dumps(entry["item"], ensure_ascii=False, separators=(",", ":")).encode()
    aad = ("pmvault:v1:item:" + entry["id"]).encode()
    items.append({"id": entry["id"], "data": b64(nonce + AESGCM(VAULT_KEY).encrypt(nonce, pt, aad))})

vault = {
    "format": "pmvault", "version": 1,
    "kdf": {"name": "argon2id", "memoryKiB": MEM_KIB, "iterations": ITER, "parallelism": 1, "salt": b64(SALT)},
    "wrappedKey": b64(wrapped),
    "items": items,
    "updatedAt": "2026-12-12T02:00:00Z",
}

# Vector KDF nhỏ (nhanh) để kiểm tra riêng hàm Argon2id
small = nacl.pwhash.argon2id.kdf(32, b"password", b"somesalt12345678", opslimit=2, memlimit=19 * 1024 * 1024)

print(json.dumps({
    "description": "Test vector cho định dạng pmvault v1. Tạo bằng generate.py (libsodium + pyca/cryptography).",
    "password": PASSWORD,
    "masterKey": b64(master),
    "authKey": b64(auth),
    "vaultKey": b64(VAULT_KEY),
    "vault": vault,
    "items": items_plain,
    "kdfSmall": {"password": "password", "salt": "somesalt12345678", "memoryKiB": 19456, "iterations": 2,
                 "parallelism": 1, "key": b64(small)},
}, ensure_ascii=False, indent=2))
