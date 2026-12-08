# Fullstack RBAC – Quản lý người dùng và phân quyền

README diễn giải yêu cầu của **Ex3. Fullstack RBAC - 20261.pdf**. Mục tiêu là xây dựng ứng dụng quản lý người dùng mà mỗi thao tác đều được backend kiểm tra quyền. Ví dụ, người có vai trò `user-manager` được tạo và khóa tài khoản khác, nhưng thao tác xóa người dùng cần quyền `users:delete`.

| Phần trong đề | Trang | Nội dung |
|---|---:|---|
| I | 4–5 | Mục tiêu, phạm vi, yêu cầu làm bài |
| II | 6–18 | Dữ liệu, quy tắc nghiệp vụ, hợp đồng API và giao diện |
| III | 19–40 | Ba bước triển khai và các phần cần tự hoàn thiện |
| IV | 41–42 | Kiểm thử và sản phẩm nộp |
| V | 43–44 | Mã lỗi và cách chẩn đoán |

## 1. Luồng hoạt động

1. Người dùng gửi email và mật khẩu tới `POST /auth/tokens`. Backend kiểm tra bằng bcrypt, cập nhật `lastLoginAt` và trả access token.
2. Frontend lưu token trong `sessionStorage`, gọi `GET /me` để lấy hồ sơ, vai trò và danh sách quyền hiệu lực.
3. Mỗi request tiếp theo gửi `Authorization: Bearer <accessToken>`. Backend xác thực token, tải người dùng và vai trò hiện tại từ MongoDB, hợp các quyền rồi kiểm tra quyền cần thiết cho endpoint.
4. Frontend dùng `me.permissions` để quyết định hiện tab và nút. Khi một vai trò bị gỡ, lần gọi API kế tiếp áp dụng quyền mới ngay cả khi token cũ còn hạn.

**Công nghệ:** Node.js, Express, MongoDB, Mongoose, bcryptjs, jsonwebtoken, dotenv và cors cho backend. Frontend dùng React qua CDN, Axios, HTML và CSS. Cả hai phía dùng `async/await`.

## 2. Mô hình dữ liệu và quyền

| Thực thể | Các trường và ràng buộc chính |
|---|---|
| Permission | `code` duy nhất, `resource`, `action`, `description`. Seed tạo danh mục cố định gồm 10 quyền. API cho phép đọc danh mục. |
| Role | `code` duy nhất, khớp `^[a-z][a-z0-9-]{2,49}$` và cố định sau khi tạo. `name` được trim, dài 2–100 ký tự. `description` tùy chọn. `isSystem` mặc định false và cố định. `permissions` chứa các mã quyền trong danh mục. |
| User | `email` bắt buộc, duy nhất, trim, chữ thường và đúng định dạng. `fullName` được trim, dài 2–100 ký tự. `phone` tùy chọn, dạng E.164 (ví dụ `+84912345678`). `passwordHash` dùng bcrypt, có `select: false`. `status` nhận `active` (mặc định), `locked` hoặc `deleted`. `roles` chứa ObjectId tham chiếu Role. Có `lastLoginAt`, `createdAt`, `updatedAt`. |

Khi tạo user, mật khẩu phải dài ít nhất 8 ký tự, có chữ hoa, chữ số và ký tự đặc biệt. User mới mặc định nhận vai trò `member` nếu không chỉ định vai trò.

Seed phải đặt `isSystem: true` cho **cả bốn** vai trò trong bảng sau. Vai trò tự tạo có `isSystem: false`. Quyền hiệu lực là hợp các mã quyền của mọi vai trò người dùng đang giữ, loại trùng. Backend kiểm tra mã quyền cho từng thao tác.
  
Email khớp `^\S+@\S+\.\S+$`. Số điện thoại nếu có phải khớp `^\+[1-9]\d{7,14}$`. Khi chưa có dữ liệu, `phone` và `lastLoginAt` là `null`. User và Role có timestamps. Xem PDF trang 6–7, 19–21.

| Quyền | super-admin | user-manager | auditor | member |
|---|:---:|:---:|:---:|:---:|
| users:read | ✓ | ✓ | ✓ | — |
| users:create | ✓ | ✓ | — | — |
| users:update | ✓ | ✓ | — | — |
| users:delete | ✓ | — | — | — |
| roles:read | ✓ | ✓ | ✓ | — |
| roles:create | ✓ | — | — | — |
| roles:update | ✓ | — | — | — |
| roles:delete | ✓ | — | — | — |
| roles:assign | ✓ | ✓ | — | — |
| permissions:read | ✓ | ✓ | ✓ | — |

### Chín quy tắc nghiệp vụ bắt buộc

| Mã | Điều kiện cần bảo đảm |
|---|---|
| BR-01 | Email vẫn được giữ sau khi xóa mềm. Trùng email hoặc mã vai trò trả 409. |
| BR-02 | Chỉ được gán hoặc gỡ vai trò khi người thao tác có toàn bộ quyền của vai trò đó. Khi thay bộ quyền, kiểm tra cả quyền thêm và quyền bớt. Vượt quyền trả 403. |
| BR-03 | Tự khóa, tự xóa tài khoản hoặc tự gỡ vai trò trả 403 `SELF_ACTION_FORBIDDEN`. |
| BR-04 | Luôn còn ít nhất một `super-admin` đang `active`. Thao tác làm mất người cuối cùng trả 409 `LAST_SUPER_ADMIN`. |
| BR-05 | Xóa hoặc thay bộ quyền của vai trò hệ thống trả 409 `SYSTEM_ROLE_PROTECTED`. Vẫn có thể sửa tên và mô tả khi có quyền. |
| BR-06 | Xóa vai trò đang gán cho người dùng chưa bị xóa trả 409 `ROLE_IN_USE`. |
| BR-07 | Tra quyền từ CSDL ở từng request. JWT mang định danh người dùng trong `sub`. |
| BR-08 | Đăng nhập đúng thông tin vào tài khoản bị khóa trả 403. Tài khoản đã xóa mềm được xử lý như tài khoản không tồn tại. |
| BR-09 | Backend tự xác định quyền. Giá trị do client khai trong body hoặc header không cấp quyền. |

## 3. Hợp đồng REST API

Base URL mặc định là `http://localhost:3001/api/v1`. Dữ liệu dùng JSON, tên trường camelCase, thời gian ISO 8601. API biểu diễn ObjectId bằng trường `id`, loại bỏ `_id`, `__v` và `passwordHash`. Một tài nguyên được trả trực tiếp. Danh sách phân trang trả `{ data, meta: { page, limit, totalItems, totalPages } }`. Danh sách quan hệ có `data` và `meta.totalItems`. Tạo mới trả 201 kèm header `Location`. Phản hồi 204 có body rỗng.

| Method | URI sau base URL | Quyền cần có | Thành công |
|---|---|---|---|
| POST | /auth/tokens | Công khai | 200, token |
| GET | /me | Đã đăng nhập | 200, User và mảng permissions đã sắp xếp |
| GET | /users | users:read | 200, danh sách |
| POST | /users | users:create | 201, User mới |
| GET | /users/:userId | users:read | 200, User |
| PATCH | /users/:userId | users:update | 200, User sau cập nhật |
| DELETE | /users/:userId | users:delete | 204, xóa mềm |
| GET | /users/:userId/roles | users:read | 200, vai trò của user |
| PUT | /users/:userId/roles/:roleId | roles:assign | 204, gán vai trò |
| DELETE | /users/:userId/roles/:roleId | roles:assign | 204, gỡ vai trò |
| GET | /roles | roles:read | 200, danh sách |
| POST | /roles | roles:create | 201, Role mới |
| GET | /roles/:roleId | roles:read | 200, Role |
| PATCH | /roles/:roleId | roles:update | 200, Role sau cập nhật |
| DELETE | /roles/:roleId | roles:delete | 204 |
| GET | /roles/:roleId/permissions | roles:read | 200, quyền của vai trò |
| PUT | /roles/:roleId/permissions | roles:update | 200, Role sau thay bộ quyền |
| GET | /permissions | permissions:read | 200, danh mục quyền |

### Trạng thái xác thực ở từng thời điểm (PDF trang 10–11, 25–26)

| Tình huống | HTTP | error.code |
|---|---:|---|
| Đăng nhập thiếu email/password hoặc grantType khác password | 400 | VALIDATION_ERROR |
| Đăng nhập sai email, sai mật khẩu hoặc tài khoản đã xóa | 401 | INVALID_CREDENTIALS |
| Đăng nhập đúng mật khẩu nhưng tài khoản đang khóa | 403 | ACCOUNT_LOCKED |
| Gọi endpoint yêu cầu xác thực mà thiếu Bearer token | 401 | UNAUTHENTICATED |
| Token sai chữ ký hoặc không hợp lệ | 401 | INVALID_TOKEN |
| Token hết hạn | 401 | TOKEN_EXPIRED |
| Token còn hạn nhưng chủ tài khoản đã bị khóa hoặc xóa sau khi nhận token | 401 | INVALID_TOKEN |
| Token còn hạn, tài khoản vẫn active nhưng vừa mất quyền của endpoint | 403 | FORBIDDEN |

Đăng nhập thành công trả `Cache-Control: no-store` theo mẫu trang 26. Trong JWT, dữ liệu nghiệp vụ duy nhất cần ký là định danh `sub`; thư viện quản lý các mốc thời gian của token. Mật khẩu chỉ gửi trong JSON body.

### Dữ liệu gửi và nhận

- **Đăng nhập:** body gồm `grantType: "password"`, `email`, `password`. Phản hồi gồm `tokenType: "Bearer"`, `accessToken`, `expiresIn` tính bằng giây. Sai email và sai mật khẩu dùng cùng thông điệp.
- **Danh sách user:** `q` tìm trong họ tên và email, ít nhất 2 ký tự, không phân biệt hoa thường. Backend thoát ký tự đặc biệt khi dùng regex. Lọc bằng `status` (active hoặc locked) và `roleId` (ObjectId hợp lệ). Sort theo `fullName`, `email`, `createdAt`, `lastLoginAt`. Tiền tố `-` là giảm dần, mặc định `-createdAt`. `page` mặc định 1, `limit` mặc định 10, phạm vi 1–100. Loại user đã xóa trước khi đếm và phân trang. Chạy truy vấn danh sách và đếm bằng `Promise.all`.
- **Tạo user:** nhận `email`, `fullName`, `password`, tùy chọn `phone`, `roleIds`. Khi gửi `roleIds`, người gọi cần thêm `roles:assign`. Trong biểu diễn User, mỗi phần tử `roles` gồm `id`, `code`, `name`.
- **Sửa user:** chỉ gửi các trường thay đổi trong `email`, `fullName`, `phone`, `status` (active/locked). Xóa dùng DELETE riêng để đặt `status = "deleted"`. Gán và gỡ vai trò là thao tác idempotent, gọi lặp lại vẫn trả 204 nếu thỏa điều kiện nghiệp vụ.
- **Vai trò:** tìm `q` trong name/code, có page/limit, sort theo name (mặc định), code hoặc createdAt. `userCount` đếm user chưa xóa mang vai trò. POST nhận code, name, description, permissions. PATCH chỉ nhận name và description. PUT nhận `{"permissions":["users:read"]}` để thay toàn bộ tập quyền.
- **Danh mục quyền:** có thể lọc `?resource=users`. Kết quả sắp theo resource rồi code, mỗi mục có code, resource, action, description.

### Kiểm tra đầu vào và phân trang (PDF trang 11–14, 21–22, 28–31)

- Với `POST /users`, `roleIds` nếu gửi phải là mảng ObjectId hợp lệ. Sai kiểu hoặc ID sai định dạng trả 400 `VALIDATION_ERROR`. Loại ID trùng rồi tra cứu. ID hợp lệ nhưng thiếu trong CSDL trả 400 `ROLE_NOT_FOUND`. Nếu không chọn vai trò, frontend bỏ hẳn trường `roleIds` để backend gán `member`. Khi ID nằm **trên URI**, tài nguyên sai định dạng hoặc không tồn tại trả 404 với mã tương ứng.
- Khi tạo vai trò hoặc thay bộ quyền, `permissions` phải là mảng chuỗi. Sai kiểu trả 400 `VALIDATION_ERROR`; mã quyền không có trong danh mục trả 400 `PERMISSION_NOT_FOUND`. Khi **tạo** vai trò, kiểm tra tất cả quyền định cấp. Khi **sửa bộ quyền**, kiểm tra cả hai tập chênh lệch giữa bộ cũ và mới. Nếu có quyền thay đổi nằm ngoài quyền của người gọi, trả 403 `PRIVILEGE_ESCALATION`.
- Với PATCH user, chạy lại validation cho các trường thay đổi. Nếu dùng Mongoose `findByIdAndUpdate`, mẫu hướng dẫn yêu cầu `new: true` và `runValidators: true`. Với PATCH role, từ chối cả `code`, `isSystem` và `permissions` nếu client gửi lên.
- `page` phải là số nguyên ≥ 1, `limit` là số nguyên 1–100. Backend trả 400 `INVALID_QUERY_PARAMETER` với chi tiết từng tham số sai. Hàm sort mẫu nhận nhiều trường cách nhau bằng dấu phẩy, ví dụ `sort=-createdAt,fullName`. Khi truy vấn user, thêm `_id: 1` làm khóa phụ để các bản ghi trùng giá trị sort giữ thứ tự ổn định giữa các trang.
- Dùng cùng điều kiện lọc cho truy vấn đếm và lấy dữ liệu. Bỏ qua `(page - 1) × limit` bản ghi. Theo hàm mẫu, `totalPages = max(1, ceil(totalItems / limit))`. Khi truy vấn trang 1 không có kết quả, trả `{"data":[],"meta":{"page":1,"limit":10,"totalItems":0,"totalPages":1}}` nếu dùng limit mặc định.

### Ví dụ JSON để ghép frontend với backend

Các ID, tên và token dưới đây là dữ liệu minh họa. Tên trường, kiểu dữ liệu và lớp bao ngoài theo PDF trang 8–14.

**Đăng nhập.** Gửi body tới `POST /auth/tokens`:

```json
{"grantType":"password","email":"an@example.com","password":"Demo@2026"}
```

Phản hồi 200:

```json
{"tokenType":"Bearer","accessToken":"<JWT>","expiresIn":3600}
```

**Hồ sơ.** Ví dụ phản hồi `GET /me` cho một user có vai trò tùy chỉnh mang một quyền:

```json
{
  "id": "000000000000000000000001",
  "email": "an@example.com",
  "fullName": "Nguyễn An",
  "phone": null,
  "status": "active",
  "roles": [
    {"id":"000000000000000000000002","code":"tro-giang","name":"Trợ giảng"}
  ],
  "lastLoginAt": "2026-10-21T08:00:00.000Z",
  "createdAt": "2026-10-20T08:00:00.000Z",
  "updatedAt": "2026-10-21T08:00:00.000Z",
  "permissions": ["users:read"]
}
```

`GET /users/:userId`, `POST /users` và `PATCH /users/:userId` trả đối tượng User với các trường trên trừ mảng quyền hiệu lực `permissions` của `/me`. Khi tạo thành công, header `Location` có dạng `/api/v1/users/<id>`. `GET /users` đặt các đối tượng User trong `data` và trả đủ bốn trường phân trang trong `meta`.

**Danh sách vai trò.** Ví dụ `GET /roles?q=tro-giang`:

```json
{
  "data": [{
    "id": "000000000000000000000002",
    "code": "tro-giang",
    "name": "Trợ giảng",
    "description": "Xem danh sách người dùng",
    "isSystem": false,
    "permissions": ["users:read"],
    "userCount": 1,
    "createdAt": "2026-10-20T07:00:00.000Z",
    "updatedAt": "2026-10-20T07:00:00.000Z"
  }],
  "meta": {"page":1,"limit":10,"totalItems":1,"totalPages":1}
}
```

Các endpoint trả một Role dùng trực tiếp đối tượng bên trong `data`. Tạo vai trò trả 201 kèm `Location: /api/v1/roles/<id>`. Khi tính `userCount`, tính cả tài khoản locked và loại tài khoản deleted.

**Vai trò của một user.** `GET /users/:userId/roles` trả vai trò rút gọn:

```json
{
  "data": [{"id":"000000000000000000000002","code":"tro-giang","name":"Trợ giảng"}],
  "meta": {"totalItems":1}
}
```

**Quyền của một vai trò.** `GET /roles/:roleId/permissions` trả các đối tượng Permission. `GET /permissions` dùng cùng dạng khi đọc danh mục.

```json
{
  "data": [{
    "code":"users:read",
    "resource":"users",
    "action":"read",
    "description":"Xem danh sách và chi tiết người dùng"
  }],
  "meta": {"totalItems":1}
}
```

`PUT /roles/:roleId/permissions` nhận mảng mã trong body, ví dụ `{"permissions":["users:read"]}`, rồi trả Role sau cập nhật. `PUT /users/:userId/roles/:roleId` gán vai trò qua URI, không cần body. Khi gán, gỡ hoặc xóa thành công với 204, frontend chỉ kiểm tra trạng thái HTTP.

### Lỗi

Mọi lỗi có `error.code` và `error.message`. Chỉ thêm `error.details` khi có lỗi theo trường, mỗi mục gồm `field`, `issue` và `message`. Frontend dùng `code` để phân loại lỗi chung, dùng `field` để đặt thông báo dưới đúng ô. Response lỗi không chứa stack trace, câu truy vấn hay đường dẫn nội bộ.

Ví dụ 403 khi người dùng thiếu quyền:

```json
{"error":{"code":"FORBIDDEN","message":"Bạn không có quyền thực hiện thao tác này."}}
```

Ví dụ 400 khi PATCH user gửi trường `roles` (T11):

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Dữ liệu đầu vào không hợp lệ.",
    "details": [
      {"field":"roles","issue":"FIELD_NOT_ALLOWED","message":"Trường roles không được phép gửi khi sửa người dùng."}
    ]
  }
}
```

| HTTP | Mã lỗi |
|---|---|
| 400 | VALIDATION_ERROR, MALFORMED_JSON, INVALID_QUERY_PARAMETER, ROLE_NOT_FOUND (roleIds trong body), PERMISSION_NOT_FOUND |
| 401 | UNAUTHENTICATED, INVALID_TOKEN, TOKEN_EXPIRED, INVALID_CREDENTIALS |
| 403 | FORBIDDEN, PRIVILEGE_ESCALATION, SELF_ACTION_FORBIDDEN, ACCOUNT_LOCKED |
| 404 | USER_NOT_FOUND, ROLE_NOT_FOUND (ID trên URI), ENDPOINT_NOT_FOUND |
| 409 | EMAIL_ALREADY_EXISTS, ROLE_CODE_EXISTS, ROLE_IN_USE, SYSTEM_ROLE_PROTECTED, LAST_SUPER_ADMIN |
| 500 | INTERNAL_ERROR |

## 4. Hướng dẫn triển khai và chạy

| Bước | Thời lượng gợi ý | Công việc |
|---|---:|---|
| 1. Backend nền tảng | 90 phút | Tạo model, cấu hình MongoDB/CORS, seed, viết middleware xác thực, đăng nhập và /me. |
| 2. Backend RBAC | 90 phút | Xây API users, roles, permissions. Thứ tự xử lý là xác thực → kiểm tra quyền → nạp tài nguyên → xử lý nghiệp vụ. |
| 3. Frontend | 120 phút | Tạo frontend/index.html, các component React, Axios interceptor, tab và modal. |

**Cấu trúc:** `backend/server.js` khởi động API, `seed.js` tạo dữ liệu. Trong backend, `models/` chứa Permission, Role, User; `middleware/auth.js` xử lý xác thực và quyền; `routes/` chứa auth, users, roles, permissions; `utils/http.js` và `utils/rbac.js` dùng chung. Frontend đặt trong `frontend/index.html`.

**Khởi tạo từ thư mục backend trống** (PDF trang 19). Chạy `npm init -y`, sau đó `npm install express mongoose cors bcryptjs jsonwebtoken dotenv`. Mẫu sử dụng Express 5. Frontend mẫu tải React 18, ReactDOM, Babel Standalone và Axios qua CDN trong `index.html`.

**CORS và xử lý lỗi** (trang 22–23). Áp dụng danh sách origin trong `CORS_ORIGINS`. Mẫu cho phép request không có Origin như khi kiểm tra bằng Postman. Cấu hình các method GET, POST, PUT, PATCH, DELETE và các request header `Authorization`, `Content-Type`. Đặt `exposedHeaders: ["Location"]` để frontend khác origin đọc được Location sau khi tạo. Mẫu giới hạn JSON body ở 100 KB. Đặt handler 404 JSON sau các router và error handler ở cuối. JSON sai cú pháp trả 400 `MALFORMED_JSON`; lỗi unique index 11000 dùng trường bị trùng để chọn đúng mã 409.

**Cấu hình backend/.env** theo mẫu dưới đây. Thay placeholder bằng thông tin của môi trường thực hành.

```dotenv
PORT=3001
MONGODB_URI=mongodb+srv://<MSSV>:<MAT_KHAU>@<MONGODB_HOST>/it4409_rbac
JWT_SECRET=<CHUOI_NGAU_NHIEN_DAI>
ACCESS_TOKEN_TTL=3600
CORS_ORIGINS=http://127.0.0.1:5500,http://localhost:5500
```

Đề sử dụng database riêng `it4409_rbac`, với tài khoản MongoDB thực hành theo quy ước MSSV. Sau khi đã có mã nguồn và package.json, chạy trong thư mục backend:

```powershell
npm install
node seed.js
node server.js
```

**Lưu ý trước khi seed:** script mẫu xóa dữ liệu hiện có trong ba collection users, roles, permissions rồi tạo lại. Kiểm tra database trong MONGODB_URI trước khi chạy. Mở frontend/index.html qua Live Server ở cổng 5500. Đặt API_BASE trỏ tới base URL ở mục 3.

**Dữ liệu tối thiểu:** tài khoản đầu tiên là sinh viên làm bài (đúng họ tên và email sinh viên), vai trò super-admin. Thành viên nhóm BTL gồm ít nhất một user-manager và một auditor đúng tên, email. Các bạn ngồi xung quanh có vai trò member, đúng tên. Tạo thêm ít nhất một vai trò tùy chỉnh và gán cho ít nhất một người.

## 5. Giao diện và hành vi cần đạt

| Khu vực | Quyền hiển thị và thao tác |
|---|---|
| Đăng nhập, hồ sơ | Đăng nhập thành công thì tải /me. Tab hồ sơ luôn hiện họ tên, email, điện thoại, vai trò và quyền hiệu lực. Member chỉ thấy tab này. |
| Người dùng | Tab cần users:read. Thêm cần users:create. Sửa, khóa hoặc mở khóa cần users:update. Xóa cần users:delete. Bộ lọc vai trò cần roles:read. Nút gán vai trò cần cả roles:assign và roles:read. |
| Vai trò | Tab cần roles:read. Thêm, sửa, xóa lần lượt cần roles:create, roles:update, roles:delete. Chỉ hiện nút xóa cho vai trò tùy chỉnh. Bảng có mã, tên, mô tả, quyền, userCount và loại vai trò. |

- Bảng user tìm ở backend với debounce 400 ms. Đổi từ khóa, bộ lọc hoặc số dòng thì về trang 1. Cho chọn 5, 10, 20 dòng/trang. STT liên tục qua các trang, khóa nút chuyển trang ở hai biên. Đánh dấu “(bạn)” và vô hiệu hóa khóa/xóa chính mình. Xác nhận trước khi xóa. Sau thay đổi phải tải lại danh sách. Nếu vừa xóa dòng cuối ở trang cuối, lùi một trang.
- Form user kiểm tra từng ô, trim chuỗi, chuyển email sang chữ thường và điện thoại trống thành null. Mật khẩu chỉ xuất hiện khi tạo. Khóa nút Lưu trong khi gửi. Lỗi validation đặt dưới đúng ô, lỗi email trùng đặt dưới ô email.
- Modal gán vai trò so sánh lựa chọn cũ/mới, chỉ gửi PUT hoặc DELETE cho phần thay đổi bằng `Promise.allSettled`. Giữ kết quả thành công và báo rõ từng vai trò thất bại. Vô hiệu hóa vai trò vượt quyền và thao tác tự gỡ vai trò.
- Modal vai trò lấy checkbox từ GET /permissions, nhóm theo resource. Khi sửa, PATCH tên/mô tả trước, rồi PUT nếu tập quyền thay đổi. Khóa checkbox của vai trò hệ thống và quyền người thao tác không có. Tải lại /me sau khi lưu. Trang vai trò tải song song danh sách và danh mục nếu có permissions:read.
- Axios request interceptor gắn Bearer token tập trung. Khi nhận 401 ngoài đăng nhập, xóa token và quay về đăng nhập. Với 403, hiện thông điệp server và tải lại /me. Với 404, báo lỗi và tải lại danh sách. Với 409, hiện thông điệp xung đột. Lỗi mạng/CORS/timeout có thông báo riêng. Thông báo thành công tự ẩn sau khoảng 4 giây.
- Breakpoint 768 px. Desktop dùng bảng đầy đủ và modal rộng 460 px. Mobile cho bảng cuộn ngang, modal rộng 95%, nút ít nhất 44 × 44 px. Kiểm tra frontend với backend của mình và mock server của giảng viên bằng cách chỉ đổi API_BASE.

### Vòng đời phiên và hành vi từng màn hình (PDF trang 15–18, 32–40)

1. Khi mở ứng dụng hoặc nhấn F5, kiểm tra token trong sessionStorage (mẫu dùng key `rbac_token`). Nếu còn token, hiển thị trạng thái đang tải trong lúc gọi `GET /me`. Khi đã có hồ sơ, hiển thị họ tên, email, badge vai trò và nút **Đăng xuất**. Nếu tab hiện tại vừa mất quyền, chuyển sang tab đầu tiên còn truy cập được.
2. Nút **Đăng xuất** xóa token và hồ sơ trong state, đưa người dùng về form đăng nhập. Nếu 401 xảy ra khi đăng nhập, hiển thị thông điệp của server ngay ở form. Nếu 401 xảy ra trong phiên, interceptor xóa token và báo hết phiên. Mẫu Axios đặt timeout 10 giây, chuẩn hóa lỗi cho component theo `{status, code, message, details}`.
3. Với ô tìm kiếm, đợi 400 ms rồi chỉ gửi `q` khi từ khóa đã trim dài ít nhất hai ký tự. Với 0–1 ký tự, bỏ tham số `q` và vẫn áp dụng các bộ lọc khác. STT của dòng đầu là `(page − 1) × limit + 1`.
4. Form tạo user chỉ hiện checkbox vai trò khi người thao tác có `roles:assign`. Checkbox vượt quyền bị khóa kèm lý do. Form sửa dùng PATCH cho thông tin cá nhân; thay đổi vai trò qua modal gán/gỡ riêng. Modal vai trò hiển thị ô nhập mã khi tạo mới, xác nhận trước khi xóa và hiện thông điệp server nếu gặp 409.
5. Cấu trúc React gợi ý: App giữ hồ sơ, tab và thông báo. UsersPage quản lý SearchBar, UserTable, Pagination, UserModal và RoleAssignModal. RolesPage quản lý RoleModal. MyProfile lấy quyền hiệu lực từ /me. Mọi component gọi API bằng async/await, xử lý lỗi bằng try/catch; Axios interceptor gắn header tập trung.

## 6. Kiểm thử chấp nhận

Chuẩn bị bốn token tương ứng bốn vai trò hệ thống. Mỗi request trong Postman collection cần có test kiểm tra mã HTTP.

| Ca | Thao tác và tài khoản | Kết quả mong đợi |
|---|---|---|
| T01 | GET /users, thiếu token | 401 UNAUTHENTICATED |
| T02 | GET /users, member | 403 FORBIDDEN |
| T03 | Auditor lấy /users?page=2&limit=3&sort=fullName | 200, dữ liệu và meta đúng trang |
| T04 | Auditor lấy /users?q=nguyen&status=active | 200, chỉ trả bản ghi khớp |
| T05 | Auditor lấy /users?limit=500 | 400 INVALID_QUERY_PARAMETER |
| T06 | User-manager tạo user hợp lệ | 201, có Location, không lộ passwordHash |
| T07 | User-manager tạo user trùng email | 409 EMAIL_ALREADY_EXISTS |
| T08 | User-manager tạo user với mật khẩu 123 | 400, issue WEAK_PASSWORD |
| T09 | User-manager tạo user kèm roleIds của super-admin | 403 PRIVILEGE_ESCALATION |
| T10 | User-manager PATCH riêng phone | 200, các trường còn lại giữ nguyên |
| T11 | User-manager PATCH user kèm roles | 400, issue FIELD_NOT_ALLOWED |
| T12 | User-manager tự khóa | 403 SELF_ACTION_FORBIDDEN |
| T13 | User-manager gán auditor hai lần cho cùng user | 204 cả hai lần, vai trò chỉ xuất hiện một lần |
| T14 | User-manager gán super-admin | 403 PRIVILEGE_ESCALATION |
| T15 | Super-admin gỡ user-manager của A, A dùng token cũ gọi GET /users (A không còn users:read) | 403 ngay |
| T16 | User-manager xóa user | 403 FORBIDDEN |
| T17 | Super-admin xóa mềm user khác | 204, sau đó GET chi tiết trả 404, đăng nhập trả 401 |
| T18 | Super-admin lấy /users/abc | 404 USER_NOT_FOUND |
| T19 | Super-admin tạo role trùng code | 409 ROLE_CODE_EXISTS |
| T20 | Super-admin thay bộ quyền của member | 409 SYSTEM_ROLE_PROTECTED |
| T21 | Super-admin xóa role tùy chỉnh đang được dùng | 409 ROLE_IN_USE |
| T22 | Super-admin thay bộ quyền với mã users:fly | 400 PERMISSION_NOT_FOUND |
| T23 | Member gửi header tự khai vai trò admin khi đọc danh sách user | 403 |
| T24 | User-manager gửi JSON sai cú pháp tới POST /users | 400 MALFORMED_JSON |

**Kiểm thử tích hợp:** đăng nhập lần lượt với bốn vai trò và đối chiếu tab/nút. Kiểm tra Bearer token trên request cần xác thực và OPTIONS preflight cho PATCH/PUT/DELETE. Khi xóa token trong Session Storage rồi thao tác, ứng dụng phải quay về đăng nhập. Khi member gọi trực tiếp POST /users, backend phải trả 403.

**Kiểm tra riêng bước xác thực** (PDF trang 26): đăng nhập đúng phải nhận accessToken; sai email hoặc sai mật khẩu đều nhận 401 cùng thông điệp; thiếu password nhận 400 có details. Gọi /me thiếu token phải trả 401 UNAUTHENTICATED, token sai chữ ký trả 401 INVALID_TOKEN, token đúng trả 200 với permissions và không lộ passwordHash. Có thể lưu accessToken vào biến collection trong Postman để dùng lại cho các request cùng vai trò.

## 7. Sản phẩm nộp

- [ ] Thư mục backend/ có mã nguồn, loại node_modules và .env khỏi gói nộp.
- [ ] frontend/index.html.
- [ ] .env.example liệt kê các biến, để trống giá trị thật.
- [ ] Postman collection dạng JSON gồm T01–T24, mỗi request có kiểm tra mã trạng thái.
- [ ] Ảnh giao diện khi đăng nhập bằng **ba vai trò khác nhau**.

## 8. Lỗi thường gặp và phần mở rộng

| Hiện tượng | Điểm cần kiểm tra |
|---|---|
| Giao diện không kết nối được API | Trang có được phục vụ qua HTTP và origin có trong CORS_ORIGINS hay chưa. |
| Vừa đăng nhập xong đã nhận 401 | Header Bearer, interceptor và JWT_SECRET khi ký/xác minh. |
| ID sai hoặc email trùng gây 500 | Kiểm tra ObjectId trước truy vấn. Ánh xạ lỗi unique index 11000 theo trường trùng. |
| Tìm kiếm dấu ngoặc gây lỗi | Escape từ khóa trước khi dùng regex. |
| User vẫn giữ quyền vừa bị gỡ | Tải lại vai trò và quyền từ CSDL ở mỗi request. |
| PATCH làm mất trường khác hoặc roles chỉ trả ObjectId | Chỉ cập nhật trường được gửi. Populate roles và trả đúng biểu diễn User. |

**Mở rộng cộng điểm:** refresh token, đăng xuất phía server, giới hạn đăng nhập sai (429), PATCH /me, PUT /me/password, GET /users/:userId/permissions kèm nguồn gốc quyền, GET /roles/:roleId/users, ETag/304 cho danh mục quyền, nhật ký thao tác và triển khai online.
