# Paper Cut Studio cho Windows

Bản 0.3.0, ứng dụng dựng hoạt hình giấy chạy trực tiếp trên máy. Giao diện tiếng Việt, hỗ trợ khung ngang 16:9 và khung dọc 9:16; ảnh ngôi nhà giấy được cung cấp sẵn làm cảnh mẫu cho cả hai bố cục.

## Chạy bản Windows

Mở `run.bat`, hoặc `dist\0.3.0\Paper Cut Studio\Paper Cut Studio.exe`. Khi dùng bản ZIP Windows, mở `Paper Cut Studio.exe` ngay trong thư mục đã giải nén. Không cần Python, tài khoản hoặc API key. Giữ nguyên thư mục `_internal` cạnh tệp EXE. Có thể chép nguyên thư mục sang máy Windows 64-bit khác.

Đây là bản chạy trực tiếp trong thư mục (portable), chưa có trình cài đặt hoặc chữ ký số. Ứng dụng không gửi ảnh hay dự án lên mạng; Internet chỉ cần khi người dùng chọn âm thanh từ URL.

## Sử dụng

### Chuyển động và hiệu ứng mở rộng

- **Bay đường cong**: Điểm đầu ΔX/ΔY là khoảng cách so với vị trí lớp; Độ cong là độ nâng của cung bay. Chu kỳ là thời gian bay. Bỏ Lặp lại để bay đến vị trí rồi giữ nguyên.
- **Vào – dừng – ra**: chỉnh điểm đầu, điểm ra và thời gian dừng ở tab Thuộc tính. Mỗi chặng vào/ra dài bằng Chu kỳ.
- **Parallax**: biên độ được nhân với Chiều sâu (0–1); nền đặt thấp, tiền cảnh đặt cao.
- **Vỗ cánh trái/phải**: dùng hai lớp PNG cánh riêng, điểm xoay ở mép trong cánh. Không tự tách cánh từ ảnh nhân vật phẳng.
- **Máy quay**: bổ sung lia trái/phải/lên/xuống, mức phóng quy định khoảng dịch chuyển theo phần trăm khung.
- **Hiệu ứng**: tia sáng (cường độ, hướng, độ mở), bụi sáng (số hạt, kích thước, tốc độ; dùng Màu tỏa sáng), sương trôi, bóng đổ (hướng, độ lệch, mềm, đậm), hé lộ từ trên/trái/tâm, chuyển sắc giữa hai màu trong thời gian Chu kỳ. Đặt cường độ hoặc số hạt bằng 0 để tắt.
- **Thiên thần giáng xuống**: chọn lớp nhân vật, chọn preset này trong danh sách đầu tab **Hiệu ứng**, rồi bấm **Áp dụng**. Lớp này bay xuống, xuất hiện mềm, có ánh vàng và bụi sáng; các lớp có tên chứa `Cloud` hoặc `Mây` trôi theo hai hướng xen kẽ; máy quay lia xuống. Muốn mây tách hai bên cần hai lớp mây riêng. Có thể Ctrl+Z để hoàn tác toàn bộ preset.
- Panel bên phải có thứ tự **Chuyển động → Thuộc tính → Camera → Hiệu ứng**. Tab **Camera** chứa cả **Máy quay** và **Định dạng** (âm thanh, thời gian chờ, độ phân giải, fps), dùng được cả khi chưa có lớp ảnh.
- Tab **Hiệu ứng** giữ danh sách preset và **Đặt lại hiệu ứng** ở đầu; các nhóm **Độ sáng và nhấp nháy**, **Tỏa sáng**, **Tia sáng**, **Bụi sáng**, **Sương mù**, **Bóng đổ**, **Xuất hiện và chuyển sắc** mở/đóng bằng cách bấm tiêu đề. Nhãn nằm trên ô nhập để vừa panel hẹp. Wheel cuộn bên trong tab đang dùng, kể cả khi trỏ vào ô nhập hoặc danh sách chọn; không cuộn sang tab khác hay đổi thông số.
- Wheel trong panel chỉ cuộn panel, kể cả sau khi click ô; chỉnh số bằng gõ bàn phím hoặc nút mũi tên. Cơ chế bao phủ ô số, combobox và slider.
- **Khóa vị trí lớp**: bấm ổ khóa nhỏ bên phải mỗi lớp (mặc định xám/tối, khóa sáng vàng). Khi khóa vẫn chọn được lớp và chỉnh kích thước/hiệu ứng, nhưng không kéo được trên canvas hoặc sửa X/Y. Bấm lại để mở, hoặc dùng **Chỉnh sửa → Khóa vị trí lớp**, Ctrl+L. Khóa chỉ ngăn chỉnh vị trí thủ công; chuyển động đã thiết lập vẫn chạy khi phát/xuất. Trạng thái khóa được lưu trong `.pcut` và hỗ trợ hoàn tác.
- **Giữ preset theo lớp**: sau khi bấm **Áp dụng**, tên preset được giữ khi chuyển lớp, lưu/mở hoặc hoàn tác. Chỉnh thông số hiệu ứng thủ công sẽ chuyển lớp sang **Tùy chỉnh**; với preset giáng xuống, chỉnh đường bay/chuyển động cũng chuyển sang Tùy chỉnh. Chỉ click/xem ô mà không đổi giá trị sẽ giữ preset. Dự án cũ chưa lưu tên preset vẫn mở được, mặc định Tùy chỉnh.
- **Ẩn/hiện dòng thời gian**: nút trên thanh công cụ ẩn toàn bộ timeline để mở rộng vùng làm việc. Bấm lại để khôi phục chiều cao trước khi ẩn; vị trí phát và thông số dự án không thay đổi.

Các cập nhật này chạy từ mã nguồn bằng `run.bat` (ưu tiên `.venv`). Tệp EXE đã đóng gói trước đây chưa chứa các thay đổi này.

1. Phần mềm mở cảnh mẫu chuyển động: mây, cây, hai nhóm hoa và nền ngôi nhà.
   Chọn **9:16 · Dọc** ở phía trên vùng xem trước để đổi sang bố cục dọc, hoặc mở **Thư viện → Cảnh mẫu dọc 9:16**. Ngôi nhà, mây, cây và hoa được sắp xếp riêng cho khung dọc; các chỉnh sửa chuyển động được giữ lại khi đổi khung. Với ảnh PNG riêng, vị trí được chuyển theo tỉ lệ khung và giữ nguyên tỉ lệ ảnh, sau đó có thể kéo để sắp xếp lại.
2. Chọn lớp bên trái hoặc bấm lên hình trong cảnh. Kéo hình để di chuyển. Đổi thứ tự bằng kéo thả danh sách hoặc nút ↑ / ↓; lớp trên cùng nằm phía trước.
3. Tab **Chuyển động** có Đứng yên, Đung đưa, Trôi ngang, Nhấp nhô, Bật lên và Xoay vòng. Chỉnh biên độ, chu kỳ, tâm xoay và lặp lại. Xoay vòng thực hiện một vòng 360° trong mỗi chu kỳ; biên độ đung đưa tính bằng độ; biên độ trôi/nhấp nhô tính bằng pixel của cảnh 1600 × 900.
4. Tab **Thuộc tính** chỉnh tọa độ, kích thước, độ hiện, góc xoay, bóng giấy và thời gian xuất hiện. Chiều rộng/cao chỉnh độc lập; giữ cùng tỉ lệ nếu muốn hình không bị kéo dãn. Các ô số chỉ mở khóa khi click; lăn chuột khi chưa click không làm thay đổi thông số.
5. Tab **Hiệu ứng** có tăng/giảm độ sáng, nhấp nháy nhẹ/mạnh, thở ánh sáng, quét ánh sáng, tỏa sáng quanh lớp và xuất hiện mềm. Có sẵn preset **Thiên thần vàng**, **Ánh nến**, **Trăng dịu**, **Ánh sáng quét** và **Xuất hiện mềm**; màu, bán kính và cường độ halo có thể chỉnh riêng.
6. **Máy quay** cho phép tiến gần, lùi ra hoặc đứng yên. Chuyển động toàn cảnh có tăng/giảm tốc mềm.
7. Bấm phát hoặc Space để xem. Nếu đã chọn âm thanh, audio sẽ phát đồng bộ với preview; tua timeline sẽ tua cả audio. Bấm/kéo dòng thời gian để tua; cuộn để xem thêm lớp. Tắt **Lặp xem trước** để dừng cuối cảnh.
8. **Định dạng**: 0,1–3600 giây, 24 / 25 / 30 / 60 fps. Khung ngang: 640 × 360 / 1280 × 720 / 1920 × 1080. Khung dọc: 360 × 640 / 720 × 1280 / 1080 × 1920. Các lựa chọn độ phân giải tự đổi theo tỉ lệ.
9. Trong phần **Định dạng**, bấm **Chọn file…** để chọn MP3/WAV/M4A/AAC/FLAC/OGG/OPUS/WMA trên máy, hoặc **Nhập URL…** cho nguồn HTTP(S). Ô **Bắt đầu audio** đặt khoảng chờ trước khi phát âm thanh; video sẽ dài bằng thời gian chờ cộng thời lượng audio. Khi xuất, âm thanh được ghép vào MP4 bằng FFmpeg. URL cần có Internet lúc chọn và lúc xuất.
10. **Lưu dự án** tạo tệp `.pcut` chứa cả tỉ lệ khung, thông số, hiệu ứng, nguồn âm thanh và toàn bộ ảnh. Đường dẫn tệp âm thanh trên máy được lưu lại, nên nếu chuyển dự án sang máy khác cần chép cả tệp âm thanh hoặc chọn lại nguồn. Bản 0.3 vẫn mở dự án phiên bản 1 từ bản 0.1; khi lưu dùng định dạng dự án phiên bản 2. Phần mềm 0.1 không mở được dự án mới này.
11. **Xuất MP4** tạo H.264/yuv420p tương thích trình phát thông dụng. Kết xuất từng khung hình, sau đó ghép âm thanh nếu đã chọn; không phải ghi màn hình. Có tiến độ và nút hủy; tệp đang có chỉ được thay thế sau khi xuất xong.

Thêm PNG nền trong suốt bằng nút **Thêm ảnh PNG**, Ctrl+I hoặc kéo ảnh từ Explorer vào cửa sổ. JPEG/WebP/BMP cũng được hỗ trợ nhưng có thể chứa nền kín. Tối đa 150 lớp, mỗi ảnh tối đa 24 megapixel.

Phím tắt: Ctrl+N cảnh mẫu mới; Ctrl+O mở; Ctrl+S lưu; Ctrl+Shift+S lưu thành; Ctrl+Z hoàn tác; Ctrl+Y làm lại; Ctrl+D nhân đôi lớp; Ctrl+E xuất; F1 hướng dẫn.

## Phạm vi bản đầu

- Khung ngang 16:9 và khung dọc 9:16; có thể ghép một nguồn âm thanh local hoặc HTTP(S) vào MP4.
- Một cảnh nhiều lớp, chưa có ghép nhiều cảnh, thu âm hoặc chỉnh keyframe tự do. Các hình thoi trên track máy quay biểu thị hai đầu của chuyển động tự động.
- Ảnh mẫu gốc là ảnh phẳng. Bộ dữ liệu hoạt hình được tạo từ ảnh này bằng cách chuẩn bị nền và sheet giấy trong suốt riêng; không có tính năng tự tách mọi ảnh người dùng bằng AI.
- Bối cảnh, ngôi nhà, mặt trời và đồi nằm cùng một lớp nền. Cây, mây và nhóm hoa được điều khiển riêng. Hình minh họa thiết kế được giữ tại `assets/design-reference.png` để tham khảo.
- Thời gian kết xuất phụ thuộc CPU, độ phân giải, số lớp và thời lượng âm thanh; không tiêu hao hạn mức tạo video AI.

## Bản web Lite

Thư mục `web-lite` chứa bản chỉnh sửa chạy trực tiếp trên trình duyệt. Bản này hỗ trợ cảnh mẫu, thao tác lớp, chuyển động và hiệu ứng mở rộng, camera, định dạng xuất, preview lặp và xuất video theo codec trình duyệt hỗ trợ (MP4 hoặc WebM). File `.pcut` tạo từ web dùng chung schema phiên bản 2 với Desktop; ảnh và âm thanh tải lên được nhúng để có thể mở lại trên Desktop. Xem hướng dẫn tại `web-lite/README.md`.

## Mã nguồn

Yêu cầu Python 3.12+ 64-bit trên Windows. Thư viện được pin trong `requirements.txt`.

```powershell
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
.venv\Scripts\python.exe main.py
```

Hoặc mở `run.bat`. Nếu có bản EXE đã đóng gói, script ưu tiên chạy EXE.

```powershell
.venv\Scripts\python.exe main.py --render demo.mp4 --duration 10 --width 1280 --fps 30
.venv\Scripts\python.exe main.py --aspect 9:16 --render demo-doc.mp4 --duration 10 --width 1080 --fps 30
.venv\Scripts\python.exe main.py du-an.pcut --render video.mp4
.venv\Scripts\python.exe -m unittest discover -s tests -v
```

Đóng gói bằng `build.bat`, hoặc cài `requirements-build.txt` rồi chạy `python build_windows.py`. Bản build nằm trong `dist\0.3.0\Paper Cut Studio`, tách khỏi bản EXE 0.1 cũ. Dữ liệu mẫu và FFmpeg được đóng gói cùng bản Windows. Mã nguồn không gắn đường dẫn tuyệt đối của máy phát triển.

Các phần chính: `pcs/model.py` (dự án, ảnh nhúng và nguồn âm thanh), `pcs/render.py` (chuyển động, đọc thời lượng và ghép audio/xuất video), `pcs/widgets.py` (cảnh và timeline), `pcs/window.py` (giao diện), `main.py` (khởi chạy/CLI).

## Nguồn và giấy phép thư viện

Ảnh mẫu được tạo trong cuộc trò chuyện bằng imagegen; các lớp dẫn xuất giữ trong `assets`. Chỉ sử dụng các ảnh này và thư viện có sẵn, không có tài nguyên stock bên ngoài.

- Qt for Python / PySide6, Shiboken: LGPLv3/GPLv3/commercial; https://doc.qt.io/qtforpython-6/licenses.html
- imageio-ffmpeg: BSD-2-Clause; https://github.com/imageio/imageio-ffmpeg
- FFmpeg binary đi kèm imageio-ffmpeg: các thành phần GPL/LGPL theo cấu hình binary; https://ffmpeg.org/legal.html và https://github.com/imageio/imageio-binaries
- PyInstaller dùng khi build, không phải dịch vụ ngoài: GPLv2-or-later với ngoại lệ bootloader; https://pyinstaller.org/en/stable/license.html

Giữ các thông báo giấy phép trong thư mục phân phối khi chia sẻ bản EXE. Kiểm tra điều kiện giấy phép trước khi phân phối thương mại.
