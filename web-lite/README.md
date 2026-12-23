# Paper Cut Studio Lite

Bản chỉnh sửa dự án chạy trực tiếp trên trình duyệt, không cần cài Python. Giao diện có menu Tệp/Chỉnh sửa/Trợ giúp, danh sách lớp và thư viện, khung xem trước, timeline, cùng các tab Chuyển động, Thuộc tính, Camera và Hiệu ứng như Desktop. Có thư viện cảnh ngang/dọc, ảnh gốc tĩnh và cảnh trống; lưu/mở dự án `.pcut` và xuất video bằng bộ mã hóa sẵn có của trình duyệt.

## Chạy thử

Mở `index.html` bằng trình duyệt hiện đại. Nếu vừa cập nhật ứng dụng mà trang vẫn hiện phiên bản cũ, tải lại mạnh bằng `Ctrl+F5`. Khi `.pcut` không mở được, nội dung lỗi đầy đủ sẽ hiện ở thanh trạng thái phía trên. Nếu trình duyệt chặn một số thao tác file khi mở trực tiếp, chạy một máy chủ tĩnh đơn giản trong thư mục `web-lite`:

```powershell
python -m http.server 4173
```

Sau đó mở `http://localhost:4173`.

## Tương thích với Desktop

Nút `Lưu .pcut` tạo đúng schema `paper-cut-studio`, phiên bản 2. Ảnh được nhúng Base64 giống Desktop. Âm thanh tải lên cũng được nhúng trong trường `audio_data`; Desktop sẽ tạm giải mã trường này để preview và xuất MP4.

Bản Lite hỗ trợ lớp, đổi tên bằng cách bấm đúp, ẩn/hiện, khóa vị trí, kéo để sắp xếp, di chuyển trên khung xem trước, tua trong timeline, phím tắt, chuyển động, camera, thời lượng, độ phân giải, fps, preset và hiệu ứng mở rộng, audio preview và lưu/mở `.pcut`. Tab **Bubble** xem trước dự án trong khung tròn/chữ nhật, nhận viền PNG, màu nền, điều khiển đường bay, kích thước, sáng/tối, opacity và các giai đoạn hiện lớp. Có thể bật Bubble cho video xuất từ trình duyệt; phần nét bút chạy theo nét và phát tệp `.pcut` độc lập vẫn cần Desktop. Tab **Thư viện** có các lối tắt tới cảnh chuyển động 16:9, cảnh dọc 9:16, ảnh gốc tĩnh và cảnh trống. Khi chạy trên web server, các cảnh dùng trực tiếp asset `assets/background*.png`, `assets/cutouts.png` và `assets/original.png` của Desktop; nếu mở bằng `file://`, trình duyệt có thể chặn fetch asset. Cảnh nhiều lớp có ảnh dựng dự phòng ở chế độ này; ảnh gốc tĩnh cần chạy qua web server.

Phiên bản Web Lite đang hiển thị cạnh tiêu đề. Sau khi triển khai, tải lại bằng `Ctrl+F5`; số phiên bản trong giao diện cũng đổi cùng chuỗi cache-bust của `app.js` và `styles.css`.

Phím tắt: `Ctrl+N` mở cảnh mẫu, `Ctrl+O` mở, `Ctrl+S` lưu, `Ctrl+Shift+S` tải thêm một bản `.pcut`, `Ctrl+E` xuất video, `Ctrl+Z` hoàn tác, `Ctrl+Y` làm lại, `Ctrl+D` nhân lớp, `Ctrl+L` khóa vị trí, `Ctrl+I` thêm ảnh, `Delete` xóa lớp, `Space` phát/dừng và `F1` mở hướng dẫn.

Nút **Xuất video** dùng MediaRecorder của trình duyệt: lưu MP4 khi codec MP4 được hỗ trợ, nếu không sẽ lưu WebM. Âm thanh đi theo video khi trình duyệt cho phép thu từ nguồn đã chọn; URL âm thanh bên ngoài có thể cần quyền CORS. Desktop vẫn cung cấp quy trình xuất MP4 H.264 riêng.

