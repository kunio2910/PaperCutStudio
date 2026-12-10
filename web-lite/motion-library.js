/* Motion data is generated from pcs.motion; pose evaluation works without a DOM. */
(() => {
  "use strict";
  const config = {"defaults":{"motion":"still","amplitude":2.0,"period":4.0,"phase":0.0,"loop":true,"anchor":"bottom","anchor_x":null,"anchor_y":null,"path_x":-300.0,"path_y":-200.0,"path_bend":120.0,"exit_x":300.0,"exit_y":0.0,"hold_time":2.0,"depth":0.5,"travel_x":240.0,"travel_y":300.0,"turn":18.0,"flutter":3.0,"damping":6.0,"motion_delay":0.0,"stagger_step":0.25},"presets":{"cloud_slow":{"name":"Mây trôi chậm","caption":"Trôi ngang · nhẹ","values":{"motion":"drift","amplitude":24.0,"period":40.0,"phase":0.0,"loop":true,"anchor":"center","anchor_x":null,"anchor_y":null,"path_x":-300.0,"path_y":-200.0,"path_bend":120.0,"exit_x":300.0,"exit_y":0.0,"hold_time":2.0,"depth":0.5,"travel_x":240.0,"travel_y":300.0,"turn":18.0,"flutter":3.0,"damping":6.0,"motion_delay":0.0,"stagger_step":0.25}},"flower_sway":{"name":"Hoa đung đưa","caption":"Gốc cố định · chậm","values":{"motion":"sway","amplitude":2.0,"period":4.8,"phase":0.0,"loop":true,"anchor":"bottom","anchor_x":null,"anchor_y":null,"path_x":-300.0,"path_y":-200.0,"path_bend":120.0,"exit_x":300.0,"exit_y":0.0,"hold_time":2.0,"depth":0.5,"travel_x":240.0,"travel_y":300.0,"turn":18.0,"flutter":3.0,"damping":6.0,"motion_delay":0.0,"stagger_step":0.25}},"leaf_sway":{"name":"Lá rung nhẹ","caption":"Đung đưa · nhẹ","values":{"motion":"sway","amplitude":0.8,"period":6.5,"phase":0.0,"loop":true,"anchor":"bottom","anchor_x":null,"anchor_y":null,"path_x":-300.0,"path_y":-200.0,"path_bend":120.0,"exit_x":300.0,"exit_y":0.0,"hold_time":2.0,"depth":0.5,"travel_x":240.0,"travel_y":300.0,"turn":18.0,"flutter":3.0,"damping":6.0,"motion_delay":0.0,"stagger_step":0.25}},"float_gentle":{"name":"Nhấp nhô","caption":"Lên xuống · nhẹ","values":{"motion":"float","amplitude":8.0,"period":5.5,"phase":0.0,"loop":true,"anchor":"center","anchor_x":null,"anchor_y":null,"path_x":-300.0,"path_y":-200.0,"path_bend":120.0,"exit_x":300.0,"exit_y":0.0,"hold_time":2.0,"depth":0.5,"travel_x":240.0,"travel_y":300.0,"turn":18.0,"flutter":3.0,"damping":6.0,"motion_delay":0.0,"stagger_step":0.25}},"curve_gentle":{"name":"Bay đường cong","caption":"Một cung mềm","values":{"motion":"curve","amplitude":180.0,"period":8.0,"phase":0.0,"loop":false,"anchor":"center","anchor_x":null,"anchor_y":null,"path_x":180.0,"path_y":-120.0,"path_bend":100.0,"exit_x":300.0,"exit_y":0.0,"hold_time":2.0,"depth":0.5,"travel_x":240.0,"travel_y":300.0,"turn":18.0,"flutter":3.0,"damping":6.0,"motion_delay":0.0,"stagger_step":0.25}},"leaf_fall":{"name":"Lá rơi","caption":"Rơi · lắc · xoay","values":{"motion":"leaf_fall","amplitude":35.0,"period":6.0,"phase":0.0,"loop":true,"anchor":"center","anchor_x":null,"anchor_y":null,"path_x":-300.0,"path_y":-200.0,"path_bend":120.0,"exit_x":300.0,"exit_y":0.0,"hold_time":2.0,"depth":0.5,"travel_x":240.0,"travel_y":350.0,"turn":25.0,"flutter":2.0,"damping":6.0,"motion_delay":0.0,"stagger_step":0.25}},"butterfly":{"name":"Bướm bay","caption":"Đường cong · nhịp cánh","values":{"motion":"butterfly","amplitude":24.0,"period":8.0,"phase":0.0,"loop":true,"anchor":"center","anchor_x":null,"anchor_y":null,"path_x":-300.0,"path_y":-200.0,"path_bend":120.0,"exit_x":300.0,"exit_y":0.0,"hold_time":2.0,"depth":0.5,"travel_x":320.0,"travel_y":-100.0,"turn":12.0,"flutter":12.0,"damping":6.0,"motion_delay":0.0,"stagger_step":0.25}},"spring":{"name":"Lò xo","caption":"Bật lên · ổn định","values":{"motion":"spring","amplitude":20.0,"period":2.0,"phase":0.0,"loop":false,"anchor":"center","anchor_x":null,"anchor_y":null,"path_x":-300.0,"path_y":-200.0,"path_bend":120.0,"exit_x":300.0,"exit_y":0.0,"hold_time":2.0,"depth":0.5,"travel_x":240.0,"travel_y":300.0,"turn":18.0,"flutter":3.0,"damping":6.0,"motion_delay":0.0,"stagger_step":0.25}},"pendulum":{"name":"Con lắc","caption":"Treo từ điểm trên","values":{"motion":"pendulum","amplitude":18.0,"period":3.0,"phase":0.0,"loop":true,"anchor":"top","anchor_x":null,"anchor_y":null,"path_x":-300.0,"path_y":-200.0,"path_bend":120.0,"exit_x":300.0,"exit_y":0.0,"hold_time":2.0,"depth":0.5,"travel_x":240.0,"travel_y":300.0,"turn":18.0,"flutter":3.0,"damping":6.0,"motion_delay":0.0,"stagger_step":0.25}},"orbit":{"name":"Quỹ đạo elip","caption":"Bay quanh một tâm","values":{"motion":"orbit","amplitude":120.0,"period":6.0,"phase":0.0,"loop":true,"anchor":"center","anchor_x":null,"anchor_y":null,"path_x":-300.0,"path_y":-200.0,"path_bend":120.0,"exit_x":300.0,"exit_y":0.0,"hold_time":2.0,"depth":0.5,"travel_x":240.0,"travel_y":65.0,"turn":18.0,"flutter":3.0,"damping":6.0,"motion_delay":0.0,"stagger_step":0.25}},"shake":{"name":"Rung nhẹ","caption":"Rung · nghiêng","values":{"motion":"shake","amplitude":5.0,"period":1.0,"phase":0.0,"loop":true,"anchor":"center","anchor_x":null,"anchor_y":null,"path_x":-300.0,"path_y":-200.0,"path_bend":120.0,"exit_x":300.0,"exit_y":0.0,"hold_time":2.0,"depth":0.5,"travel_x":240.0,"travel_y":300.0,"turn":2.0,"flutter":8.0,"damping":6.0,"motion_delay":0.0,"stagger_step":0.25}},"walk":{"name":"Bước đi giấy","caption":"Tiến · nhún · nghiêng","values":{"motion":"walk","amplitude":9.0,"period":5.0,"phase":0.0,"loop":false,"anchor":"bottom","anchor_x":null,"anchor_y":null,"path_x":-300.0,"path_y":-200.0,"path_bend":120.0,"exit_x":300.0,"exit_y":0.0,"hold_time":2.0,"depth":0.5,"travel_x":280.0,"travel_y":300.0,"turn":5.0,"flutter":8.0,"damping":6.0,"motion_delay":0.0,"stagger_step":0.25}},"stagger":{"name":"Xuất hiện nối tiếp","caption":"Hiện dần theo nhịp","values":{"motion":"stagger","amplitude":30.0,"period":0.8,"phase":0.0,"loop":false,"anchor":"center","anchor_x":null,"anchor_y":null,"path_x":-300.0,"path_y":-200.0,"path_bend":120.0,"exit_x":300.0,"exit_y":0.0,"hold_time":2.0,"depth":0.5,"travel_x":240.0,"travel_y":300.0,"turn":18.0,"flutter":3.0,"damping":6.0,"motion_delay":0.0,"stagger_step":0.25}}},"options":[["Đứng yên","still"],["Đung đưa","sway"],["Trôi ngang","drift"],["Nhấp nhô","float"],["Bật lên","pop"],["Xoay vòng","spin"],["Bay đường cong","curve"],["Vào – dừng – ra","enter_exit"],["Parallax","parallax"],["Vỗ cánh trái","wing_left"],["Vỗ cánh phải","wing_right"],["Lá rơi","leaf_fall"],["Bướm bay","butterfly"],["Lò xo","spring"],["Con lắc","pendulum"],["Quỹ đạo elip","orbit"],["Rung nhẹ","shake"],["Bước đi giấy","walk"],["Xuất hiện nối tiếp","stagger"]],"parameters":{"travel_x":["Quãng đường X",-3200,3200,10," px"],"travel_y":["Quãng đường Y / bán kính Y",-3200,3200,10," px"],"turn":["Góc lắc",0,180,1,"°"],"flutter":["Số nhịp / chu kỳ",0.1,30,0.5,""],"damping":["Độ giảm chấn",0.1,20,0.5,""],"motion_delay":["Trễ xuất hiện",0,3600,0.1," s"],"stagger_step":["Khoảng cách giữa các lớp",0.01,60,0.05," s"],"phase":["Pha ban đầu",-1000,1000,0.1," rad"]}};
  function extraPose(layer, time) {
    const local = Math.max(0, time - layer.start);
    const raw = local / layer.period;
    let u = layer.loop ? raw % 1 : Math.min(1, raw);
    const wave = Math.PI * 2 * u + layer.phase;
    const beat = Math.PI * 2 * layer.flutter * u;
    let dx = 0, dy = 0, angle = 0, sx = 1, sy = 1, opacity = 1;
    switch (layer.motion) {
      case "leaf_fall":
        dx = layer.amplitude * Math.sin(beat + layer.phase);
        dy = layer.travel_y * u;
        angle = layer.turn * Math.sin(beat + layer.phase + .4);
        break;
      case "butterfly":
        dx = layer.travel_x * u;
        dy = layer.travel_y * u - layer.amplitude * Math.sin(Math.PI * u);
        angle = layer.turn * Math.sin(wave);
        sx = .7 + .3 * Math.cos(beat) ** 2;
        break;
      case "spring": {
        const envelope = Math.exp(-layer.damping * u) * (1 - u) ** 2;
        sx = sy = Math.max(.01, 1 - envelope * Math.cos(beat) + layer.amplitude / 100 * envelope * Math.sin(beat));
        break;
      }
      case "pendulum": angle = layer.amplitude * Math.sin(wave); break;
      case "orbit": dx = layer.amplitude * Math.cos(wave); dy = layer.travel_y * Math.sin(wave); break;
      case "shake":
        dx = layer.amplitude * Math.sin(beat + layer.phase);
        dy = layer.amplitude * .4 * Math.sin(beat * 2 + layer.phase);
        angle = layer.turn * Math.sin(beat + layer.phase);
        break;
      case "walk": {
        dx = layer.travel_x * u;
        const weight = layer.loop ? 1 : Math.min(1, (1 - u) * 8);
        dy = -layer.amplitude * Math.abs(Math.sin(beat)) * weight;
        angle = layer.turn * Math.sin(beat) * weight;
        break;
      }
      case "stagger": {
        const delayed = local - layer.motion_delay;
        u = Math.max(0, delayed) / layer.period;
        u = layer.loop ? u % 1 : Math.min(1, u);
        const eased = u * u * (3 - 2 * u);
        dy = layer.amplitude * (1 - eased);
        sx = sy = .85 + .15 * eased;
        opacity = delayed >= 0 ? eased : 0;
        break;
      }
    }
    return [dx, dy, angle, sx, sy, opacity];
  }
  function values(layer) {
    return Object.fromEntries(Object.keys(config.defaults).map(key => [key, layer[key]]));
  }
  function validValues(data) {
    if (!data || typeof data !== "object" || Object.keys(data).length !== Object.keys(config.defaults).length ||
        !Object.keys(config.defaults).every(k => Object.hasOwn(data, k))) return false;
    if (!config.options.some(([, value]) => value === data.motion) || typeof data.loop !== "boolean" ||
        !["top", "center", "bottom", "custom"].includes(data.anchor)) return false;
    const limits = { amplitude: [0, 500], period: [.1, 3600], depth: [0, 1],
      path_x: [-6400, 6400], path_y: [-6400, 6400], path_bend: [-3200, 3200],
      exit_x: [-6400, 6400], exit_y: [-6400, 6400], hold_time: [0, 3600] };
    Object.entries(config.parameters).forEach(([key, spec]) => { limits[key] = spec.slice(1, 3); });
    if (!Object.entries(limits).every(([k, [low, high]]) => typeof data[k] === "number" && Number.isFinite(data[k]) && data[k] >= low && data[k] <= high)) return false;
    if ((data.anchor_x === null) !== (data.anchor_y === null) || (data.anchor === "custom" && data.anchor_x === null)) return false;
    return data.anchor_x === null || [data.anchor_x, data.anchor_y].every(v => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100);
  }
  globalThis.PCSMotion = { ...config, extraPose, values, validValues };
})();
