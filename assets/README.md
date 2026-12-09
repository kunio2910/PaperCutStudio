# Dữ liệu mẫu

- `original.png`: ảnh ngôi nhà paper cut gốc, tạo bằng công cụ imagegen trong cuộc trò chuyện.
- `design-reference.png`: giao diện mẫu người dùng đã duyệt.
- `background.png`: nền dẫn xuất giữ ngôi nhà, mặt trời, đồi và đường; bỏ mây, cây và hoa tiền cảnh để các lớp hoạt hình không bị lặp hình.
- `cutouts.png`: sheet PNG alpha chứa ba cụm mây, cây và các nhóm hoa/lá, giữ bố cục gốc. `pcs/model.py` chọn các vùng của sheet làm lớp chuyển động.
- `background-portrait.png`: nền dẫn xuất bố cục 9:16, chuẩn bị từ `background.png` bằng công cụ imagegen. Các lớp mây, cây và hoa dùng lại sheet giấy và đặt theo bố cục dọc.

Các ảnh dẫn xuất là minh họa phục vụ bản mẫu, không phải phép tách lớp chính xác từng pixel của ảnh gốc.

## Prompt dùng cho nền dọc (imagegen tích hợp)

Use case: precise-object-edit. This is a BACKGROUND PLATE for the portrait version of an existing paper-cut animation. Recompose/extend the supplied image into a true tall 9:16 portrait image, ideally 1080x1920. Preserve the same single cottage with its cream textured paper walls, orange scalloped roof, brown arched door, chimney, three glowing-yellow paper windows and flower boxes, the same layered green and ochre paper hills, warm sun and winding cream paper path. The cottage must be fully visible and sit around the lower middle, occupying about 65% of the portrait canvas width and about 30% of its height, with generous open textured warm paper sky in the top quarter and winding foreground path below. Preserve the original tactile paper fibers, cut edges, shallow shadows and warm amber/terracotta/sage palette. All scenery fills the frame to the edges. Do not add clouds, trees, upright plants or foreground daisies: these will be separate moving layers in the app. No text, no labels, no border. This is the same scene adapted to a tall composition, not a new visual style.

## Prompt dùng cho nền

Edit the reference image for animation: make a CLEAN BACKGROUND PLATE in exactly the same landscape 16:9 composition. Remove all three clouds from the sky, remove the entire large tree on the left (trunk canopy leaves), and remove all the foreground flowers and foreground upright orange leaf stems on both sides. Seamlessly fill only those removed areas with matching textured paper sky and textured rolling hills/green foreground. Keep the house, roof, windows, door, bushes near house, sun, hills, and winding path identical in position shape and color. Keep original warm handmade paper texture, no new objects, no text. Full opaque rectangular background, not transparent.

## Prompt dùng cho lớp PNG

Create animation cutouts from the reference image. Retain ONLY the three paper clouds across the top, the entire large tree on the left including its trunk and canopy, and the foreground white daisies plus upright orange leaf stems at bottom left and bottom right. EVERYTHING ELSE must be genuinely transparent alpha: remove house sun sky hills path grass and backdrop. Keep retained pieces in EXACTLY the same positions, sizes and proportions on a full 16:9 canvas as the reference, with generous transparent spacing; do not rearrange them. Include entire tree trunk and entire flower stems down to image bottom. Preserve matte handmade paper fibers warm colors and natural cut edges. No new parts, no labels, no added background or checkerboard. The resulting transparent sheet will be cropped into regions at runtime. IMPORTANT sky cloud objects occupy top fifth, tree sits below them at left, flower/leaf pieces occupy bottom third and corners. Keep these groups separate. Output transparent PNG.
