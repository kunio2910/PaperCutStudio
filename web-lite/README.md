# Paper Cut Studio Lite

Bản chỉnh sửa dự án chạy trực tiếp trên trình duyệt, không cần cài Python và không có chức năng xuất MP4.

## Chạy thử

Mở `index.html` bằng trình duyệt hiện đại. Nếu trình duyệt chặn một số thao tác file khi mở trực tiếp, chạy một máy chủ tĩnh đơn giản trong thư mục `web-lite`:

```powershell
python -m http.server 4173
```

Sau đó mở `http://localhost:4173`.

## Tương thích với Desktop

Nút `Lưu .pcut` tạo đúng schema `paper-cut-studio`, phiên bản 2. Ảnh được nhúng Base64 giống Desktop. Âm thanh tải lên cũng được nhúng trong trường `audio_data`; Desktop sẽ tạm giải mã trường này để preview và xuất MP4.

Bản Lite hỗ trợ lớp, khóa vị trí, phím mũi tên, chuyển động, camera, preset/hiệu ứng, timeline, audio preview và lưu/mở `.pcut`. Xuất MP4 vẫn thực hiện trên Paper Cut Studio Desktop.
