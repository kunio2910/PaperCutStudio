# Kiểm tra bản 0.3.0 — âm thanh và khung dọc 9:16

Ngày 09/12/2026, trên Windows 11 64-bit, Python 3.12.10, PySide6 6.12.1.

41 kiểm tra tự động đạt (28 hồi quy, 4 kiểm tra mở rộng, 3 kiểm tra bố cục và 6 kiểm tra điều khiển lớp), gồm các kiểm tra cũ và kiểm tra audio/UX/hiệu ứng mới:

- Kết xuất ba mức 360 × 640, 720 × 1280, 1080 × 1920; lưu/mở dự án dọc giữ tỉ lệ và ảnh nhúng.
- MP4 dọc 360 × 640, 24 fps, 1.25 giây giải mã được đúng 30 khung hình.
- Đổi 16:9 → 9:16 → 16:9 giữ hình dạng từng lớp, ảnh, thông số chuyển động và các thay đổi vị trí; PNG riêng đặt đúng tâm khung mới.
- Dự án schema 1 vẫn mở với khung ngang, nhận diện ảnh mẫu để chuyển sang bố cục dọc.
- Khung xem trước và tọa độ chọn/kéo ánh xạ đúng canvas dọc 900 × 1600.
- Dropdown tỉ lệ, độ phân giải, thêm PNG, hoàn tác/làm lại đồng bộ với dữ liệu dự án.
- Nền cắt vừa khung (cover) giữ tỉ lệ ảnh nguồn.
- Nguồn âm thanh local và HTTP(S) được lưu trong `.pcut`, đọc thời lượng bằng FFmpeg và đồng bộ vào thời lượng cảnh.
- Lệnh ghép MP4 mẫu giữ thời lượng 1,25 giây và có track audio.
- Preview QtMultimedia, kiểu xoay vòng và trạng thái chỉ đọc ban đầu của các ô số inspector đã được kiểm tra.
- Cuộn chuột trên ô số bị khóa không làm đổi giá trị; kích thước lớp đang chỉnh được commit và lưu/mở lại đúng.
- Thời gian bắt đầu audio được lưu, preview trì hoãn phát và MP4 có tổng thời lượng gồm cả khoảng chờ.
- Wheel trên cả vỏ `QDoubleSpinBox` và ô nhập bên trong không đổi giá trị trước khi click; tab **Hiệu ứng** và preset hoạt động.
- Các trường độ sáng, nhấp nháy, tỏa sáng và xuất hiện mềm được validate, lưu/mở nguyên vẹn và làm thay đổi khung render.

Lệnh kiểm tra: `.venv\Scripts\python.exe -m unittest discover -s tests -v`. Không còn cảnh báo resource từ tiến trình FFmpeg.

Bố cục mới: xác nhận thứ tự bốn tab, Máy quay/Định dạng trong Camera, preset giáng xuống trong danh sách và hoàn tác được. Kiểm tra cửa sổ 1080 × 700 với panel 300 px và cửa sổ 1920 × 1080 với panel 420 px: mở mọi nhóm vẫn không tràn ngang, các widget nằm trong chiều rộng nội dung. Wheel trên ô số, line edit, combobox, preset, vùng trống và tiêu đề cuộn đúng vùng Hiệu ứng; dữ liệu dự án không đổi; Camera không bị cuộn theo, kể cả ở cuối trang. Camera vẫn chỉnh được khi không có lớp. Ảnh kiểm tra Qt: `effects-layout-new.png`, `camera-layout-new.png`.

Điều khiển lớp: click ổ khóa qua QTest, kéo canvas và sửa X/Y không dịch lớp đã khóa; sửa kích thước vẫn được, mở khóa dịch được; hoàn tác/làm lại đồng bộ icon. Cả sáu preset giữ đúng tên khi chuyển lớp và commit ô chưa đổi, chỉnh tay chuyển Tùy chỉnh và undo phục hồi. Lưu/mở giữ khóa và preset; tệp thiếu trường mới vẫn mở với mặc định. Click ẩn/hiện timeline mở rộng vùng xem, khôi phục chiều cao và giữ vị trí phát/undo. Ảnh Qt: `layer-controls-preview.png`, `timeline-hidden-preview.png`. EXE không được build lại.

Kiểm tra mở rộng: gửi sự kiện wheel qua `QApplication.sendEvent` tới spinbox, line edit, combobox, slider; click bằng `QTest` rồi gửi wheel tiếp vẫn giữ giá trị. Render tia sáng/hạt/sương/chuyển sắc/mặt nạ, kiểm tra tính lặp lại và lưu/mở; các chuyển động mới và lia máy quay; preset giáng xuống và reset. MP4 có hiệu ứng 640 × 360, 24 fps, 0,5 giây giải mã đủ 12 khung hình. Các kiểm tra dùng Qt offscreen, chưa kiểm tra thao tác tay trên bản EXE. Không build EXE trong lần cập nhật này; dùng `run.bat` để chạy mã nguồn mới.

Ảnh giao diện được chụp từ chính widget Qt offscreen với font Segoe UI trên Windows, không phải ảnh AI mô phỏng UI. Nền dọc là ảnh dẫn xuất bằng imagegen từ nền cũ, các lớp giấy khác dùng lại PNG; prompt trong `assets/README.md`.

Đã chạy chính EXE 0.2.0 với `--aspect 9:16 --render`: MP4 720 × 1280, 24 fps, 1 giây, giải mã được đúng 24 khung hình. Video mẫu dọc 1080 × 1920, 30 fps, 10 giây giải mã được đúng 300 khung hình.

Bản 0.3 ghép được âm thanh local hoặc HTTP(S). Dự án lưu mới dùng schema 2; bản 0.1 không mở được. EXE cũ được giữ riêng; cần build lại để có bản 0.3. Chưa thử máy Windows khác hoặc dự án giới hạn 3600 giây/150 lớp.

## Lịch sử kiểm tra bản 0.1.0

Ngày 09/12/2026, trên Windows 11 64-bit, Python 3.12.10, PySide6 6.12.1.

## Kiểm tra tự động

Lệnh: `python -m unittest discover -s tests -v`.

11 kiểm tra đạt:

- Dữ liệu mẫu có 7 lớp, các phần chuyển động có kênh alpha.
- Lưu/mở `.pcut` giữ nguyên thông số và ảnh nhúng, kể cả đường dẫn tiếng Việt.
- Từ chối số không hữu hạn và phiên bản dự án không được hỗ trợ.
- Cùng thời điểm cho cùng khung hình; thời điểm khác tạo hình khác khi có chuyển động.
- Tâm xoay ở gốc được giữ cố định trong chuyển động đung đưa.
- Chọn lớp theo thứ tự trước/sau và vùng alpha nhìn thấy.
- Xuất MP4 640 × 360, 24 fps, 1.25 giây, giải mã được đúng 30 khung hình.
- Hủy trước khi kết xuất giữ nguyên tệp đã tồn tại và không để tệp tạm.
- Các thao tác GUI đổi biên độ, hoàn tác/làm lại, nhân đôi/xóa, thay độ dài, đổi thứ tự và thêm ảnh riêng.
- Luồng xuất nền hoàn tất và báo tiến độ đủ khung hình.
- Hủy sau khi đã kết xuất khung hình giữ nguyên tệp cũ và dọn tệp tạm.

## Bản Windows đã đóng gói

PyInstaller tạo bản thư mục với Qt và FFmpeg đi kèm. Đã chạy chính EXE với `--render`, tạo MP4 640 × 360, 24 fps, 1 giây; giải mã được đúng 24 khung hình (295,336 byte).

Video demo: 1920 × 1080, 30 fps, 15 giây, giải mã được 450 khung hình.

Đã mở giao diện Windows từ mã nguồn, kiểm tra trực quan bố cục, cảnh mẫu, các điều khiển và phát xem trước. Sau đó điều chỉnh khoảng trống bảng chuyển động và đóng gói. Người dùng nhấn Escape để dừng điều khiển giao diện, nên không thực hiện tiếp thao tác kiểm tra GUI trên bản EXE. Việc xuất bằng chính EXE đã được kiểm tra riêng qua chế độ dòng lệnh.

## Chưa kiểm tra

Chưa thử trên máy Windows khác, bản Windows 10, video dài tối đa 3600 giây hoặc dự án 150 lớp. Chưa kiểm tra URL audio cần xác thực hoặc stream trực tiếp không có thời lượng cố định.
