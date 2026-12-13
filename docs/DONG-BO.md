# Đồng bộ uSafe giữa các thiết bị

Mục tiêu: dùng chung một kho trên Chrome và iPhone, mà máy chủ đồng bộ **không bao giờ đọc được** mật khẩu.

## Máy chủ biết gì, không biết gì

| Máy chủ có | Máy chủ không có |
|---|---|
| Tên tài khoản (vd `andy`) | Master password |
| Tham số Argon2id và salt | Khoá chính, khoá kho |
| `wrappedKey` (khoá kho đã mã hoá bằng khoá chính) | Nội dung bất kỳ mục nào: tên, địa chỉ trang, tên đăng nhập, mật khẩu, ghi chú |
| Bản mã từng mục, mã mục (UUID ngẫu nhiên), số mục, kích thước, thời điểm thay đổi | |
| Mã băm SHA-256 của khoá đăng nhập | |
| Tên thiết bị bạn đặt, thời điểm dùng gần nhất, địa chỉ IP khi gọi | |

## Khoá

```
master password ──Argon2id(salt)──> khoá chính ──┬── mở wrappedKey ──> khoá kho ──> mã hoá từng mục (như cũ)
                                                 └── HKDF-SHA256(info "usafe:v1:auth") ──> khoá đăng nhập ──> gửi máy chủ
```

- Khoá đăng nhập được tính **trên máy**, từ khoá chính. HKDF là hàm một chiều nên từ khoá đăng nhập không tính ngược ra khoá chính.
- Máy chủ chỉ lưu SHA-256 của khoá đăng nhập. Nếu cơ sở dữ liệu bị lộ, kẻ tấn công vẫn phải đoán master password qua Argon2id,
  đúng như khi họ lấy được file kho. Nghĩa là đồng bộ không làm mật khẩu yếu đi so với việc giữ file sao lưu ở nơi khác.
- Thư viện: WebCrypto (HKDF, AES-GCM, SHA-256) trong Chrome; CryptoKit trên iPhone; hash-wasm và libsodium cho Argon2id. Không tự viết thuật toán.
- `test-vectors/vectors.json` có trường `authKey` tạo bằng pyca/cryptography để kiểm tra chéo cả hai phía.

## Tài khoản

- **Tạo tài khoản** từ một máy đã có kho: master password của kho đó thành mật khẩu tài khoản. Máy chủ nhận `kdf`, `wrappedKey` và khoá đăng nhập.
- **Đăng nhập** ở máy khác: hỏi máy chủ tham số Argon2id (`/v1/prelogin`), tính khoá chính, gửi khoá đăng nhập, nhận `wrappedKey` và mở bằng khoá chính.
  - Máy chưa có kho: tải toàn bộ về.
  - Máy đã có kho riêng: các mục được giải mã bằng khoá cũ, mã hoá lại bằng khoá của tài khoản rồi gộp lên. Từ đó máy này mở bằng master password của tài khoản.
- `/v1/prelogin` trả salt giả (cố định theo tên) cho tài khoản không tồn tại, để không ai dò được tên nào đã có.
- Sai mật khẩu quá 10 lần trong 15 phút thì tài khoản tạm khoá 15 phút; mỗi địa chỉ IP tối đa 50 lần sai.
- Phiên đăng nhập là một chuỗi ngẫu nhiên 32 byte (máy chủ lưu mã băm), hết hạn sau 90 ngày không dùng.
- Không đặt `USAFE_SIGNUP_CODE` thì máy chủ chỉ cho tạo **một** tài khoản (của bạn).

## Đổi master password

Làm trên một máy đang kết nối: máy đó đổi trên máy chủ trước (salt mới, `wrappedKey` mới, khoá đăng nhập mới), rồi mới đổi trên máy.
Khoá kho không đổi nên các mục không phải mã hoá lại. Mọi phiên đăng nhập cũ bị huỷ: các thiết bị khác báo "cần đăng nhập lại",
bạn mở khoá bằng mật khẩu cũ của máy đó rồi đăng nhập lại bằng mật khẩu mới.

## Đồng bộ và gộp

Mỗi tài khoản có một bộ đếm `seq`. Mỗi lần gửi lên làm `seq` tăng 1, và mọi mục được ghi trong lần đó mang `rev = seq`.

1. **Tải về**: `GET /v1/sync?since=<mốc>` trả các mục có `rev` lớn hơn mốc (mục đã xoá có `deleted: true`, không còn dữ liệu).
2. **Gộp trên máy** (máy chủ không gộp được vì không đọc được nội dung). Mỗi máy nhớ bản mã của từng mục ở lần đồng bộ trước, nên biết mục nào vừa đổi trên máy:
   - Chỉ máy chủ đổi: lấy bản của máy chủ.
   - Cả hai cùng sửa một mục: giữ bản có `updatedAt` mới hơn; bản kia được lưu thành mục riêng tên "… (bản xung đột ngày)" nếu nội dung khác. Không mất lần sửa nào.
   - Một bên sửa, bên kia xoá: giữ bản sửa.
   - Bản mã từ máy chủ phải giải mã được bằng khoá kho và đúng mã mục (AAD); nếu không, dừng đồng bộ và không đụng vào kho trên máy.
3. **Gửi lên**: `POST /v1/push` với từng thay đổi kèm `baseRev` (rev máy đã thấy). Máy chủ chỉ ghi nếu mục trên máy chủ vẫn ở `baseRev`;
   nếu không thì trả bản hiện tại, máy gộp rồi gửi lại. Vì vậy hai máy ghi cùng lúc không đè mất của nhau.

Mục đã xoá được giữ dạng "bia mộ" (chỉ mã mục và rev) để các máy khác biết mà xoá theo.

## Giới hạn cần biết

- **Quên master password thì không lấy lại được**, kể cả khi có máy chủ. Máy chủ không có gì để khôi phục. Hãy vẫn xuất file sao lưu định kỳ.
- **Khoá kho không bao giờ đổi**, kể cả khi đổi master password. Ai đã có cả bản sao dữ liệu cũ lẫn master password cũ thì vẫn mở được dữ liệu cũ đó.
  Nếu nghi master password bị lộ, cách chắc chắn là tạo kho mới, chuyển mục sang và đổi các mật khẩu quan trọng.
- **Mất máy**: kho trên máy vẫn được mã hoá bằng master password. Để máy đó không đồng bộ tiếp, dùng "Đăng xuất thiết bị khác" hoặc đổi master password.
- **Máy chủ bị chiếm** không đọc được mục, nhưng có thể: xoá hoặc giữ lại dữ liệu cũ (không gửi bản mới), biết số mục và lúc bạn sửa,
  hoặc làm đồng bộ ngừng chạy. Nó không thể chèn mục giả hay tráo nội dung giữa các mục (mỗi mục được xác thực bằng AES-GCM, gắn với mã mục).
- Khi đăng nhập ở máy mới, tham số Argon2id lấy từ máy chủ; máy khách từ chối tham số dưới mức 19 MiB, 2 vòng.
- Đồng bộ cần kho đang mở khoá trên máy đó (để gộp được). Extension đồng bộ khi mở popup, sau mỗi lần sửa, và 5 phút một lần khi kho đang mở.
- Đang đồng bộ thì không nhập file thay kho được (vì việc đó sẽ xoá các mục trên mọi thiết bị). Ngắt đồng bộ trước nếu cần.
- Passkey chưa có trong bản này.

## API máy chủ (tóm tắt)

| Đường dẫn | Việc |
|---|---|
| `GET /v1/health` | Kiểm tra máy chủ chạy |
| `POST /v1/prelogin` `{account}` | Tham số Argon2id |
| `POST /v1/register` `{account, kdf, wrappedKey, authKey, device, signupCode?}` | Tạo tài khoản, trả `token` |
| `POST /v1/login` `{account, authKey, device}` | Trả `token, kdf, wrappedKey, keyVersion` |
| `GET /v1/sync?since=N` | Các mục đổi sau N: `{seq, more, items:[{id, data, deleted, rev}]}` |
| `POST /v1/push` `{changes:[{id, data\|null, baseRev}]}` | Kết quả từng mục: `{ok, rev}` hoặc `{ok:false, current}` |
| `GET /v1/account` | Thiết bị đang đăng nhập, số mục |
| `POST /v1/account/logout-others` | Đăng xuất mọi thiết bị khác |
| `POST /v1/account/password` `{authKey, newAuthKey, kdf, wrappedKey}` | Đổi master password |
| `POST /v1/account/delete` `{authKey}` | Xoá tài khoản và mọi dữ liệu trên máy chủ |
| `POST /v1/logout` | Đăng xuất máy này |

Các đường dẫn sau đăng nhập cần header `Authorization: Bearer <token>`.

Khi lỗi, máy chủ trả `{error: "…"}`. Câu báo lỗi bằng tiếng Việt nếu header `Accept-Language` ưu tiên tiếng Việt hoặc không có header này, còn lại bằng tiếng Anh. Trình duyệt tự gửi header này theo ngôn ngữ của Chrome.
