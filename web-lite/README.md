# Paper Cut Studio Lite

Bản chỉnh sửa dự án chạy trực tiếp trên trình duyệt, không cần cài Python và không có chức năng xuất MP4.

## Chạy thử

Mở `index.html` bằng trình duyệt hiện đại. Nếu vừa cập nhật ứng dụng mà trang vẫn hiện phiên bản cũ, tải lại mạnh bằng `Ctrl+F5`. Khi `.pcut` không mở được, nội dung lỗi đầy đủ sẽ hiện ở thanh trạng thái phía trên. Nếu trình duyệt chặn một số thao tác file khi mở trực tiếp, chạy một máy chủ tĩnh đơn giản trong thư mục `web-lite`:

```powershell
python -m http.server 4173
```

Sau đó mở `http://localhost:4173`.

## Tương thích với Desktop

Nút `Lưu .pcut` tạo đúng schema `paper-cut-studio`, phiên bản 4. Ảnh được nhúng Base64 giống Desktop. Âm thanh tải lên cũng được nhúng trong trường `audio_data`; Desktop sẽ tạm giải mã trường này để preview và xuất MP4. Dự án cũ phiên bản 1–3 vẫn được mở như một cảnh duy nhất.

Bản Lite hỗ trợ lớp, khóa vị trí, phím mũi tên, chuyển động, camera, preset/hiệu ứng, timeline, audio preview và lưu/mở `.pcut`. Xuất MP4 vẫn thực hiện trên Paper Cut Studio Desktop.

## Mẫu chuyển động riêng

Tab **Chuyển động** có thư viện mẫu dựng sẵn và 8 kiểu mới: Lá rơi, Bướm bay, Lò xo, Con lắc, Quỹ đạo elip, Rung nhẹ, Bước đi giấy, Xuất hiện nối tiếp. Chọn mẫu rồi bấm **Áp dụng mẫu**; các thông số riêng hiện theo kiểu chuyển động.

- **Lưu thành mẫu mới…** lưu thông số đã chỉnh vào trình duyệt này; **Cập nhật mẫu riêng** thay thế thông số của mẫu đã lưu.
- **Về mặc định của mẫu** khôi phục thông số gốc trên lớp. **Đặt lại chuyển động** đưa lớp về Đứng yên. Các thay đổi trên lớp có thể hoàn tác.
- **Xóa mẫu riêng** xóa mẫu khỏi thư viện, giữ thông số trên lớp và trong dự án đã lưu.
- **Áp dụng lần lượt cho các lớp** dùng với Xuất hiện nối tiếp, tác động tới lớp đang chọn và các lớp đang hiện phía trên. Chỉnh khoảng trễ và khoảng cách giữa các lớp trước khi áp dụng.

Thư viện riêng dùng localStorage, giữ qua lần tải lại trang với cùng trình duyệt và địa chỉ trang. Xóa dữ liệu trang hoặc đổi trình duyệt sẽ không mang theo thư viện. Nếu trình duyệt chặn lưu, ứng dụng báo rõ; thông số của lớp vẫn có thể lưu trong `.pcut`. Dự án chứa chuyển động mới hoặc nhiều cảnh cần Desktop 0.4.0 trở lên để xuất MP4.

Kiểm tra giao diện web trong Chrome với hồ sơ tạm riêng: `.venv\Scripts\python.exe tests\check_web_motion.py` từ thư mục gốc dự án.

### Dải cảnh

Web Lite hỗ trợ thêm, nhân bản, đổi tên, đặt thời lượng, sắp xếp và xoá cảnh. Khi phát hoặc kéo dòng thời gian, con trỏ chạy liên tục qua toàn bộ dải cảnh; tải xuống giữ nguyên thứ tự cảnh.

## Tự lưu và khôi phục (0.4.0)

- Tự lưu vào IndexedDB khoảng 1 giây sau khi ngừng chỉnh; có kiểm tra định kỳ 15 giây và khi trang chuyển sang nền. Bản phục hồi chứa dự án, ảnh, âm thanh nhúng và thông số đang nhập hợp lệ.
- Sau khi tải lại trang, chọn bản trong khu vực Khôi phục và bấm **Khôi phục bản này**. Có thể mở lại danh sách bằng nút **Khôi phục**, chọn **Để sau** hoặc xóa một bản phục hồi.
- Khi có thay đổi, mở dự án/tạo mới cần xác nhận; đóng/tải lại trang có cảnh báo của trình duyệt nếu trang đã có tương tác. Hoàn tác/làm lại cũng đánh dấu cần lưu.
- Khôi phục không ghi đè tệp `.pcut` gốc. Sau khi khôi phục hãy **Lưu .pcut**. Bản phục hồi vẫn giữ sau khi yêu cầu tải `.pcut`, vì trang không xác nhận được người dùng đã lưu tệp xong.
- Lỗi hết dung lượng hoặc trình duyệt chặn lưu được hiển thị cạnh trạng thái tự lưu; bản tốt trước được giữ. Dữ liệu phụ thuộc trình duyệt và địa chỉ trang; xóa dữ liệu trang hoặc đóng chế độ riêng tư có thể xóa các bản tự lưu.
- Chrome/Edge hỗ trợ Web Locks sẽ không liệt kê bản đang được tab khác sử dụng. Các bản phục hồi cũ không tự động bị xóa; bạn có thể xóa từng bản trong danh sách.

Kiểm tra luồng phục hồi trong Chrome: `.venv\Scripts\python.exe tests\check_web_motion.py web_recovery_smoke.html`. Bộ chạy kiểm tra cần Node.js 22+; ứng dụng Web Lite không cần Node.js.
