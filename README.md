# Alibaba Hanzii × Gemini (`v1.0.0`)

Ứng dụng học tiếng Trung theo chuẩn **TangTocAI 3 Tầng** dành cho cả **Máy tính (Desktop)** và **Điện thoại (iPhone / Android PWA)**, đồng bộ sổ tay từ vựng **`alibaba`** từ Hanzii Dict với **AI Gemini** để luyện đủ 4 kỹ năng **Từ vựng – Nhớ – Viết nét – Nói** mà AI không quên từ.

## 1. Link sử dụng trực tiếp
- **Web App PWA (Desktop + Mobile):** `https://quycryparis-cyber.github.io/alibaba-hanzii-gemini/`
  - **Cài lên iPhone:** Mở link bằng Safari → bấm nút Chia sẻ → **Thêm vào Màn hình chính**.
  - **Cài lên Android / Chrome Desktop:** Mở link → bấm **Cài đặt ứng dụng / Thêm vào màn hình chính**.

## 2. Cách cài Tiện ích Chrome kéo sổ tay `alibaba` từ `hanzii.net` (1 chạm)
1. Trong mục **Cài Đặt & Đồng Bộ** trên Web App, bấm **Tải Tiện ích Chrome kéo Hanzii (.zip)** và giải nén thư mục.
2. Mở Chrome → gõ `chrome://extensions/` → bật **Chế độ cho nhà phát triển (Developer mode)** ở góc trên bên phải.
3. Bấm **Tải tiện ích đã giải nén (Load unpacked)** → chọn thư mục vừa giải nén.
4. Mở [hanzii.net](https://hanzii.net) (đăng nhập tài khoản của chị) → vào **Học tập → Cá nhân → alibaba** → bấm biểu tượng tiện ích → **Quét trang này** → **Đồng bộ lên kho Alibaba** (hoặc tải JSON dự phòng để nhập trên Web App).

## 3. Lấy Gemini API Key miễn phí (0 đồng, mất 1 phút)
1. Truy cập [aistudio.google.com/apikey](https://aistudio.google.com/apikey) → bấm **Create API Key**.
2. Dán khóa vào mục **Cài Đặt & Đồng Bộ** trên Web App → bấm **Lưu cài đặt**.
3. Khi chưa có khóa API hoặc mất mạng, ứng dụng vẫn chạy mượt chế độ **Offline 0-Token** cho cả 4 kỹ năng!

## 4. Gắn cầu nối Cloud Google Sheet + Google Doc sống cho Gemini Gem
- Mã cầu nối nằm sẵn tại `apps-script/Code.gs` (đã nối sẵn ID Google Sheet `Alibaba_Hanzii_Vocab_DB` và Google Doc `Alibaba_Gemini_Live_Vocab`).
- Mở Google Sheet `Alibaba_Hanzii_Vocab_DB` → **Tiện ích mở rộng (Extensions) → Apps Script** → dán nội dung `apps-script/Code.gs` → **Triển khai (Deploy) → Ứng dụng web (Web app)** (chọn *Execute as: Me*, *Who has access: Anyone*) → copy đường dẫn `/exec` dán vào mục **Cài Đặt & Đồng Bộ** của Web App và Tiện ích Chrome.
- Gắn tệp **Alibaba_Gemini_Live_Vocab** vào **Gemini Gem** qua **Thêm từ Google Drive** (dùng nút *Copy Prompt chuẩn cho Gemini Gem* ngay trong tab **Gemini Gem** của ứng dụng).
