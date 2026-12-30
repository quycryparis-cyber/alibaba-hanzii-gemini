# Alibaba Hanzii x Gemini — Project Rules & DB Coordinates

## 1. Muc tieu san pham
Ung dung hoc tieng Trung theo kien truc **TangTocAI 3 Tang** (Desktop + Mobile PWA + Chrome Extension + Google Sheets/Docs Cloud Bridge) dong bo so tay tu vung **`alibaba`** tu Hanzii Dict voi AI Gemini de luyen du 4 ky nang **Tu vung - Noi - Nho - Viet** ma AI khong quen tu.

## 2. Toa do Co so Du lieu (Zero-Guess 1:1 Mapping)
- **Google Sheet chinh (`Alibaba_Hanzii_Vocab_DB`):**
  - Spreadsheet ID: `1cmlvzcckKDgjZDlbRiE9uhsJbcM5XZJw9I5CxxS-IhM`
  - Tab 1: `Vocab_Alibaba` (`gid=0`, Row 1 header `A1:U1`, Primary Key = `hanzi_key` = chu Han gian the da chuan hoa)
  - Tab 2: `Study_Logs` (`A1:J1`, nhat ky buoi hoc 4 ky nang)
  - Tab 3: `Sync_Meta` (`A1:C8`, metadata trang thai dong bo & `public_hash`)
- **Google Doc dong bo song cho Gemini Gem (`Alibaba_Gemini_Live_Vocab`):**
  - Document ID: `1Xbk-K7298WVJjtRrkHNms5F8soP2PfrrbbJppLczAu8`

## 3. Bat bien an toan
- **Zero-Wipe Data Continuity:** Tuyet doi khong ghi de danh sach rong len `Vocab_Alibaba`; re-sync tu Hanzii bat buoc giu nguyen tien do SRS (`srs_ease`, `srs_interval_days`, `srs_reps`, `srs_lapses`, `srs_due_at`, `mastery_score`).
- **Isolated Lock & Debounce (Apps Script):** Su dung `LockService` cho luong ghi va bo dem thoi gian cho toi da `25000ms` (cam `tryLock(0)` bo cuoc khong bao loi), cap nhat dong bo ca Sheet lan Google Doc.
- **Bottom-Left Version Badge:** Giao dien PWA (Dot 2) bat buoc hien nhan phien ban nho goc duoi ben trai (`pointer-events: none`, an khi `@media print`).
- **Zero Secrets in Repo:** Khong bao gio luu API key Gemini hay Sync Token vao git.
