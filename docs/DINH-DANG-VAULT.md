# Định dạng file kho "pmvault" phiên bản 1

Dùng chung cho extension Chrome và app iPhone. File là JSON (UTF-8):

```json
{
  "format": "pmvault",
  "version": 1,
  "kdf": { "name": "argon2id", "memoryKiB": 32768, "iterations": 4, "parallelism": 1, "salt": "<base64 16 byte>" },
  "wrappedKey": "<base64>",
  "items": [ { "id": "<UUID>", "data": "<base64>" } ],
  "updatedAt": "<ISO 8601>"
}
```

## Khoá
1. Mật khẩu chính được chuẩn hoá Unicode NFC rồi mã UTF-8.
2. Khoá chính (32 byte) = Argon2id v1.3 (mật khẩu, salt, memoryKiB, iterations, parallelism = 1).
   Giới hạn chấp nhận khi mở file: memoryKiB 19456 đến 262144, iterations 2 đến 20.
3. Khoá kho là 32 byte ngẫu nhiên, tạo một lần.
   `wrappedKey` = AES-256-GCM(khoá chính, khoá kho, AAD = `pmvault:v1:vault-key`).
   Đổi mật khẩu chính chỉ cần mã hoá lại `wrappedKey`, không phải mã hoá lại từng mục.

## Từng mục
`data` = AES-256-GCM(khoá kho, JSON của mục, AAD = `pmvault:v1:item:<id>`).
AAD gắn mã hoá với `id`, nên không thể tráo dữ liệu giữa hai mục mà không bị phát hiện.
`id`: chỉ gồm chữ, số và dấu gạch ngang, tối đa 64 ký tự.

JSON của một mục:
```json
{ "title": "", "username": "", "password": "", "urls": ["github.com"], "notes": "", "createdAt": "", "updatedAt": "" }
```

## Cách ghép bản mã
Mọi giá trị AES-GCM có dạng base64 của `nonce (12 byte) || bản mã || tag (16 byte)`,
trùng với `AES.GCM.SealedBox.combined` của CryptoKit. Mỗi lần mã hoá dùng nonce ngẫu nhiên mới.

## Vì sao 32 MiB
Phần AutoFill trên iPhone bị giới hạn bộ nhớ, nên chọn 32 MiB, 4 vòng thay vì 64 MiB.
Khi dùng Face ID, khoá kho được lấy từ Keychain nên không phải chạy Argon2id trong AutoFill.

## Dữ liệu mẫu
`test-vectors/vectors.json` được tạo bằng `test-vectors/generate.py` (libsodium qua PyNaCl và pyca/cryptography),
độc lập với mã của hai phần. Cả hai phần đều có bài test giải mã file này.
