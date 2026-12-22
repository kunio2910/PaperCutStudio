(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const canvas = $("previewCanvas");
  const audioPlayer = $("audioPlayer");
  const motionOptions = [
    ["ƒê·ª©ng y√™n", "still"], ["ƒêung ƒë∆∞a", "sway"], ["Tr√¥i ngang", "drift"],
    ["Nh·∫•p nh√¥", "float"], ["B·∫≠t l√™n", "pop"], ["Xoay v√≤ng", "spin"],
    ["Bay ƒë∆∞·ªùng cong", "curve"], ["V√†o ‚Äì d·ª´ng ‚Äì ra", "enter_exit"],
    ["Parallax", "parallax"], ["V·ªó c√°nh tr√°i", "wing_left"], ["V·ªó c√°nh ph·∫£i", "wing_right"],
  ];
  const motionDefaults = {
    motion: "still", amplitude: 2, period: 4, phase: 0, loop: true, anchor: "bottom",
    path_x: -300, path_y: -200, path_bend: 120, exit_x: 300, exit_y: 0, hold_time: 2, depth: .5,
  };
  const effectDefaults = {
    brightness: 0, flicker: "off", flicker_intensity: 0, flicker_speed: 1,
    glow_enabled: false, glow_color: "#ffd76a", glow_radius: 18, glow_strength: 0,
    appearance: "none", appearance_duration: 0, shadow: false,
    shadow_angle: 55, shadow_distance: 7, shadow_blur: 0, shadow_opacity: .28,
    rays: 0, rays_angle: 70, rays_width: 45, particles: 0, particle_size: 3, particle_speed: 12,
    fog: 0, color_shift: 0, color_from: "#304f99", color_to: "#ffd76a",
  };
  const baseLayer = (name = "L·ªõp gi·∫•y") => ({
    name, image: "", id: crypto.randomUUID ? crypto.randomUUID().replaceAll("-", "") : `${Date.now()}${Math.random()}`,
    x: 800, y: 450, width: 400, height: 300, rotation: 0, opacity: 1, visible: true,
    ...motionDefaults, template_slot: "", fit: "stretch", start: 0, end: 30,
    ...effectDefaults,
    position_locked: false, effect_preset: "custom",
  });
  const newProject = (aspect = "16:9") => ({
    format: "paper-cut-studio", version: 2, title: "D·ª± √°n gi·∫•y Lite", duration: 30,
    audio_source: "", audio_data: "", audio_mime: "", audio_duration: 0, audio_start: 0,
    fps: 30, output_width: aspect === "9:16" ? 1080 : 1920, zoom: 6, camera: "in",
    aspect_ratio: aspect, layers: [],
  });

  const state = {
    project: newProject(), selectedId: "", time: 0, playing: false, dirty: false,
    timelineVisible: true, drag: null, stage: null, imageCache: new Map(),
    undo: [], redo: [], audioUrl: "", lastFrame: 0, loopPreview: true,
    layerDragId: "", exporting: false, exportRecorder: null,
  };

  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function clamp(value, min, max) { return Math.min(max, Math.max(min, Number(value) || 0)); }
  function selectedLayer() { return state.project.layers.find((layer) => layer.id === state.selectedId) || null; }
  function setStatus(text, toast = false) {
    $("statusText").textContent = text;
    $("statusText").title = text;
    if (toast) showToast(text);
  }
  let toastTimer = 0;
  function showToast(text) {
    const element = $("toast");
    element.textContent = text;
    element.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.classList.remove("visible"), 3200);
  }
  function checkpoint() {
    state.undo.push(clone(state.project));
    if (state.undo.length > 40) state.undo.shift();
    state.redo = [];
  }
  function changed(message = "ƒê√£ c·∫≠p nh·∫≠t") {
    state.dirty = true;
    renderAll();
    setStatus(`${message} ¬∑ ch∆∞a l∆∞u`, true);
  }
  function layerImageSource(layer) {
    if (!layer.image) return "";
    return layer.image.startsWith("data:") ? layer.image : `data:image/png;base64,${layer.image}`;
  }
  function rememberImage(layer) {
    const source = layerImageSource(layer);
    if (!source || state.imageCache.has(source)) return;
    const image = new Image();
    image.onload = () => { state.imageCache.set(source, image); renderCanvas(); };
    image.onerror = () => setStatus(`Kh√¥ng ƒë·ªçc ƒë∆∞·ª£c ·∫£nh c·ªßa l·ªõp ‚Äú${layer.name}‚Äù`, true);
    image.src = source;
    state.imageCache.set(source, image);
  }
  function formatTime(value) {
    const seconds = Math.max(0, Math.round(value));
    return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  }
  function safeFilename(title, fallback) {
    return String(title || fallback).replace(/[<>:"\/\\|?*\x00-\x1f]/g, "-").trim().replace(/\s+/g, "-").replace(/-+/g, "-").slice(0, 120) || fallback;
  }
  function canvasSize() {
    return state.project.aspect_ratio === "9:16" ? { width: 900, height: 1600 } : { width: 1600, height: 900 };
  }
  function outputHeight() {
    const size = canvasSize();
    return Math.round(state.project.output_width * size.height / size.width);
  }
  function fitStage(width, height) {
    const size = canvasSize();
    const scale = Math.min((width - 28) / size.width, (height - 28) / size.height);
    const stageWidth = Math.max(1, size.width * scale);
    const stageHeight = Math.max(1, size.height * scale);
    return { x: (width - stageWidth) / 2, y: (height - stageHeight) / 2, width: stageWidth, height: stageHeight, scale };
  }
  function motionVisual(layer, time) {
    const size = canvasSize();
    const progress = clamp(time / Math.max(.1, state.project.duration), 0, 1);
    const eased = progress * progress * (3 - 2 * progress);
    const camera = 1 + Number(state.project.zoom || 0) / 100 * (state.project.camera === "in" ? eased : state.project.camera === "out" ? 1 - eased : 0);
    const local = Math.max(0, time - layer.start);
    const period = Math.max(.1, Number(layer.period) || 4);
    let cycle = local / period;
    if (!layer.loop) cycle = Math.min(1, cycle);
    const wave = Math.sin(cycle * Math.PI * 2 + Number(layer.phase || 0));
    let dx = 0; let dy = 0; let angle = 0; let scale = 1;
    const amplitude = Number(layer.amplitude || 0);
    if (layer.motion === "sway") angle = amplitude * wave;
    if (layer.motion === "drift") dx = amplitude * wave;
    if (layer.motion === "float") dy = amplitude * wave;
    if (layer.motion === "pop") {
      const popTime = layer.loop ? local % period : local;
      const fraction = Math.min(1, popTime / Math.min(period, 2));
      scale = .01 + .99 * (1 - (1 - fraction) ** 3);
    }
    if (layer.motion === "spin") angle = 360 * cycle + Number(layer.phase || 0) * 180 / Math.PI;
    if (layer.motion === "curve") {
      let u = Math.min(1, local / period);
      if (layer.loop) u = (1 - Math.cos(2 * Math.PI * cycle)) / 2;
      u = u * u * (3 - 2 * u);
      dx = Number(layer.path_x || 0) * (1 - u);
      dy = Number(layer.path_y || 0) * (1 - u) - 4 * Number(layer.path_bend || 0) * u * (1 - u);
    }
    if (layer.motion === "enter_exit") {
      const span = 2 * period + Number(layer.hold_time || 0);
      const localCycle = layer.loop ? local % span : local;
      if (localCycle < period) {
        let u = localCycle / period; u = u * u * (3 - 2 * u);
        dx = Number(layer.path_x || 0) * (1 - u); dy = Number(layer.path_y || 0) * (1 - u);
      } else if (localCycle > period + Number(layer.hold_time || 0)) {
        let u = Math.min(1, (localCycle - period - Number(layer.hold_time || 0)) / period); u = u * u * (3 - 2 * u);
        dx = Number(layer.exit_x || 0) * u; dy = Number(layer.exit_y || 0) * u;
      }
    }
    if (layer.motion === "parallax") dx = amplitude * wave * Number(layer.depth || 0);
    if (layer.motion === "wing_left") angle = amplitude * wave;
    if (layer.motion === "wing_right") angle = -amplitude * wave;
    const x = layer.x + dx + (layer.x - size.width / 2) * (camera - 1) * Number(layer.depth || 0) * .12;
    const y = layer.y + dy + (layer.y - size.height / 2) * (camera - 1) * Number(layer.depth || 0) * .12;
    let opacity = layer.opacity;
    if (layer.appearance !== "none" && layer.appearance_duration > 0) {
      const u = clamp(local / layer.appearance_duration, 0, 1);
      opacity *= u * u * (3 - 2 * u);
    }
    return { x, y, rotation: layer.rotation + angle, scale, opacity, camera, eased };
  }
  function applyLayerTransform(context, layer, visual) {
    const pivot = layer.anchor === "bottom" ? layer.height / 2 : layer.anchor === "top" ? -layer.height / 2 : 0;
    const wingPivot = layer.motion === "wing_left" ? layer.width / 2 : layer.motion === "wing_right" ? -layer.width / 2 : 0;
    context.translate(visual.x, visual.y);
    context.translate(0, pivot);
    context.translate(wingPivot, 0);
    context.rotate(visual.rotation * Math.PI / 180);
    context.translate(-wingPivot, 0);
    context.scale(visual.scale, visual.scale);
    context.translate(0, -pivot);
  }
  function effectValues(layer, time) {
    let brightness = Number(layer.brightness || 0);
    let glow = Number(layer.glow_strength || 0);
    if (layer.flicker !== "off") {
      const localTime = Math.max(0, time - layer.start);
      const phase = localTime * Math.max(.1, Number(layer.flicker_speed || 1)) * Math.PI * 2 + Number(layer.phase || 0);
      const pulse = Math.sin(phase) * Number(layer.flicker_intensity || 0) / 2;
      brightness += pulse;
      if (layer.flicker === "strong") brightness += Math.sin(phase * 3 + .4) * Number(layer.flicker_intensity || 0) * .16;
      if (layer.flicker === "breath") glow *= .55 + .45 * (Math.sin(phase) + 1) / 2;
      if (layer.flicker === "sweep") glow *= .35 + .65 * (Math.sin(phase) + 1) / 2;
    }
    return { brightness: clamp(brightness, -100, 100), glow: clamp(glow, 0, 1) };
  }
  function hexToRgba(hex, alpha) {
    const safe = /^#[0-9a-f]{6}$/i.test(hex || "") ? hex : "#ffd76a";
    const number = parseInt(safe.slice(1), 16);
    return `rgba(${number >> 16},${number >> 8 & 255},${number & 255},${alpha})`;
  }
  function hueOf(hex) {
    const value = /^#[0-9a-f]{6}$/i.test(hex || "") ? hex.slice(1) : "304f99";
    const r = parseInt(value.slice(0, 2), 16) / 255; const g = parseInt(value.slice(2, 4), 16) / 255; const b = parseInt(value.slice(4, 6), 16) / 255;
    const max = Math.max(r, g, b); const min = Math.min(r, g, b); const delta = max - min;
    if (!delta) return 0;
    let hue = max === r ? (g - b) / delta % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
    hue *= 60; return hue < 0 ? hue + 360 : hue;
  }
  function drawPlaceholder(context, layer) {
    context.fillStyle = "rgba(255,250,230,.75)";
    context.strokeStyle = "rgba(89,106,72,.6)";
    context.lineWidth = 3;
    context.fillRect(-layer.width / 2, -layer.height / 2, layer.width, layer.height);
    context.strokeRect(-layer.width / 2, -layer.height / 2, layer.width, layer.height);
    context.fillStyle = "#586b4d";
    context.font = "24px Segoe UI";
    context.textAlign = "center";
    context.fillText(layer.name.slice(0, 22), 0, 8);
  }
  function drawEffects(context, layer, time) {
    const strength = clamp(Number(layer.rays || 0), 0, 100) / 100;
    if (strength) {
      const spread = clamp(Number(layer.rays_width || 45), 1, 160) * Math.PI / 180;
      const center = Number(layer.rays_angle ?? 70) * Math.PI / 180;
      const radius = Math.max(layer.width, layer.height) * 1.8;
      const count = Math.max(3, Math.round(4 + strength * 12));
      context.save(); context.globalAlpha = strength * .2; context.fillStyle = layer.glow_color || "#ffd76a";
      for (let index = 0; index < count; index += 1) {
        const angle = center - spread / 2 + spread * index / Math.max(1, count - 1);
        context.beginPath(); context.moveTo(0, 0);
        context.lineTo(Math.cos(angle - spread / count * .3) * radius, Math.sin(angle - spread / count * .3) * radius);
        context.lineTo(Math.cos(angle + spread / count * .3) * radius, Math.sin(angle + spread / count * .3) * radius);
        context.closePath(); context.fill();
      }
      context.restore();
    }
    const fog = clamp(Number(layer.fog || 0), 0, 100) / 100;
    if (fog) {
      const drift = time * Math.max(0, Number(layer.particle_speed ?? 12)) * .35;
      context.save(); context.globalAlpha = fog * .24; context.filter = `blur(${Math.max(2, fog * 26)}px)`; context.fillStyle = "#d9e7e6";
      for (let index = 0; index < 3; index += 1) {
        const x = ((drift + index * layer.width / 2) % (layer.width * 1.8)) - layer.width * .9;
        context.beginPath(); context.ellipse(x, (index - 1) * layer.height * .18, layer.width * .55, Math.max(4, layer.height * .18), 0, 0, Math.PI * 2); context.fill();
      }
      context.restore();
    }
    const particles = Math.round(clamp(Number(layer.particles || 0), 0, 200));
    if (particles) {
      const speed = Number(layer.particle_speed || 12); const size = Math.max(.5, Number(layer.particle_size || 3));
      const radius = Math.max(layer.width, layer.height) * .72;
      context.save(); context.fillStyle = layer.glow_color || "#ffd76a";
      for (let index = 0; index < particles; index += 1) {
        const angle = index * 2.399963 + time * speed * .025;
        const orbit = radius * (.42 + ((index * 37) % 61) / 100);
        const pulse = .35 + .65 * (Math.sin(time * 2 + index * 1.7) + 1) / 2;
        context.globalAlpha = clamp(pulse * .72, 0, .8);
        context.beginPath(); context.arc(Math.cos(angle) * orbit, Math.sin(angle) * orbit, size * (.65 + pulse * .5), 0, Math.PI * 2); context.fill();
      }
      context.restore();
    }
  }
  function renderCanvas(target = canvas, time = state.time, showSÛŒ6∂âûÀk∫wµÁYZY⁄àååÕHKôöYùãMKKòŸ[ù\àãåKàóKà»ìpËûH8n®⁄Hã»àçÃNà⁄YàåÃZY⁄àååÕHKôöYùãåLòŸ[ù\àãåKàóKà»êËûHã»àåMKNàååMK⁄YàåÃãZY⁄àçLHKú›ÿ^Hãéãòõ›€HãçùôYHóKà»íÿHxn‡[à¯n®€ö∞ËZHã»àNàçåçK⁄YàåÃÀZY⁄àåÕÕHKú›ÿ^Hããòõ›€HãKôõ›Ÿ\ã[YùóKà»íÿHxn‡[à¯n®€ö8n®⁄Hã»àçÕNàçNK⁄YàåçãZY⁄àçHKú›ÿ^Hããéòõ›€HãKàãKàN¬à€€ú›^Y\ú»Hﬁ»ããòò\ŸS^Y\äê∏n‰ZH¯n®€ö0≠»ôÌHö0Ë∞Ë1$xn‰⁄HäK[XYŸNàòX⁄Ÿ‹õ›[ôà⁄Y»ãNàZY⁄»ã⁄YZY⁄\à[\]W‹€›àòòX⁄Ÿ‹õ›[ôãö]àò€›ô\àã[ôàõ⁄ôX›ô\ò][€àWN¬àõ‹à
][ô^H»[ô^ôY⁄[€úÀõ[ô›»[ô^
œHJH¬à€€ú›€ò[YKôX›[›[€ã[\]YK\ö[Ÿ[ò⁄‹ã\X\⁄◊HHôY⁄[€ú÷⁄[ô^N¬à€€ú›[XYŸHH]ÿZ]‹õ‹\‹Ÿ]
]\ÀôX›X\⁄ N¬à^Y\úÀú\⁄
»ããòò\ŸS^Y\äò[YJK[XYŸKà
ôX›û
»ôX›ù⁄Y»äH
àMåNà
ôX›ûH
»ôX›öZY⁄»äH
àL⁄YàôX›ù⁄Y
àMåZY⁄àôX›öZY⁄
àL[›[€ã[\]YK\ö[Ÿ[ò⁄‹ã\\ŸNà[ô^
àåçÀ[\]W‹€›àYXŸKI⁄[ô^X[ôàõ⁄ôX›ô\ò][€àJN¬àBàYà
\‹X›OOHéNåMàäH¬à€€ú›XŸ[Y[ù»H÷ÃMÃMLçÃKÕååÃçKççWKÕÃMKLLçåKÃLÕKLKçÃKÃMåMLçÃKÕÕMKMçÕóWN¬à^Y\ú÷ÃKûHL»^Y\ú÷ÃKûHH»^Y\ú÷ÃKù⁄YHL»^Y\ú÷ÃKöZY⁄HMå¬àXŸ[Y[ùÀôõ‹ëXX⁄

ﬁKÿÿ[WK[ô^
HOà»€€ú›^Y\àH^Y\ú÷⁄[ô^
»WN»^Y\ãûH»^Y\ãûHHN»^Y\ãù⁄Y
èHÿÿ[N»^Y\ãöZY⁄
èHÿÿ[N»JN¬àBàõ⁄ôX›õ^Y\ú»H^Y\úŒ»ô]\õàõ⁄ôX›¬àBàù[ò›[€à›ô‘ô—]J⁄YZY⁄õŸJH¬à€€ú›X\ö›\H›ô»[úœHöãÀ›››ÀùÃÀõ‹ôÀÃå‹›ô»à⁄YHâ›⁄YHàZY⁄Hâ⁄ZY⁄HàöY]–õﬁHå	›⁄YH	⁄ZY⁄HèâÿõŸ_O‹›ôœò¬àô]\õàô]»õ€Z\ŸJ
ô\€€ôKôZôX›
HOà¬à€€ú›[XYŸHHô]»[XYŸJ
N¬à[XYŸKõ€õÿYH

HOà¬àûH»€€ú››\ôòXŸHHÿ›[Y[ùò‹ôX]Q[[Y[ù
òÿ[ùò\»äN»›\ôòXŸKù⁄YH⁄Y»›\ôòXŸKöZY⁄HZY⁄»›\ôòXŸKôŸ]€€ù^
åôäKôò]“[XYŸJ[XYŸK⁄YZY⁄
N»ô\€€ôJò\ŸMçúõ€Q]U\õ
›\ôòXŸKù—]UTì
ö[XYŸK‹ô»äJJN»Bàÿ]⁄
\úõ‹äH»ôZôX›
\úõ‹äN»BàN¬à[XYŸKõ€ô\úõ‹àH

HOàôZôX›
ô]»\úõ‹äí⁄0Ìô»8n‡»8n®[»8n®€ö⁄»¯n®€öxn™›KàäJN¬à[XYŸKú‹ò»H]Nö[XYŸK‹›ô ﬁ[ÿ⁄\úŸ]]]ãN	Ÿ[ò€ŸUTíP€€\€ô[ù
X\ö›\
_X¬àJN¬àBà\ﬁ[ò»ù[ò›[€à‹ôX]Tÿ[\Tõ⁄ôX›
\‹X›HåMééHäH¬àûH»ô]\õà]ÿZ]‹ôX]Q\⁄›‹ÿ[\Tõ⁄ôX›
\‹X›
N»Hÿ]⁄
 H» àÿÿ[ö[H[ŸHX^Hõÿ⁄»ô]⁄»ŸY\HŸ[ãX€€ùZ[ôYò[òX⁄Àà
ã»Bà€€ú›⁄^ôHH\‹X›OOHéNåMàà»»⁄YàLZY⁄àMåHà»⁄YàMåZY⁄àLN¬à€€ú›‹ö^õ€àH\‹X›OOHéNåMàà»LLàå¬à€€ú›òX⁄Ÿ‹õ›[ôH]ÿZ]›ô‘ô—]J⁄^ôKù⁄Y⁄^ôKöZY⁄Yúœè[ôX\ë‹òYY[ùYHú⁄ﬁHàèHåàLèHåHèè›‹›‹X€€‹èHàÿNYàãœè›‹ŸôúŸ]HåHà›‹X€€‹èHàŸçYòYHãœè€[ôX\ë‹òYY[ùè[ôX\ë‹òYY[ùYHö[àèHåàLèHåHèè›‹›‹X€€‹èHàŒLXYÃ»ãœè›‹ŸôúŸ]HåHà›‹X€€‹èHàÕLÕôçHãœè€[ôX\ë‹òYY[ùèŸYúœèôX›⁄YHåL	HàZY⁄HåL	Hàö[Hù\õ
‹⁄ﬁJHãœè⁄\ò€HﬁHâ‹⁄^ôKù⁄Y
àçŒHàﬁOHâ‹⁄^ôKöZY⁄
àåNHàèHâ‹⁄^ôKù⁄Y
àåﬂHàö[HàŸôôåXôHà‹X⁄]OHãéàãœè]HìL	⁄‹ö^õ€üHI‹⁄^ôKù⁄Y
àååﬂH	⁄‹ö^õ€àHMåH	‹⁄^ôKù⁄Y
àç_H	⁄‹ö^õ€üH	‹⁄^ôKù⁄YH	⁄‹ö^õ€àHåHâ‹⁄^ôKöZY⁄Hààö[Hù\õ
⁄[
Hãœè]HìL	⁄‹ö^õ€à
»LåHI‹⁄^ôKù⁄Y
àçüH	⁄‹ö^õ€àHLH	‹⁄^ôKù⁄YH	⁄‹ö^õ€à
»LLHâ‹⁄^ôKöZY⁄Hààö[Hàÿçÿô»ãœè»ò[úŸõ‹õOHùò[ú€]J	‹⁄^ôKù⁄Y
àç_H	⁄‹ö^õ€à
»
⁄^ôKöZY⁄H‹ö^õ€äH
àåéJHÿÿ[J	‹⁄^ôKù⁄Y»MåJHèè]HìKLåååLMHåååààö[HàÿNMLÕ»ãœè]HìKLNMRNåNMRLNààö[HàŸåYÿMà›õ⁄ŸOHàŸôôåYàà›õ⁄ŸK]⁄YHéãœè]HìKMHÃUåNMRMVààö[HàŒMXÕàãœèôX›HãLMLàOHçLà⁄YHçMààZY⁄HçMààûHéàö[HàŒLòŒãœèôX›HéMàOHçLà⁄YHçMààZY⁄HçMààûHéàö[HàŒLòŒãœè]HìKLMNŒÃìKLLåàùçÃìNàŒÃìLLåàùçÃàà›õ⁄ŸOHàŸçôXôà›õ⁄ŸK]⁄YHéãœèŸœò
N¬à€€ú›€›YH]ÿZ]›ô‘ô—]JÃçå»ö[HàŸôôôåàà‹X⁄]OHãéHèè[\ŸHﬁHåNLàﬁOHåMMHàûHåMHàûOHçÃàãœè⁄\ò€HﬁHåLÃàﬁOHåLLàèHçÕHãœè⁄\ò€HﬁHååÃàﬁOHéLàèHéMàãœè⁄\ò€HﬁHåÃçHàﬁOHåLÕHàèHçÃàãœè[\ŸHﬁHçÃàﬁOHåMåàûHåLçHàûOHçNãœèŸœò
N¬à€€ú›ôYHH]ÿZ]›ô‘ô—]JMåL]HìLéåLçMHåLéLàåLÃéçÕàLLàö[Hõõ€ôHà›õ⁄ŸOHàÕÕçMÃÿ»à›õ⁄ŸK]⁄YHçNà›õ⁄ŸK[[ôXÿ\Húõ›[ôãœè]HìLé»ÕTLNHÕåLÕLLéL»ÕåLŒHçLçHåÃLéMçTLŒMHçHÕàåàö[Hõõ€ôHà›õ⁄ŸOHàÕÕçMÃÿ»à›õ⁄ŸK]⁄YHåéHà›õ⁄ŸK[[ôXÿ\Húõ›[ôãœè»ö[HàÕNÕçHèè⁄\ò€HﬁHåMHàﬁOHåéMHàèHåLLàãœè⁄\ò€HﬁHåçŒàﬁOHååHàèHåMLãœè⁄\ò€HﬁHçLàﬁOHåçÕHàèHåLMàãœè⁄\ò€HﬁHéLààﬁOHçHàèHéàãœè⁄\ò€HﬁHçMHàﬁOHçÕHàèHéãœèŸœè»ö[HàÕÕŒMÕYHà‹X⁄]OHãçÕHèè⁄\ò€HﬁHååçHàﬁOHåMÃàèHçŒãœè⁄\ò€HﬁHåÕMàﬁOHååçHàèHçÃãœè⁄\ò€HﬁHåLNàﬁOHåÃåàèHçMHãœèŸœò
N¬à€€ú›õ›Ÿ\ú»H]ÿZ]›ô‘ô—]JLå»›õ⁄ŸOHàÕMòçà›õ⁄ŸK]⁄YHåMàö[Hõõ€ôHèè]HìLLMHåNMHÃLçHMÃLçååLÃÃéHMSMååMLéLLNLMååMMÃÃåLLÃMÕååMÃåÃÕMÕHãœè]HìLLMàÃLKMÕKMLNLM\LçHåŒLééMÃMNLLçKLççKNLL”MÃåKMÃãMMKNMLåLç»åàMSMåLéLNKMLàMãLLKMàMÀNMàŒSMÕÃLKMÃMNNLŒHMÕ»ãœèŸœè»ö[HàŸåòôL»èè⁄\ò€HﬁHåLçHàﬁOHåMNàèHåÃHãœè⁄\ò€HﬁHåéHàﬁOHåLÃ»àèHåéHãœè⁄\ò€HﬁHçLàﬁOHåMŒàèHåÃàãœè⁄\ò€HﬁHçåLàﬁOHåLNàèHåÃãœè⁄\ò€HﬁHçÕàﬁOHåMå»àèHåÃHãœèŸœè»ö[HàŸéYYLHèè⁄\ò€HﬁHåLHàﬁOHåMM»àèHåLàãœè⁄\ò€HﬁHåMHàﬁOHåMNàèHåLàãœè⁄\ò€HﬁHåLçHàﬁOHåLŒàèHåLàãœè⁄\ò€HﬁHåLçHàﬁOHåMŒàèHåLàãœè⁄\ò€HﬁHåçç»àﬁOHåLÃ»àèHåLàãœè⁄\ò€HﬁHåÃ»àﬁOHåLÃ»àèHåLàãœè⁄\ò€HﬁHåéHàﬁOHåLMHàèHåLàãœè⁄\ò€HﬁHåéHàﬁOHåMLHàèHåLàãœèŸœò
N¬à€€ú›õ⁄ôX›Hô]‘õ⁄ôX›
\‹X›
N»õ⁄ôX›ù]HHìôÌHö0Ëõ€ô»⁄pÏ»é»õ⁄ôX›úÿ[\W‹ÿŸ[ôHHö›\ŸHé¬à€€ú›YH
ò[YK[XYŸKK⁄YZY⁄^òHHﬂJHOà
»ããòò\ŸS^Y\äò[YJK[XYŸKK⁄YZY⁄[ôàõ⁄ôX›ô\ò][€ãããô^òHJN¬àõ⁄ôX›õ^Y\ú»H¬àY
ê∏n‰ZH¯n®€ö0≠»ôÌHö0Ë∞Ë1$xn‰⁄HãòX⁄Ÿ‹õ›[ô⁄^ôKù⁄Y»ã⁄^ôKöZY⁄»ã⁄^ôKù⁄Y⁄^ôKöZY⁄»ö]àò€›ô\àã\àJKàY
ìpËûH∞ËZHã€›Y⁄^ôKù⁄Y
àåMã⁄^ôKöZY⁄
à
\‹X›OOHéNåMàà»åNHàåMäK⁄^ôKù⁄Y
àåÀ⁄^ôKù⁄Y
àå»
àçå»Ã»[›[€éàôöYùã[\]YNàåã\ö[ŸàÀ\àåHJKàY
ìpËûH⁄xnÎÿHã€›Y⁄^ôKù⁄Y
àçLã⁄^ôKöZY⁄
à
\‹X›OOHéNåMàà»åçHàååäK⁄^ôKù⁄Y
àåç⁄^ôKù⁄Y
àåç
àçå»Ã»[›[€éàôöYùã[\]YNàMK\ö[ŸàK\àåHJKàY
ìpËûH8n®⁄Hã€›Y⁄^ôKù⁄Y
àé⁄^ôKöZY⁄
à
\‹X›OOHéNåMàà»åMààåMJK⁄^ôKù⁄Y
àåé⁄^ôKù⁄Y
àåé
àçå»Ã»[›[€éàôöYùã[\]YNàå\ö[Ÿà\ŸNàã\àåHJKàY
êËûHãôYK⁄^ôKù⁄Y
àåLã⁄^ôKöZY⁄
àçÕã⁄^ôKù⁄Y
àååã⁄^ôKöZY⁄
àçK»[›[€éàú›ÿ^Hã[\]YNàé\ö[Ÿàã[ò⁄‹éàòõ›€Hã\àçJKàY
íÿHxn‡[à¯n®€ö∞ËZHãõ›Ÿ\úÀ⁄^ôKù⁄Y
àåçK⁄^ôKöZY⁄
àéM⁄^ôKù⁄Y
àåÕ⁄^ôKù⁄Y
àåÕ
àå»L»[›[€éàú›ÿ^Hã[\]YNàã\ö[Ÿà[ò⁄‹éàòõ›€Hã\àHJKàY
íÿHxn‡[à¯n®€ö8n®⁄Hãõ›Ÿ\úÀ⁄^ôKù⁄Y
àéã⁄^ôKöZY⁄
àéMK⁄^ôKù⁄Y
àåÃã⁄^ôKù⁄Y
àåÃà
àå»L»[›[€éàú›ÿ^Hã[\]YNàã\ö[Ÿàé\ŸNàã[ò⁄‹éàòõ›€Hã\àHJKàN¬àYà
\‹X›OOHéNåMàäH¬àõ⁄ôX›õ^Y\ú÷ÃWKûH⁄^ôKù⁄Y
àåÃé»õ⁄ôX›õ^Y\ú÷ÃWKûHH⁄^ôKöZY⁄
àåMé¬àõ⁄ôX›õ^Y\ú÷ÃóKûH⁄^ôKù⁄Y
àçÃé»õ⁄ôX›õ^Y\ú÷ÃóKûHH⁄^ôKöZY⁄
àååé¬àõ⁄ôX›õ^Y\ú÷Ã◊KûH⁄^ôKù⁄Y
àçMN»õ⁄ôX›õ^Y\ú÷Ã◊KûHH⁄^ôKöZY⁄
àåLé¬àõ⁄ôX›õ^Y\ú÷ÕKûH⁄^ôKù⁄Y
àåMN»õ⁄ôX›õ^Y\ú÷ÕKûHH⁄^ôKöZY⁄
àçŒ¬àõ⁄ôX›õ^Y\ú÷ÕWKûH⁄^ôKù⁄Y
àååN»õ⁄ôX›õ^Y\ú÷ÕWKûHH⁄^ôKöZY⁄
àéMN¬àõ⁄ôX›õ^Y\ú÷ÕóKûH⁄^ôKù⁄Y
àé»õ⁄ôX›õ^Y\ú÷ÕóKûHH⁄^ôKöZY⁄
àéMé¬àBàô]\õàõ⁄ôX›¬àBà\ﬁ[ò»ù[ò›[€à‹[îÿ[\TÿŸ[ôJ\‹X›
H¬àYà
›]Kô\ùH	âà]⁄[ô›Àò€€ôö\õJë8nÏH0Ë[à⁄1¨H1¨KàxnÁ»¯n®€öxn™›O»äJHô]\õé¬àûH¬à›]Kú^Z[ô»Hò[ŸN»€€ú›õ⁄ôX›H]ÿZ]‹ôX]Tÿ[\Tõ⁄ôX›
\‹X›	
ò\‹X›ò][‘Ÿ[X›äKùò[YJN¬à›]Kúõ⁄ôX›Hõ⁄ôX›»›]KúŸ[X›YYHõ⁄ôX›õ^Y\úÀò]
LJOÀöYàé»›]Kù[YHH»›]Kù[ô»H◊N»›]KúôY»H◊N»›]Kô\ùHHò[ŸN¬à]X⁄]Y[ 
N»ô[ô\ê[

N»›⁄]⁄€‹ö‹‹XŸT[ô[
õ^Y\ú»äN»Ÿ]›]\ 1$0Ë»xnÁ»¯n®€öxn™›H0≠»ôÌHö0Ëõ€ô»⁄pÏ»
	‹õ⁄ôX›ò\‹X›‹ò][ﬂJXùYJN¬àHÿ]⁄
\úõ‹äH»⁄›’ÿ\›
\úõ‹ãõY\‹ÿYŸHí⁄0Ìô»8n®[»1$q¨8nËÿ»¯n®€öxn™›HäN»BàBà\ﬁ[ò»ù[ò›[€à‹[ì‹öY⁄[ò[ÿŸ[ôJ
H¬àYà
›]Kô\ùH	âà]⁄[ô›Àò€€ôö\õJë8nÏH0Ë[à⁄1¨H1¨KàxnÁ»8n®€ö¯n‰X»1*[ö»äJHô]\õé¬àûH¬à€€ú›ò][»H	
ò\‹X›ò][‘Ÿ[X›äKùò[YN¬à€€ú›[XYŸQ]HH]ÿZ]ô]⁄[XYŸQ]Jãããÿ\‹Ÿ]À€‹öY⁄[ò[úô»äN¬à€€ú›[XYŸHH]ÿZ]ô]»õ€Z\ŸJ
ô\€€ôKôZôX›
HOà¬à€€ú›[[Y[ùHô]»[XYŸJ
N»[[Y[ùõ€õÿYH

HOàô\€€ôJ[[Y[ù
N»[[Y[ùõ€ô\úõ‹àH

HOàôZôX›
ô]»\úõ‹äí⁄0Ìô»1$xn„X»1$q¨8nËÿ»8n®€öxn™›H¯n‰XÀàäJN¬à[[Y[ùú‹ò»H]Nö[XYŸK‹ôŒÿò\ŸMç	⁄[XYŸQ]_X¬àJN¬à€€ú›⁄^ôHHò][»OOHéNåMàà»»⁄YàLZY⁄àMåHà»⁄YàMåZY⁄àLN¬à€€ú›ÿÿ[HHX]õZ[ä⁄^ôKù⁄Y»[XYŸKõò]\ò[⁄Y⁄^ôKöZY⁄»[XYŸKõò]\ò[ZY⁄
N¬à€€ú›õ⁄ôX›Hô]‘õ⁄ôX›
ò][ N»õ⁄ôX›ù]HHê¯n®€ö¯n‰X»1*[öé»õ⁄ôX›úÿ[\W‹ÿŸ[ôHHõ‹öY⁄[ò[é¬à€€ú›^Y\àH»ããòò\ŸS^Y\äê¯n®€ö¯n‰X»äK[XYŸNà[XYŸQ]Kà⁄^ôKù⁄Y»ãNà⁄^ôKöZY⁄»ã⁄Yà[XYŸKõò]\ò[⁄Y
àÿÿ[KZY⁄à[XYŸKõò]\ò[ZY⁄
àÿÿ[K[ôàõ⁄ôX›ô\ò][€àN¬àõ⁄ôX›õ^Y\ú»H€^Y\óN¬à›]Kú^Z[ô»Hò[ŸN»]X⁄]Y[ 
N»›]Kúõ⁄ôX›Hõ⁄ôX›»›]KúŸ[X›YYH^Y\ãöY»›]Kù[YHH»›]Kù[ô»H◊N»›]KúôY»H◊N»›]Kô\ùHHò[ŸN¬àô[ô\ê[

N»›⁄]⁄€‹ö‹‹XŸT[ô[
õ^Y\ú»äN»Ÿ]›]\ ±$0Ë»xnÁ»8n®€ö¯n‰X»1*[öãùYJN¬àHÿ]⁄
\úõ‹äH»⁄›’ÿ\›
\úõ‹ãõY\‹ÿYŸHí⁄0Ìô»xnÁ»1$q¨8nËÿ»8n®€öxn™›H¯n‰XÀàäN»BàBàù[ò›[€à\]S^Y\ë\ò][€äô]ö[›\—\ò][€äH¬àõ‹à
€€ú›^Y\àŸà›]Kúõ⁄ôX›õ^Y\ú H¬àYà
X]òXú ù[Xô\ä^Y\ãô[ô
HHô]ö[›\—\ò][€äHåJH^Y\ãô[ôH›]Kúõ⁄ôX›ô\ò][€é¬à^Y\ãú›\ùHX]õZ[ä^Y\ãú›\ù›]Kúõ⁄ôX›ô\ò][€äN»^Y\ãô[ôHX]õX^
^Y\ãú›\ùX]õZ[ä^Y\ãô[ô›]Kúõ⁄ôX›ô\ò][€äJN¬àBàBàù[ò›[€àŸ]]Y[—\ò][€ä\ò][€äH¬àYà
Sù[Xô\ãö\—ö[ö]J\ò][€äH\ò][€àH
Hô]\õé¬àYà
›]Kúõ⁄ôX›ò]Y[◊‹›\ù
»\ò][€ààÕå
H¬à€€ú›ô]ö[›\»H›]Kúõ⁄ôX›ô\ò][€é»›]Kúõ⁄ôX›ò]Y[◊‹€›\òŸHHàé»›]Kúõ⁄ôX›ò]Y[◊Ÿ]HHàé»›]Kúõ⁄ôX›ò]Y[◊€Z[YHHàé»›]Kúõ⁄ôX›ò]Y[◊Ÿ\ò][€àH»›]Kúõ⁄ôX›ò]Y[◊‹›\ùH»›]Kúõ⁄ôX›ô\ò][€àHÃ»\]S^Y\ë\ò][€äô]ö[›\ N»]X⁄]Y[ 
N»›]Kô\ùHHùYN»ô[ô\ê[

N»⁄›’ÿ\›
∞‡õH[ö¯nÊ[ô»8nÁZH⁄X[à⁄8nÁH±¨8nË›]pËHÕå⁄pËûKàäN»ô]\õé¬àBà€€ú›ô]ö[›\»H›]Kúõ⁄ôX›ô\ò][€é¬à›]Kúõ⁄ôX›ò]Y[◊Ÿ\ò][€àH\ò][€é»›]Kúõ⁄ôX›ô\ò][€àH›]Kúõ⁄ôX›ò]Y[◊‹›\ù
»\ò][€é»\]S^Y\ë\ò][€äô]ö[›\ N»›]Kù[YHHX]õZ[ä›]Kù[YK›]Kúõ⁄ôX›ô\ò][€äN»›]Kô\ùHHùYN»ô[ô\ê[

N¬àŸ]›]\ ]Y[»	Ÿ\ò][€ãù—ö^Y
ä_H⁄pËûH0≠»öY[»	‹›]Kúõ⁄ôX›ô\ò][€ãù—ö^Y
ä_H⁄pËûXùYJN¬àBàù[ò›[€àÿY]Y[’\õ
€›\òŸK]HHàãZ[YHHàäH¬àYà
›]Kò]Y[’\õ
HTìúô]õ⁄ŸSÿöôX›Tì
›]Kò]Y[’\õ
N¬à›]Kò]Y[’\õHàé¬àYà
]JH¬à€€ú›û]\»HZ[ù\úò^Kôúõ€J]ÿä]JK
⁄\äHOà⁄\ãò⁄\ê€ŸP]

JN¬à›]Kò]Y[’\õHTìò‹ôX]SÿöôX›Tì
ô]»õÿäÿû]\◊K»\NàZ[YHò]Y[À€\Y»àJJN¬àH[ŸH›]Kò]Y[’\õH€›\òŸN¬à]Y[‘^Y\ãú‹ò»H›]Kò]Y[’\õàé¬à]Y[‘^Y\ãõÿY

N¬à]Y[‘^Y\ãõ€õÿYYY]Y]HH

HOàŸ]]Y[—\ò][€ä]Y[‘^Y\ãô\ò][€äN¬àBàù[ò›[€à]X⁄]Y[ 
H¬à]Y[‘^Y\ãú]\ŸJ
N»]Y[‘^Y\ãõ€õÿYYY]Y]HHù[»]Y[‘^Y\ãúô[[›ôP]öXù]Jú‹ò»äN»]Y[‘^Y\ãõÿY

N¬àYà
›]Kò]Y[’\õú›\ù’⁄]
òõÿéàäJHTìúô]õ⁄ŸSÿöôX›Tì
›]Kò]Y[’\õ
N¬à›]Kò]Y[’\õHàé¬àBàù[ò›[€àY]Y[—ö[Jö[JH¬à€€ú›ôXY\àHô]»ö[TôXY\ä
N¬àôXY\ãõ€õÿYH

HOà¬à⁄X⁄‹⁄[ù

N»›]Kúõ⁄ôX›ò]Y[◊‹€›\òŸHH[XôYYãÀ…Ÿö[Kõò[Y_X»›]Kúõ⁄ôX›ò]Y[◊Ÿ]HHò\ŸMçúõ€Q]U\õ
ôXY\ãúô\›[
N»›]Kúõ⁄ôX›ò]Y[◊€Z[YHHö[Kù\Hò]Y[À€\Y»é»ÿY]Y[’\õ
›]Kúõ⁄ôX›ò]Y[◊‹€›\òŸK›]Kúõ⁄ôX›ò]Y[◊Ÿ]K›]Kúõ⁄ôX›ò]Y[◊€Z[YJN»Ÿ]›]\ 1$0Ë»⁄8n„[à	Ÿö[Kõò[Y_H0≠»1$X[ô»1$xn„X»8nÁZH1¨8nË€ôÿ
N»ô[ô\ê[

N¬àN¬àôXY\ãúôXY\—]UTì
ö[JN¬àBàù[ò›[€à\ŸP]Y[’\õ

H¬à€€ú›€›\òŸHH	
ò]Y[’\õ[ú]äKùò[YKùö[J
N¬àYà
K◊öœŒó◊÷◊ó◊J…⁄Kù\›
€›\òŸJJH»⁄›’ÿ\›
ïTì0ËõH[ö8n®⁄H∏n´›1$xn©›H∏n¨[ô»ãÀ»¯n≠ÿ»ŒãÀ»äN»ô]\õé»Bà⁄X⁄‹⁄[ù

N»›]Kúõ⁄ôX›ò]Y[◊‹€›\òŸHH€›\òŸN»›]Kúõ⁄ôX›ò]Y[◊Ÿ]HHàé»›]Kúõ⁄ôX›ò]Y[◊€Z[YHHàé»ÿY]Y[’\õ
€›\òŸJN»ô[ô\ê[

N¬àBàù[ò›[€à€X\ê]Y[ 
H¬à⁄X⁄‹⁄[ù

N»€€ú›ô]ö[›\»H›]Kúõ⁄ôX›ô\ò][€é»›]Kúõ⁄ôX›ò]Y[◊‹€›\òŸHHàé»›]Kúõ⁄ôX›ò]Y[◊Ÿ]HHàé»›]Kúõ⁄ôX›ò]Y[◊€Z[YHHàé»›]Kúõ⁄ôX›ò]Y[◊Ÿ\ò][€àH»›]Kúõ⁄ôX›ò]Y[◊‹›\ùH»›]Kúõ⁄ôX›ô\ò][€àHÃ»\]S^Y\ë\ò][€äô]ö[›\ N»]X⁄]Y[ 
N»ô[ô\ê[

N»Ÿ]›]\ ±$0Ë»∏n„»0ËõH[öãùYJN¬àBàù[ò›[€à\]P]Y[‘›\ù

H¬àYà
\›]Kúõ⁄ôX›ò]Y[◊‹€›\òŸJHô]\õé¬à€€ú›ò[YHH€[\
	
ò]Y[‘›\ù[ú]äKùò[YKX]õX^
ÕåH›]Kúõ⁄ôX›ò]Y[◊Ÿ\ò][€äJN»⁄X⁄‹⁄[ù

N»€€ú›ô]ö[›\»H›]Kúõ⁄ôX›ô\ò][€é»›]Kúõ⁄ôX›ò]Y[◊‹›\ùHò[YN»›]Kúõ⁄ôX›ô\ò][€àHX]õZ[äÕåò[YH
»›]Kúõ⁄ôX›ò]Y[◊Ÿ\ò][€äN»\]S^Y\ë\ò][€äô]ö[›\ N»›]Kù[YHHX]õZ[ä›]Kù[YK›]Kúõ⁄ôX›ô\ò][€äN»⁄[ôŸY
0‡õH[ö∏n´›1$xn©›Hÿ]H	›ò[YKù—ö^Y
J_H⁄pËûX
N¬àBàù[ò›[€à⁄[ôŸP\‹X›

H¬à€€ú›ò][»H	
ò\‹X›ò][‘Ÿ[X›äKùò[YN»Yà
ò][»OOH›]Kúõ⁄ôX›ò\‹X›‹ò][ Hô]\õé¬à€€ú›ôYõ‹ôHHÿ[ùò\‘⁄^ôJ
N¬à€€ú›€⁄Y»H›]Kúõ⁄ôX›ò\‹X›‹ò][»OOHéNåMàà»ÃLÃåÕåHàÃNLåLéçN¬à€€ú›ô]’⁄Y»Hò][»OOHéNåMàà»ÃLÃåÕåHàÃNLåLéçN¬à€€ú›]X[]HHX]õX^
€⁄YÀö[ô^Ÿäù[Xô\ä›]Kúõ⁄ôX›õ›]]›⁄Y
JJN¬à⁄X⁄‹⁄[ù

N»›]Kúõ⁄ôX›ò\‹X›‹ò][»Hò][Œ»€€ú›Yù\àHÿ[ùò\‘⁄^ôJ
N¬à›]Kúõ⁄ôX›õ›]]›⁄YHô]’⁄Y÷‹]X[]WHô]’⁄Y÷ÃN¬à›]Kúõ⁄ôX›õ^Y\úÀôõ‹ëXX⁄

^Y\äHOà»^Y\ãû
èHYù\ãù⁄Y»ôYõ‹ôKù⁄Y»^Y\ãûH
èHYù\ãöZY⁄»ôYõ‹ôKöZY⁄»JN¬à⁄[ôŸY
1$0Ë»1$xnÂZH⁄[ô»	‹ò][ﬂX
N¬àBàù[ò›[€à\]Q\ò][€ä
H¬àYà
›]Kúõ⁄ôX›ò]Y[◊‹€›\òŸJHô]\õé¬à€€ú›ò[YHH€[\
	
ô\ò][€í[ú]äKùò[YKåKÕå
N»Yà
X]òXú ò[YHH›]Kúõ⁄ôX›ô\ò][€äHåJHô]\õé¬à⁄X⁄‹⁄[ù

N»€€ú›ô]ö[›\»H›]Kúõ⁄ôX›ô\ò][€é»›]Kúõ⁄ôX›ô\ò][€àHò[YN»\]S^Y\ë\ò][€äô]ö[›\ N¬à›]Kù[YHHX]õZ[ä›]Kù[YKò[YJN»⁄[ôŸY
1$0Ë»1$xn≠›8nÁZH1¨8nË€ô»	›ò[YKù—ö^Y
J_H⁄pËûX
N¬àBàù[ò›[€à\]Tõ⁄ôX›Ÿ][ô Ÿ^Kò[YKY\‹ÿYŸJH¬àYà
›]Kúõ⁄ôX›⁄Ÿ^WHOOHò[YJHô]\õé¬à⁄X⁄‹⁄[ù

N»›]Kúõ⁄ôX›⁄Ÿ^WHHò[YN»⁄[ôŸY
Y\‹ÿYŸJN¬àBàù[ò›[€àŸ]ÿ[Y\òJŸ^Kò[YJH»Yà
›]Kúõ⁄ôX›⁄Ÿ^WHOOHò[YJHô]\õé»⁄X⁄‹⁄[ù

N»›]Kúõ⁄ôX›⁄Ÿ^WHHò[YN»⁄[ôŸY
±$0Ë»¯n´\ö8n´]pË^H]X^HäN»Bàù[ò›[€à›€õÿYõ⁄ôX›

H¬à€€ú›õÿàHô]»õÿä“î””ãú›ö[ô⁄YûJ»ããú›]Kúõ⁄ôX›õ‹õX]àú\\ãX›]\›Y[»ãô\ú⁄[€éààKù[äWK»\Nàò\Xÿ][€ã⁄ú€€ààJN¬à€€ú›\õHTìò‹ôX]SÿöôX›Tì
õÿäN»€€ú›[ò⁄‹àHÿ›[Y[ùò‹ôX]Q[[Y[ù
òHäN»[ò⁄‹ãöôYàH\õ»[ò⁄‹ãô›€õÿYH	‹ÿYôQö[[ò[YJ›]Kúõ⁄ôX›ù]Kú\\ãX›]\õ⁄ôX›ä_Kú›]»[ò⁄‹ãò€X⁄ 
N»Tìúô]õ⁄ŸSÿöôX›Tì
\õ
N»›]Kô\ùHHò[ŸN»ô[ô\ê[

N»Ÿ]›]\ ±$0Ë»8n®⁄H8nÏH0Ë[àú›]ãùYJN¬àBàù[ò›[€à›\‹ùYôX€‹ô[ô’\J
H¬àYà
]⁄[ô›ÀìYYXTôX€‹ô\äHô]\õààé¬à€€ú››\‹ù»H
\JHOà\[ŸàYYXTôX€‹ô\ãö\’\T›\‹ùYOOHôù[ò›[€àà»YYXTôX€‹ô\ãö\’\T›\‹ùY
\JHà\HOOHùöY[À›ŸXõHé¬àô]\õà»ùöY[À€\ÿ€ŸX‹œX]òÃKçëLQK\KçåàãùöY[À€\ãùöY[À›ŸXõNÿ€ŸX‹œ]úK‹\»ãùöY[À›ŸXõNÿ€ŸX‹œ]ú‹\»ãùöY[À›ŸXõHóBàôö[ô
›\‹ù Hàé¬àBàù[ò›[€àÿ[òŸ[öY[—^‹ù

H¬à›]Kòÿ[òŸ[^‹ùHùYN¬àYà
›]Kô^‹ùôX€‹ô\à	âà›]Kô^‹ùôX€‹ô\ãú›]HOOHö[òX›]ôHäH›]Kô^‹ùôX€‹ô\ãú›‹

N¬àBà\ﬁ[ò»ù[ò›[€à^‹ùöY[ 
H¬àYà
›]Kô^‹ù[ô H»ÿ[òŸ[öY[—^‹ù

N»ô]\õé»Bà€€ú›Z[YU\HH›\‹ùYôX€‹ô[ô’\J
N¬àYà
[Z[YU\HYÿ›[Y[ùò‹ôX]Q[[Y[ù
òÿ[ùò\»äKòÿ\\ôT›ôX[JH»⁄›’ÿ\›
ï∞Îö^xn·›∞ËH⁄1¨H8nÂ»∏nË»xn©]öY[Àà0ËﬁHxnÁ»∏n¨[ô»⁄õ€YKYŸH¯n≠ÿ»ÿYò\öHxnÊ⁄KàäN»ô]\õé»Bà›]Kô^‹ù[ô»HùYN»›]Kòÿ[òŸ[^‹ùHò[ŸN»›]Kô^‹ùôX€‹ô\àHù[¬à€€ú›ÿ]ôY[YHH›]Kù[YN»€€ú›⁄[ö‹»H◊N»]›ôX[HHù[»]]Y[‘›ôX[HHù[»]^‹ùÿ[ùò\»Hù[»]^‹ù\úõ‹àHù[¬à›]Kú^Z[ô»Hò[ŸN»]Y[‘^Y\ãú]\ŸJ
N»]Y[‘^Y\ãò›\úô[ù[YHH»›]Kù[YHH»ô[ô\ê[

N»Ÿ]›]\ ±$[ô»⁄xn™[à∏n‚»öY[¯†)àäN¬àûH¬à]ÿZ]õ€Z\ŸKò[
›]Kúõ⁄ôX›õ^Y\úÀõX\
\ﬁ[ò»
^Y\äHOà¬àYà
[^Y\ãö[XYŸJHô]\õé¬àô[Y[Xô\í[XYŸJ^Y\äN»€€ú›[XYŸHH›]Kö[XYŸPÿX⁄KôŸ]
^Y\í[XYŸT€›\òŸJ^Y\äJN¬àYà
[XYŸOÀôX€ŸJH]ÿZ][XYŸKôX€ŸJ
Kòÿ]⁄


HOàﬂJN¬àJJN¬àYà
›]Kòÿ[òŸ[^‹ù
Hô]\õé¬à€€ú›⁄^ôHHÿ[ùò\‘⁄^ôJ
N»^‹ùÿ[ùò\»Hÿ›[Y[ùò‹ôX]Q[[Y[ù
òÿ[ùò\»äN»^‹ùÿ[ùò\Àù⁄YH›]Kúõ⁄ôX›õ›]]›⁄Y»^‹ùÿ[ùò\ÀöZY⁄H›]]ZY⁄

N¬àô[ô\êÿ[ùò\ ^‹ùÿ[ùò\Àò[ŸJN»›ôX[HH^‹ùÿ[ùò\Àòÿ\\ôT›ôX[J›]Kúõ⁄ôX›ôú N¬àYà
›]Kúõ⁄ôX›ò]Y[◊‹€›\òŸJH¬à€€ú›ÿ\\ôHH]Y[‘^Y\ãòÿ\\ôT›ôX[H]Y[‘^Y\ãõ[ﬁêÿ\\ôT›ôX[N¬àYà
ÿ\\ôJH¬à]Y[‘›ôX[HHÿ\\ôKòÿ[
]Y[‘^Y\äN¬à]Y[‘›ôX[KôŸ]]Y[’òX⁄‹ 
Kôõ‹ëXX⁄

òX⁄ HOà›ôX[KòYòX⁄ òX⁄ JN¬à]Y[‘^Y\ãú]\ŸJ
N»]Y[‘^Y\ãò›\úô[ù[YHH¬àûH»]Y[‘^Y\ãõ]]YHùYN»]ÿZ]]Y[‘^Y\ãú^J
N»]Y[‘^Y\ãú]\ŸJ
N»]Y[‘^Y\ãõ]]YHò[ŸN»]Y[‘^Y\ãò›\úô[ù[YHH»Bàÿ]⁄
 H»]Y[‘^Y\ãõ]]YHò[ŸN»⁄›’ÿ\›
∞‡õH[öÏ»8n‡»⁄0Ìô»1$q¨8nËÿ»0Í\H∏nÁ⁄H∞Îö^xn·›¯n≠ÿ»ô›xn‰€àTìàäN»BàH[ŸH⁄›’ÿ\›
ï∞Îö^xn·›⁄0Ìô»⁄»H0ËõH[ö»öY[»¯nØH⁄8n‚HÏ»0ÎöàäN¬àBà€€ú›ôX€‹ô\àHô]»YYXTôX€‹ô\ä›ôX[K»Z[YU\KöY[–ö]‘\îŸX€€ôà›]Kúõ⁄ôX›õ›]]›⁄YèHNLå»ÃÃàÃÃ]Y[–ö]‘\îŸX€€ôàNLóÃJN»›]Kô^‹ùôX€‹ô\àHôX€‹ô\é¬àôX€‹ô\ãõ€ô]X]òZ[XõHH
]ô[ù
HOà»Yà
]ô[ùô]H	âà]ô[ùô]Kú⁄^ôJH⁄[ö‹Àú\⁄
]ô[ùô]JN»N¬àôX€‹ô\ãõ€ô\úõ‹àH
]ô[ù
HOà»^‹ù\úõ‹àH]ô[ùô\úõ‹àô]»\úõ‹äì8nÂ⁄H⁄HpË»0ÏÿHöY[ÀàäN»N¬à€€ú›ôX€‹ô[ô»Hô]»õ€Z\ŸJ
ô\€€ôJHOà»ôX€‹ô\ãõ€ú›‹Hô\€€ôN»JN¬àôX€‹ô\ãú›\ù
L
N¬à]ô]ö[›\»H\ôõ‹õX[òŸKõõ› 
N»]]Y[‘›\ùYHò[ŸN»]\››]\»H¬à€€ú›ô[ô\ëúò[YHH
õ› HOà¬àYà
›]Kòÿ[òŸ[^‹ù
H»Yà
ôX€‹ô\ãú›]HOOHö[òX›]ôHäHôX€‹ô\ãú›‹

N»ô]\õé»Bà€€ú›[HHX]õX^

õ›»Hô]ö[›\ H»L
N»ô]ö[›\»Hõ›Œ¬à›]Kù[YHHX]õZ[ä›]Kúõ⁄ôX›ô\ò][€ã›]Kù[YH
»[JN¬àô[ô\êÿ[ùò\ ^‹ùÿ[ùò\À›]Kù[YKò[ŸJN»ô[ô\êÿ[ùò\ 
N¬à	
ù[Y[[ôTò[ôŸHäKùò[YHH›]Kù[YN»	
ù[YSXô[äKù^€€ù[ùH	Ÿõ‹õX][YJ›]Kù[YJ_H»	Ÿõ‹õX][YJ›]Kúõ⁄ôX›ô\ò][€ä_X¬àYà
›]Kúõ⁄ôX›ò]Y[◊‹€›\òŸH	âà]Y[‘›ôX[H	âàX]Y[‘›\ùY	âà›]Kù[YHèH›]Kúõ⁄ôX›ò]Y[◊‹›\ù
H¬à]Y[‘›\ùYHùYN»]Y[‘^Y\ãò›\úô[ù[YHH»]Y[‘^Y\ãú^J
Kòÿ]⁄


HOà⁄›’ÿ\›
í⁄0Ìô»0Ë]1$q¨8nËÿ»0ËõH[öõ€ô»öY[»xn©]àäJN¬àBàYà
õ›»H\››]\»àL
H»Ÿ]›]\ 1$[ô»xn©]öY[»0≠»	”X]úõ›[ô
›]Kù[YH»›]Kúõ⁄ôX›ô\ò][€à
àL
_IX
N»\››]\»Hõ›Œ»BàYà
›]Kù[YHèH›]Kúõ⁄ôX›ô\ò][€äH»Yà
ôX€‹ô\ãú›]HOOHö[òX›]ôHäHôX€‹ô\ãú›‹

N»ô]\õé»Bà›]Kô^‹ùúò[YHHô\]Y\›[ö[X][€ëúò[YJô[ô\ëúò[YJN¬àN¬à›]Kô^‹ùúò[YHHô\]Y\›[ö[X][€ëúò[YJô[ô\ëúò[YJN¬à]ÿZ]ôX€‹ô[ôŒ¬àYà
^‹ù\úõ‹äHõ›»^‹ù\úõ‹é¬àYà
\›]Kòÿ[òŸ[^‹ù	âà⁄[ö‹Àõ[ô›
H¬à€€ú›õÿàHô]»õÿä⁄[ö‹À»\NàôX€‹ô\ãõZ[YU\HZ[YU\HJN¬à€€ú›^[ú⁄[€àH
ôX€‹ô\ãõZ[YU\HZ[YU\JKö[ò€Y\ õ\äH»õ\ààùŸXõHé¬à€€ú›ÿYôSò[YHHÿYôQö[[ò[YJ›]Kúõ⁄ôX›ù]Kú\\ãX›]]öY[»äN¬à€€ú›\õHTìò‹ôX]SÿöôX›Tì
õÿäN»€€ú›[ò⁄‹àHÿ›[Y[ùò‹ôX]Q[[Y[ù
òHäN»[ò⁄‹ãöôYàH\õ»[ò⁄‹ãô›€õÿYH	‹ÿYôSò[Y_KâŸ^[ú⁄[€üX»[ò⁄‹ãò€X⁄ 
N»Ÿ][Y[›]


HOàTìúô]õ⁄ŸSÿöôX›Tì
\õ
KL
N¬àŸ]›]\ 1$0Ë»xn©]	Ÿ^[ú⁄[€ãù’\\êÿ\ŸJ
_H0≠»	 õÿãú⁄^ôH»Lç»Lç
Kù—ö^Y
J_HPòùYJN¬àH[ŸHYà
›]Kòÿ[òŸ[^‹ù
HŸ]›]\ ±$0Ë»8nÈﬁHxn©]öY[»ãùYJN¬à[ŸHõ›»ô]»\úõ‹äí⁄0Ìô»8n®[»1$q¨8nËÿ»8n·‹öY[ÀàäN¬àHÿ]⁄
\úõ‹äH¬à⁄›’ÿ\›
\úõ‹ãõY\‹ÿYŸHí⁄0Ìô»xn©]1$q¨8nËÿ»öY[»äN»Ÿ]›]\ ñxn©]öY[»8n©]∏n®ZHãùYJN¬àHö[ò[H¬àYà
›]Kô^‹ùúò[YJHÿ[òŸ[[ö[X][€ëúò[YJ›]Kô^‹ùúò[YJN¬àYà
]Y[‘›ôX[JH]Y[‘›ôX[KôŸ]òX⁄‹ 
Kôõ‹ëXX⁄

òX⁄ HOàòX⁄Àú›‹

JN¬àYà
›ôX[JH›ôX[KôŸ]òX⁄‹ 
Kôõ‹ëXX⁄

òX⁄ HOàòX⁄Àú›‹

JN¬à]Y[‘^Y\ãú]\ŸJ
N»]Y[‘^Y\ãõ]]YHò[ŸN»›]Kô^‹ùôX€‹ô\àHù[»›]Kô^‹ù[ô»Hò[ŸN»›]Kú^Z[ô»Hò[ŸN»›]Kù[YHHX]õZ[äÿ]ôY[YK›]Kúõ⁄ôX›ô\ò][€äN¬àô[ô\ê[

N»Yà
›]Kòÿ[òŸ[^‹ù
HŸ]›]\ ±$0Ë»8nÈﬁHxn©]öY[»ãùYJN¬àBàBàù[ò›[€àõ‹õX[^ôS^Y\äò] H»ô]\õà»ããòò\ŸS^Y\äò]œÀõò[YHì8nÊ‹⁄xn©^HäKããäò]»ﬂJHN»Bàù[ò›[€àò[Y]Tõ⁄ôX›
]JH¬àYà
Y]H]Kôõ‹õX]OOHú\\ãX›]\›Y[»àVÃKóKö[ò€Y\ ]Kùô\ú⁄[€äJHõ›»ô]»\úõ‹äëö[H⁄0Ìô»8n®⁄H8nÏH0Ë[à\\à›]›Y[»pÍõà∏n®€àH¯n≠ÿ»ãàäN¬àYà
P\úò^Kö\–\úò^J]Kõ^Y\ú H]Kõ^Y\úÀõ[ô›àML
Hõ›»ô]»\úõ‹äë8nÏH0Ë[àÏ»8n‰ZH1$XHML8nÊ‹àäN¬à€€ú›\‹X›H]Kò\‹X›‹ò][»åMééHé¬àYà
V»åMééHãéNåMàóKö[ò€Y\ \‹X›
JHõ›»ô]»\úõ‹äï8n‚H8n·»⁄[ô»0Îöõ€ô»8nÏH0Ë[à⁄0Ìô»8nË‹8n·ÀàäN¬à€€ú›õ⁄ôX›H»ããõô]‘õ⁄ôX›
\‹X›
Kããô]K\‹X›‹ò][Œà\‹X›N¬àYà
\[Ÿàõ⁄ôX›ô\ò][€àOOHõù[Xô\ààSù[Xô\ãö\—ö[ö]Jõ⁄ôX›ô\ò][€äHõ⁄ôX›ô\ò][€àåHõ⁄ôX›ô\ò][€ààÕå
Hõ›»ô]»\úõ‹äï8nÁZH1¨8nË€ô»8nÏH0Ë[à8n®⁄H8nÍ»H1$xnØ€àÕå⁄pËûKàäN¬à€€ú›⁄Y»H\‹X›OOHéNåMàà»ÃLÃåÕåHàÃNLåLéçN¬àYà
]⁄YÀö[ò€Y\ õ⁄ôX›õ›]]›⁄Y
HVÃççKÃåKö[ò€Y\ õ⁄ôX›ôú JHõ›»ô]»\úõ‹ä±$8n‚€ö8n®[ô»xn©]¯nÈÿH8nÏH0Ë[à⁄0Ìô»8nË‹8n·ÀàäN¬àYà
\[Ÿàõ⁄ôX›ù]HOOHú›ö[ô»àõ⁄ôX›ù]Kõ[ô›àå
Hõ›»ô]»\úõ‹äï0Íõà8nÏH0Ë[à⁄0Ìô»8nË‹8n·ÀàäN¬àYà
\[Ÿàõ⁄ôX›ò]Y[◊Ÿ]HOOHú›ö[ô»à	âàõ⁄ôX›ò]Y[◊Ÿ]Kõ[ô›àLåÃÃ
Hõ›»ô]»\úõ‹äë8nÎ»xn·›H0ËõH[öö0Óõô»±¨8nË›]pËH⁄xnÊ⁄H8n®[ãàäN¬àYà
\[Ÿàõ⁄ôX›ò]Y[◊‹€›\òŸHOOHú›ö[ô»à	âàõ⁄ôX›ò]Y[◊‹€›\òŸKú›\ù’⁄]
ô[XôYYãÀ»äH	âà\õ⁄ôX›ò]Y[◊Ÿ]JHõ›»ô]»\úõ‹äë8nÎ»xn·›H0ËõH[öö0Óõô»⁄0Ìô»Ï»õ€ô»8nÏH0Ë[ãàäN¬à€€ú›^Y\ú»H]Kõ^Y\úÀõX\

ò] HOà¬àYà
\ò]»\[Ÿàò]»OOHõÿöôX›à\[Ÿàò]Àö[XYŸHOOHú›ö[ô»àò]Àö[XYŸKõ[ô›àÃÃÃ
Hõ›»ô]»\úõ‹äë8nÎ»xn·›H8nÊ‹8n®€ö⁄0Ìô»8nË‹8n·»¯n≠ÿ»]pËH8nÊ€ãàäN¬à€€ú›^Y\àHõ‹õX[^ôS^Y\äò] N¬àõ‹à
€€ú›Ÿ^HŸà»ûãûHãù⁄YãöZY⁄ãúõ›][€àãõ‹X⁄]Hãò[\]YHãú\ö[Ÿãú›\ùãô[ôãô\óJH¬àYà
\[Ÿà^Y\ñ⁄Ÿ^WHOOHõù[Xô\ààSù[Xô\ãö\—ö[ö]J^Y\ñ⁄Ÿ^WJJHõ›»ô]»\úõ‹ä0Ìô»¯n‰H8nÊ‹⁄0Ìô»8nË‹8n·Œà	⁄Ÿ^_Kò
N¬àBàYà
^Y\ãù⁄YH^Y\ãöZY⁄H^Y\ãú›\ùà^Y\ãô[ô^Y\ãú›\ù^Y\ãô[ôàÕå
Hõ›»ô]»\úõ‹äï8nÁZH⁄X[à¯n≠ÿ»ÎX⁄1¨8nÊÿ»8nÊ‹⁄0Ìô»8nË‹8n·ÀàäN¬àô]\õà^Y\é¬àJN¬àô]\õà»ããúõ⁄ôX›^Y\ú»N¬àBàù[ò›[€à‹[îõ⁄ôX›ö[Jö[JH¬àYà
ö[Kú⁄^ôHàçLÃÃ
H»Ÿ]›]\ ⁄0Ìô»xnÁ»1$q¨8nËÿ»	Ÿö[Kõò[Y_Nà8nÏH0Ë[à±¨8nË›]pËH⁄xnÊ⁄H8n®[àçLPãòùYJN»ô]\õé»BàYà
›]Kô\ùH	âà]⁄[ô›Àò€€ôö\õJë8nÏH0Ë[à⁄1¨H1¨KàxnÁ»8n·‹⁄0ËXœ»äJHô]\õé¬à€€ú›ôXY\àHô]»ö[TôXY\ä
N¬àôXY\ãõ€õÿYH

HOà¬àûH¬à€€ú›^H›ö[ô ôXY\ãúô\›[àäKúô\XŸJ◊óQëQëãÀàäN¬à€€ú›]HHò[Y]Tõ⁄ôX›
î””ãú\úŸJ^
JN¬à›]Kúõ⁄ôX›H]N»›]KúŸ[X›YYH]Kõ^Y\úÀò]
LJOÀöYàé»›]Kù[YHH»›]Kù[ô»H◊N»›]KúôY»H◊N»›]Kô\ùHHò[ŸN¬àYà
]Kò]Y[◊‹€›\òŸJHÿY]Y[’\õ
]Kò]Y[◊‹€›\òŸK]Kò]Y[◊Ÿ]K]Kò]Y[◊€Z[YJN¬à[ŸH]X⁄]Y[ 
N¬àô[ô\ê[

N»Ÿ]›]\ 1$0Ë»xnÁ»	Ÿö[Kõò[Y_XùYJN¬àHÿ]⁄
\úõ‹äH»Ÿ]›]\ ⁄0Ìô»xnÁ»1$q¨8nËÿ»	Ÿö[Kõò[Y_Nà	Ÿ\úõ‹ãõY\‹ÿYŸHù8n·‹8nÏH0Ë[à⁄0Ìô»8nË‹8n·»üXùYJN»BàN¬àôXY\ãõ€ô\úõ‹àH

HOàŸ]›]\ ⁄0Ìô»1$xn„X»1$q¨8nËÿ»8n·‹	Ÿö[Kõò[Y_Kà0ËﬁH⁄8n„[à8n®ZH8n·‹∞Ë8nÎHxnÁ»8n®ZKòùYJN¬àôXY\ãúôXY\’^
ö[JN¬àBàù[ò›[€à‹ôX]Sô]‘õ⁄ôX›

H¬àYà
›]Kô\ùH	âà]⁄[ô›Àò€€ôö\õJë8nÏH0Ë[à⁄1¨H1¨Kà8n®[»8nÏH0Ë[àxnÊ⁄O»äJHô]\õàò[ŸN¬à›]Kú^Z[ô»Hò[ŸN»]X⁄]Y[ 
N»›]Kúõ⁄ôX›Hô]‘õ⁄ôX›
	
ò\‹X›ò][‘Ÿ[X›äKùò[YJN»›]KúŸ[X›YYHàé»›]Kù[YHH»›]Kù[ô»H◊N»›]KúôY»H◊N»›]Kô\ùHHò[ŸN»ô[ô\ê[

N»Ÿ]›]\ ±$0Ë»8n®[»8nÏH0Ë[àxnÊ⁄HãùYJN»ô]\õàùYN¬àBàù[ò›[€àŸYZ ò[YJH»›]Kù[YHH€[\
ò[YK›]Kúõ⁄ôX›ô\ò][€äN»ô[ô\ï[Y[[ôJ
N»ô[ô\êÿ[ùò\ 
N»ﬁ[ò–]Y[ 
N»Bàù[ò›[€àﬁ[ò–]Y[ 
H¬àYà
\›]Kúõ⁄ôX›ò]Y[◊‹€›\òŸJHô]\õé¬à€€ú›ô[]]ôHH›]Kù[YHH›]Kúõ⁄ôX›ò]Y[◊‹›\ù¬àYà
ô[]]ôHH
H»]Y[‘^Y\ãú]\ŸJ
N»]Y[‘^Y\ãò›\úô[ù[YHH»ô]\õé»BàûH»]Y[‘^Y\ãò›\úô[ù[YHHô[]]ôN»Hÿ]⁄
 H» àY]Y]HX^H›[ôHÿY[ô»
ã»BàYà
›]Kú^Z[ô H]Y[‘^Y\ãú^J
Kòÿ]⁄


HOàﬂJN»[ŸH]Y[‘^Y\ãú]\ŸJ
N¬àBàù[ò›[€à[ö[X][€ëúò[YJ[Y\›[\
H¬àYà
\›]Kú^Z[ô Hô]\õé¬àYà
\›]Kõ\›úò[YJH›]Kõ\›úò[YHH[Y\›[\¬à›]Kù[YH
œH
[Y\›[\H›]Kõ\›úò[YJH»L»›]Kõ\›úò[YHH[Y\›[\¬àYà
›]Kù[YHèH›]Kúõ⁄ôX›ô\ò][€äH¬àYà
›]Kõ€‹ô]öY] H»›]Kù[YH	OH›]Kúõ⁄ôX›ô\ò][€é»ﬁ[ò–]Y[ 
N»Bà[ŸH»›]Kù[YHH›]Kúõ⁄ôX›ô\ò][€é»›]Kú^Z[ô»Hò[ŸN»]Y[‘^Y\ãú]\ŸJ
N»	
ú^Pù]€àäKù^€€ù[ùH∏•≠àé»BàBàô[ô\ï[Y[[ôJ
N»ô[ô\êÿ[ùò\ 
N¬àYà
›]Kú^Z[ô Hô\]Y\›[ö[X][€ëúò[YJ[ö[X][€ëúò[YJN¬àBàù[ò›[€àŸŸ€T^J
H¬àYà
\›]Kú^Z[ô»	âà›]Kù[YHèH›]Kúõ⁄ôX›ô\ò][€äH›]Kù[YHH¬à›]Kú^Z[ô»H\›]Kú^Z[ôŒ»	
ú^Pù]€àäKù^€€ù[ùH›]Kú^Z[ô»»∏°hHàà∏•≠àé»›]Kõ\›úò[YHH»ﬁ[ò–]Y[ 
N¬àYà
›]Kú^Z[ô Hô\]Y\›[ö[X][€ëúò[YJ[ö[X][€ëúò[YJN¬àBàù[ò›[€à⁄[ù‘ÿŸ[ôJ]ô[ù
H¬àYà
\›]Kú›YŸJHô]\õàù[¬à€€ú›ôX›Hÿ[ùò\ÀôŸ]õ›[ô[ô–€Y[ùôX›

N»€€ú›H]ô[ùò€Y[ùHôX›õYù»€€ú›HH]ô[ùò€Y[ùHHôX›ù‹¬àYà
›]Kú›YŸKûà›]Kú›YŸKû
»›]Kú›YŸKù⁄YH›]Kú›YŸKûHHà›]Kú›YŸKûH
»›]Kú›YŸKöZY⁄
Hô]\õàù[¬àô]\õà»à
H›]Kú›YŸKû
H»›]Kú›YŸKúÿÿ[KNà
HH›]Kú›YŸKûJH»›]Kú›YŸKúÿÿ[HN¬àBàù[ò›[€à]\›
⁄[ù
H¬àYà
\⁄[ù
Hô]\õààé¬àõ‹à
][ô^H›]Kúõ⁄ôX›õ^Y\úÀõ[ô›HN»[ô^èH»[ô^OHJH¬à€€ú›^Y\àH›]Kúõ⁄ôX›õ^Y\ú÷⁄[ô^N»Yà
[^Y\ãùö\⁄XõH›]Kù[YH^Y\ãú›\ù›]Kù[YHà^Y\ãô[ô
H€€ù[ùYN¬à€€ú›ö\›X[H[›[€ïö\›X[
^Y\ã›]Kù[YJN»€€ú›[ô€HH]ö\›X[úõ›][€à
àX]îH»N¬à€€ú›H⁄[ùûHö\›X[û»€€ú›HH⁄[ùûHHö\›X[ûN¬à€€ú›ÿÿ[H
àX]ò€‹ [ô€JHHH
àX]ú⁄[ä[ô€JN»€€ú›ÿÿ[HH
àX]ú⁄[ä[ô€JH
»H
àX]ò€‹ [ô€JN¬àYà
X]òXú ÿÿ[
HH^Y\ãù⁄Y»à	âàX]òXú ÿÿ[JHH^Y\ãöZY⁄»äHô]\õà^Y\ãöY¬àBàô]\õààé¬àBàù[ò›[€à⁄[ù\ë›€ä]ô[ù
H¬à€€ú›⁄[ùH⁄[ù‘ÿŸ[ôJ]ô[ù
N»€€ú›YH]\›
⁄[ù
N»Ÿ[X›^Y\äY
N»ÿ[ùò\Àôõÿ›\ 
N¬àYà
ZY
Hô]\õé¬à€€ú›^Y\àHŸ[X›Y^Y\ä
N»Yà
[^Y\à^Y\ãú‹⁄][€ó€ÿ⁄ŸY
Hô]\õé¬à›]KôòY»H»à⁄[ùûNà⁄[ùûK€ò\⁄›à€€ôJ›]Kúõ⁄ôX›
HN»ÿ[ùò\ÀúŸ]⁄[ù\êÿ\\ôJ]ô[ùú⁄[ù\íY
N¬àBàù[ò›[€à⁄[ù\ì[›ôJ]ô[ù
H¬àYà
\›]KôòY Hô]\õé»€€ú›⁄[ùH⁄[ù‘ÿŸ[ôJ]ô[ù
N»Yà
\⁄[ù
Hô]\õé¬à€€ú›^Y\àHŸ[X›Y^Y\ä
N»Yà
[^Y\äHô]\õé¬à^Y\ãûH€[\
^Y\ãû
»⁄[ùûH›]KôòYÀûLÃå
N»^Y\ãûHH€[\
^Y\ãûH
»⁄[ùûHH›]KôòYÀûKLÃå
N»›]KôòYÀûH⁄[ùû»›]KôòYÀûHH⁄[ùûN»›]Kúõ⁄ôX›õ^Y\ú÷‹›]Kúõ⁄ôX›õ^Y\úÀö[ô^Ÿä^Y\äWHH^Y\é»›]Kô\ùHHùYN»ô[ô\í[ú‹X›‹ä
N»ô[ô\êÿ[ùò\ 
N»ô[ô\ì^Y\ú 
N¬àBàù[ò›[€à⁄[ù\ï\

H¬àYà
\›]KôòY Hô]\õé»›]Kù[ôÀú\⁄
›]KôòYÀú€ò\⁄›
N»›]KúôY»H◊N»›]KôòY»Hù[»ô[ô\ê[

N»Ÿ]›]\ ±$0Ë»H⁄^xn‡€à8nÊ‹0≠»⁄1¨H1¨HãùYJN¬àBàù[ò›[€à[ô 
H»Yà
\›]Kù[ôÀõ[ô›
Hô]\õé»›]KúôYÀú\⁄
€€ôJ›]Kúõ⁄ôX›
JN»›]Kúõ⁄ôX›H›]Kù[ôÀú‹

N»›]KúŸ[X›YYH›]Kúõ⁄ôX›õ^Y\úÀú€€YJ

HOàöYOOH›]KúŸ[X›YY
H»›]KúŸ[X›YYà›]Kúõ⁄ôX›õ^Y\úÀò]
LJOÀöYàé»ô[ô\ê[

N»Ÿ]›]\ ±$0Ë»Ëà0ËX»ãùYJN»Bàù[ò›[€àôY 
H»Yà
\›]KúôYÀõ[ô›
Hô]\õé»›]Kù[ôÀú\⁄
€€ôJ›]Kúõ⁄ôX›
JN»›]Kúõ⁄ôX›H›]KúôYÀú‹

N»ô[ô\ê[

N»Ÿ]›]\ ±$0Ë»0ËH8n®ZHãùYJN»Bàù[ò›[€à›⁄]⁄XäXäH¬àÿ›[Y[ùú]Y\ûTŸ[X›‹ê[
ãùXãXù]€àäKôõ‹ëXX⁄

ù]€äHOàù]€ãò€\‹”\›ùŸŸ€JòX›]ôHãù]€ãô]\Ÿ]ùXàOOHXäJN¬àÿ›[Y[ùú]Y\ûTŸ[X›‹ê[
ãùXã\YŸHäKôõ‹ëXX⁄

YŸJHOàYŸKò€\‹”\›ùŸŸ€JòX›]ôHãYŸKô]\Ÿ]úYŸHOOHXäJN¬àBàù[ò›[€à›⁄]⁄€‹ö‹‹XŸT[ô[
[ô[
H¬àÿ›[Y[ùú]Y\ûTŸ[X›‹ê[
ãõYù]XàäKôõ‹ëXX⁄

ù]€äHOà¬à€€ú›X›]ôHHù]€ãô]\Ÿ]õYùXàOOH[ô[¬àù]€ãò€\‹”\›ùŸŸ€JòX›]ôHãX›]ôJN»ù]€ãúŸ]]öXù]Jò\öXK\Ÿ[X›Yã›ö[ô X›]ôJJN¬àJN¬àÿ›[Y[ùú]Y\ûTŸ[X›‹ê[
ãõYù\YŸHäKôõ‹ëXX⁄

YŸJHOà¬à€€ú›X›]ôHHYŸKöYOOH
[ô[OOHõXúò\ûHà»õYùXúò\ûTYŸHààõYù^Y\ú‘YŸHäN¬àYŸKò€\‹”\›ùŸŸ€JòX›]ôHãX›]ôJN»YŸKöY[àHXX›]ôN¬àJN¬àBàù[ò›[€àŸ]\YôôX›‹õ›\ 
H¬àÿ›[Y[ùú]Y\ûTŸ[X›‹ê[
ãôYôôX›\ŸX›[€àäKôõ‹ëXX⁄

ŸX›[€äHOà¬à€€ú›XY[ô»HŸX›[€ãú]Y\ûTŸ[X›‹äö»äN»Yà
ZXY[ô»XY[ôÀô]\Ÿ]òõ›[ô
Hô]\õé¬àXY[ôÀô]\Ÿ]òõ›[ôHåHé»XY[ôÀùXí[ô^H»XY[ôÀúŸ]]öXù]Júõ€Hãòù]€àäN»XY[ôÀúŸ]]öXù]Jò\öXKY^[ôYãôò[ŸHäN»ŸX›[€ãò€\‹”\›òY
ò€€\ŸYäN¬à€€ú›ŸŸ€HH

HOà»€€ú›^[ôYHŸX›[€ãò€\‹”\›ùŸŸ€Jò€€\ŸYäHOOHò[ŸN»XY[ôÀúŸ]]öXù]Jò\öXKY^[ôYã›ö[ô ^[ôY
JN»N¬àXY[ôÀòY]ô[ù\›[ô\äò€X⁄»ãŸŸ€JN»XY[ôÀòY]ô[ù\›[ô\äöŸ^Y›€àã
]ô[ù
HOà»Yà
]ô[ùöŸ^HOOHë[ù\àà]ô[ùöŸ^HOOHàäH»]ô[ùúô]ô[ùYò][

N»ŸŸ€J
N»HJN¬àJN¬àBàù[ò›[€àŸ]\[›[€ì‹[€ú 
H»[›[€ì‹[€úÀôõ‹ëXX⁄

€Xô[ò[YWJHOà»€€ú›‹[€àHÿ›[Y[ùò‹ôX]Q[[Y[ù
õ‹[€àäN»‹[€ãù^€€ù[ùHXô[»‹[€ãùò[YHHò[YN»	
õ[›[€îŸ[X›äKò\[ô⁄[
‹[€äN»JN»Bàù[ò›[€àŸ]\]ô[ù 
H¬àŸ]\[›[€ì‹[€ú 
N¬àŸ]\YôôX›‹õ›\ 
N¬à	
úÿ[\TÿŸ[ôPù]€àäKòY]ô[ù\›[ô\äò€X⁄»ã‹[îÿ[\TÿŸ[ôJN»	
õô]‘õ⁄ôX›ù]€àäKòY]ô[ù\›[ô\äò€X⁄»ã‹ôX]Sô]‘õ⁄ôX›
N»	
õ‹[îõ⁄ôX›ù]€àäKòY]ô[ù\›[ô\äò€X⁄»ã

HOà	
úõ⁄ôX›ö[R[ú]äKò€X⁄ 
JN»	
úÿ]ôTõ⁄ôX›ù]€àäKòY]ô[ù\›[ô\äò€X⁄»ã›€õÿYõ⁄ôX›
N»	
ô^‹ùöY[–ù]€àäKòY]ô[ù\›[ô\äò€X⁄»ã^‹ùöY[ N¬à	
õXúò\ûP[ö[X]Yù]€àäKòY]ô[ù\›[ô\äò€X⁄»ã

HOà‹[îÿ[\TÿŸ[ôJåMééHäJN»	
õXúò\ûT‹ùòZ]ù]€àäKòY]ô[ù\›[ô\äò€X⁄»ã

HOà‹[îÿ[\TÿŸ[ôJéNåMàäJN»	
õXúò\ûS‹öY⁄[ò[ù]€àäKòY]ô[ù\›[ô\äò€X⁄»ã‹[ì‹öY⁄[ò[ÿŸ[ôJN»	
õXúò\ûPõ[ö–ù]€àäKòY]ô[ù\›[ô\äò€X⁄»ã

HOà»Yà
‹ôX]Sô]‘õ⁄ôX›

JH›⁄]⁄€‹ö‹‹XŸT[ô[
õ^Y\ú»äN»JN¬à	
õXúò\ûR[ù]€àäKòY]ô[ù\›[ô\äò€X⁄»ã

HOà⁄›’ÿ\›
ê›õ
”éà8nÏH0Ë[àxnÊ⁄H0≠»›õ
”ŒàxnÁ»0≠»›õ
‘Œà1¨Hú›]0≠»›õ
—Nàxn©]öY[»0≠»›õ
÷ã÷NàËà0ËXÀ€0ËH8n®ZH0≠»›õ
—àö0Ëõà8nÊ‹0≠»‹XŸNà0Ë]Ÿ8nÍ€ô»äJN¬àÿ›[Y[ùú]Y\ûTŸ[X›‹ê[
ãõYù]XàäKôõ‹ëXX⁄

ù]€äHOàù]€ãòY]ô[ù\›[ô\äò€X⁄»ã

HOà›⁄]⁄€‹ö‹‹XŸT[ô[
ù]€ãô]\Ÿ]õYùXäJJN¬à	
úõ⁄ôX›ö[R[ú]äKòY]ô[ù\›[ô\äò⁄[ôŸHã
]ô[ù
HOà»Yà
]ô[ùù\ôŸ]ôö[\÷ÃJH‹[îõ⁄ôX›ö[J]ô[ùù\ôŸ]ôö[\÷ÃJN»]ô[ùù\ôŸ]ùò[YHHàé»JN¬à	
ö[XYŸQö[R[ú]äKòY]ô[ù\›[ô\äò⁄[ôŸHã
]ô[ù
HOà»Àããô]ô[ùù\ôŸ]ôö[\◊Kôõ‹ëXX⁄
Y[XYŸQö[JN»]ô[ùù\ôŸ]ùò[YHHàé»JN»	
ò]Y[—ö[R[ú]äKòY]ô[ù\›[ô\äò⁄[ôŸHã
]ô[ù
HOà»Yà
]ô[ùù\ôŸ]ôö[\÷ÃJHY]Y[—ö[J]ô[ùù\ôŸ]ôö[\÷ÃJN»]ô[ùù\ôŸ]ùò[YHHàé»JN¬à	
ò€X\ê]Y[–ù]€àäKòY]ô[ù\›[ô\äò€X⁄»ã€X\ê]Y[ N»	
òY[\S^Y\êù]€àäKòY]ô[ù\›[ô\äò€X⁄»ãY[\S^Y\äN»	
ô\Xÿ]S^Y\êù]€àäKòY]ô[ù\›[ô\äò€X⁄»ã\Xÿ]S^Y\äN»	
ô[]S^Y\êù]€àäKòY]ô[ù\›[ô\äò€X⁄»ã[]S^Y\äN¬à	
õ[›ôS^Y\ï\ù]€àäKòY]ô[ù\›[ô\äò€X⁄»ã

HOà[›ôS^Y\äJJN»	
õ[›ôS^Y\ë›€êù]€àäKòY]ô[ù\›[ô\äò€X⁄»ã

HOà[›ôS^Y\äLJJN»	
ù[ô–ù]€àäKòY]ô[ù\›[ô\äò€X⁄»ã[ô N»	
úôY–ù]€àäKòY]ô[ù\›[ô\äò€X⁄»ãôY N¬à	
ù[Y[[ôUŸŸ€Pù]€àäKòY]ô[ù\›[ô\äò€X⁄»ã

HOà»›]Kù[Y[[ôUö\⁄XõHH\›]Kù[Y[[ôUö\⁄XõN»ô[ô\ê[

N»JN»	
ù[Y[[ôT›\ùù]€àäKòY]ô[ù\›[ô\äò€X⁄»ã

HOà»›]Kú^Z[ô»Hò[ŸN»	
ú^Pù]€àäKù^€€ù[ùH∏•≠àé»ŸYZ 
N»JN»	
ú^Pù]€àäKòY]ô[ù\›[ô\äò€X⁄»ãŸŸ€T^JN»	
ù[Y[[ôTò[ôŸHäKòY]ô[ù\›[ô\äö[ú]ã
]ô[ù
HOàŸYZ ]ô[ùù\ôŸ]ùò[YJJN»	
õ€‹ô]öY]“[ú]äKòY]ô[ù\›[ô\äò⁄[ôŸHã
]ô[ù
HOà»›]Kõ€‹ô]öY]»H]ô[ùù\ôŸ]ò⁄X⁄ŸY»JN¬à	
ò\‹X›ò][‘Ÿ[X›äKòY]ô[ù\›[ô\äò⁄[ôŸHã⁄[ôŸP\‹X›
N»	
òÿ[Y\òTŸ[X›äKòY]ô[ù\›[ô\äò⁄[ôŸHã
]ô[ù
HOàŸ]ÿ[Y\òJòÿ[Y\òHã]ô[ùù\ôŸ]ùò[YJJN»	
ûõ€€R[ú]äKòY]ô[ù\›[ô\äò⁄[ôŸHã
]ô[ù
HOàŸ]ÿ[Y\òJûõ€€Hã€[\
]ô[ùù\ôŸ]ùò[YKÃ
JJN¬à	
úõ⁄ôX›]R[ú]äKòY]ô[ù\›[ô\äò⁄[ôŸHã
]ô[ù
HOà\]Tõ⁄ôX›Ÿ][ô ù]Hã]ô[ùù\ôŸ]ùò[YKùö[J
Kú€XŸJå
Hë8nÏH0Ë[à⁄xn©^H]Hã±$0Ë»1$xnÂZH0Íõà8nÏH0Ë[àäJN¬à	
ô\ò][€í[ú]äKòY]ô[ù\›[ô\äò⁄[ôŸHã\]Q\ò][€äN»	
õ›]]⁄YŸ[X›äKòY]ô[ù\›[ô\äò⁄[ôŸHã
]ô[ù
HOà\]Tõ⁄ôX›Ÿ][ô õ›]]›⁄Yãù[Xô\ä]ô[ùù\ôŸ]ùò[YJK±$0Ë»1$xnÂZH1$xnÊH0Ëõà⁄xn®⁄HäJN»	
ôú‘Ÿ[X›äKòY]ô[ù\›[ô\äò⁄[ôŸHã
]ô[ù
HOà\]Tõ⁄ôX›Ÿ][ô ôú»ãù[Xô\ä]ô[ùù\ôŸ]ùò[YJK±$0Ë»1$xnÂZH8n‰X»1$xnÊH⁄[ô»0ÎöäJN¬à	
ò]Y[‘›\ù[ú]äKòY]ô[ù\›[ô\äò⁄[ôŸHã\]P]Y[‘›\ù
N»	
ù\ŸP]Y[’\õù]€àäKòY]ô[ù\›[ô\äò€X⁄»ã\ŸP]Y[’\õ
N¬à	
õ[›[€îŸ[X›äKòY]ô[ù\›[ô\äò⁄[ôŸHã
]ô[ù
HOà⁄[ôŸS[›[€ä]ô[ùù\ôŸ]ùò[YJJN»	
úô\Ÿ][›[€êù]€àäKòY]ô[ù\›[ô\äò€X⁄»ãô\Ÿ][›[€äN¬àö[ô^Y\ëöY[
ú][ú]ãú]ﬁã
ò[YJHOà€[\
ò[YKMçç
JN»ö[ô^Y\ëöY[
ú]R[ú]ãú]ﬁHã
ò[YJHOà€[\
ò[YKMçç
JN»ö[ô^Y\ëöY[
ú]ô[ô[ú]ãú]ÿô[ôã
ò[YJHOà€[\
ò[YKLÃåÃå
JN»ö[ô^Y\ëöY[
ô^][ú]ãô^]ﬁã
ò[YJHOà€[\
ò[YKMçç
JN»ö[ô^Y\ëöY[
ô^]R[ú]ãô^]ﬁHã
ò[YJHOà€[\
ò[YKMçç
JN»ö[ô^Y\ëöY[
ö€[YR[ú]ãö€›[YHã
ò[YJHOà€[\
ò[YKÕå
JN»ö[ô^Y\ëöY[
ô\[ú]ãô\ã
ò[YJHOà€[\
ò[YKJJN¬àö[ô^Y\ëöY[
ò[\]YR[ú]ãò[\]YHã
ò[YJHOà€[\
ò[YKL
JN»ö[ô^Y\ëöY[
ú\ö[Ÿ[ú]ãú\ö[Ÿã
ò[YJHOà€[\
ò[YKåKÕå
JN»ö[ô^Y\ëöY[
ò[ò⁄‹îŸ[X›ãò[ò⁄‹àäN»ö[ô^Y\ëöY[
õ€‹[ú]ãõ€‹äN¬àö[ô^Y\ëöY[
û[ú]ãûã
ò[YJHOà€[\
ò[YKLÃå
JN»ö[ô^Y\ëöY[
ûR[ú]ãûHã
ò[YJHOà€[\
ò[YKLÃå
JN»ö[ô^Y\ëöY[
ù⁄Y[ú]ãù⁄Yã
ò[YJHOà€[\
ò[YKKç
JN»ö[ô^Y\ëöY[
öZY⁄[ú]ãöZY⁄ã
ò[YJHOà€[\
ò[YKKç
JN»ö[ô^Y\ëöY[
úõ›][€í[ú]ãúõ›][€àã
ò[YJHOà€[\
ò[YKLÕåÕå
JN»ö[ô^Y\ëöY[
ú›\ù[ú]ãú›\ùã
ò[YJHOà€[\
ò[YKÕå
JN»ö[ô^Y\ëöY[
ô[ô[ú]ãô[ôã
ò[YJHOà€[\
ò[YKÕå
JN»ö[ô^Y\ëöY[
õ‹X⁄]R[ú]ãõ‹X⁄]Hã
ò[YJHOà€[\
ò[YKL
H»L
N»ö[ô^Y\ëöY[
õÿ⁄“[ú]ãú‹⁄][€ó€ÿ⁄ŸYäN»ö[ô^Y\ëöY[
ú⁄Y›“[ú]ãú⁄Y›»äN¬àö[ô^Y\ëöY[
òúöY⁄ô\‹“[ú]ãòúöY⁄ô\‹»ã
ò[YJHOà€[\
ò[YKLLL
JN»ö[ô^Y\ëöY[
ôõX⁄Ÿ\îŸ[X›ãôõX⁄Ÿ\àäN»ö[ô^Y\ëöY[
ôõX⁄Ÿ\í[ù[ú⁄]R[ú]ãôõX⁄Ÿ\ó⁄[ù[ú⁄]Hã
ò[YJHOà€[\
ò[YKL
JN»ö[ô^Y\ëöY[
ôõX⁄Ÿ\î‹YY[ú]ãôõX⁄Ÿ\ó‹‹YYã
ò[YJHOà€[\
ò[YKåKå
JN¬àö[ô^Y\ëöY[
ô€›—[òXõY[ú]ãô€›◊Ÿ[òXõYäN»ö[ô^Y\ëöY[
ô€›‘òY]\“[ú]ãô€›◊‹òY]\»ã
ò[YJHOà€[\
ò[YKMå
JN»ö[ô^Y\ëöY[
ô€›‘›ô[ô›[ú]ãô€›◊‹›ô[ô›ã
ò[YJHOà€[\
ò[YKL
H»L
N»ö[ô^Y\ëöY[
ô€›–€€‹í[ú]ãô€›◊ÿ€€‹àäN»ö[ô^Y\ëöY[
ò\X\ò[òŸTŸ[X›ãò\X\ò[òŸHäN»ö[ô^Y\ëöY[
ò\X\ò[òŸQ\ò][€í[ú]ãò\X\ò[òŸWŸ\ò][€àã
ò[YJHOà€[\
ò[YKÕå
JN¬àö[ô^Y\ëöY[
ú⁄Y›–[ô€R[ú]ãú⁄Y›◊ÿ[ô€Hã
ò[YJHOà€[\
ò[YKLÕåÕå
JN»ö[ô^Y\ëöY[
ú⁄Y›—\›[òŸR[ú]ãú⁄Y›◊Ÿ\›[òŸHã
ò[YJHOà€[\
ò[YKå
JN»ö[ô^Y\ëöY[
ú⁄Y›–õ\í[ú]ãú⁄Y›◊ÿõ\àã
ò[YJHOà€[\
ò[YK
JN»ö[ô^Y\ëöY[
ú⁄Y›”‹X⁄]R[ú]ãú⁄Y›◊€‹X⁄]Hã
ò[YJHOà€[\
ò[YKL
H»L
N¬àö[ô^Y\ëöY[
úò^\“[ú]ãúò^\»ã
ò[YJHOà€[\
ò[YKL
JN»ö[ô^Y\ëöY[
úò^\–[ô€R[ú]ãúò^\◊ÿ[ô€Hã
ò[YJHOà€[\
ò[YKLÕåÕå
JN»ö[ô^Y\ëöY[
úò^\’⁄Y[ú]ãúò^\◊›⁄Yã
ò[YJHOà€[\
ò[YKKMå
JN¬àö[ô^Y\ëöY[
ú\ùX€\“[ú]ãú\ùX€\»ã
ò[YJHOà€[\
ò[YKå
JN»ö[ô^Y\ëöY[
ú\ùX€T⁄^ôR[ú]ãú\ùX€W‹⁄^ôHã
ò[YJHOà€[\
ò[YKçKÃ
JN»ö[ô^Y\ëöY[
ú\ùX€T‹YY[ú]ãú\ùX€W‹‹YYã
ò[YJHOà€[\
ò[YKå
JN»ö[ô^Y\ëöY[
ôõŸ“[ú]ãôõŸ»ã
ò[YJHOà€[\
ò[YKL
JN¬àö[ô^Y\ëöY[
ò€€‹î⁄Yù[ú]ãò€€‹ó‹⁄Yùã
ò[YJHOà€[\
ò[YKL
JN»ö[ô^Y\ëöY[
ò€€‹ëúõ€R[ú]ãò€€‹óŸúõ€HäN»ö[ô^Y\ëöY[
ò€€‹ï“[ú]ãò€€‹ó›»äN¬à	
ò\Tô\Ÿ]ù]€àäKòY]ô[ù\›[ô\äò€X⁄»ã\Tô\Ÿ]
N»	
úô\Ÿ]YôôX›–ù]€àäKòY]ô[ù\›[ô\äò€X⁄»ãô\Ÿ]YôôX› N¬àÿ›[Y[ùú]Y\ûTŸ[X›‹ê[
ãùXãXù]€àäKôõ‹ëXX⁄

ù]€äHOàù]€ãòY]ô[ù\›[ô\äò€X⁄»ã

HOà›⁄]⁄Xäù]€ãô]\Ÿ]ùXäJJN¬àÿ[ùò\ÀòY]ô[ù\›[ô\äú⁄[ù\ô›€àã⁄[ù\ë›€äN»ÿ[ùò\ÀòY]ô[ù\›[ô\äú⁄[ù\õ[›ôHã⁄[ù\ì[›ôJN»ÿ[ùò\ÀòY]ô[ù\›[ô\äú⁄[ù\ù\ã⁄[ù\ï\
N»ÿ[ùò\ÀòY]ô[ù\›[ô\äú⁄[ù\òÿ[òŸ[ã⁄[ù\ï\
N¬à⁄[ô›ÀòY]ô[ù\›[ô\äúô\⁄^ôHãô[ô\êÿ[ùò\ N¬à⁄[ô›ÀòY]ô[ù\›[ô\äòôYõ‹ô][õÿYã
]ô[ù
HOà»Yà
›]Kô\ùJH»]ô[ùúô]ô[ùYò][

N»]ô[ùúô]\õïò[YHHàé»HJN¬à⁄[ô›ÀòY]ô[ù\›[ô\äôòY€›ô\àã
]ô[ù
HOà»Yà
Àããä]ô[ùô]Uò[úŸô\èÀö][\»◊JWKú€€YJ
][JHOà][Kö⁄[ôOOHôö[HäJH]ô[ùúô]ô[ùYò][

N»JN¬à⁄[ô›ÀòY]ô[ù\›[ô\äôõ‹ã
]ô[ù
HOà¬à€€ú›ö[\»HÀããä]ô[ùô]Uò[úŸô\èÀôö[\»◊JWN»€€ú›[XYŸ\»Hö[\Àôö[\ä
ö[JHOàö[Kù\Kú›\ù’⁄]
ö[XYŸK»äJN¬àYà
[XYŸ\Àõ[ô›
H»]ô[ùúô]ô[ùYò][

N»[XYŸ\Àôõ‹ëXX⁄
Y[XYŸQö[JN»BàJN¬à⁄[ô›ÀòY]ô[ù\›[ô\äöŸ^Y›€àã
]ô[ù
HOà¬à€€ú›\[ô»H»íSîUãî—SP’ãïVTëPHóKö[ò€Y\ ÿ›[Y[ùòX›]ôQ[[Y[ùÀùY”ò[YJN¬àYà

]ô[ùò›õŸ^H]ô[ùõY]RŸ^JH	âàY]ô[ùò[Ÿ^JH¬à€€ú›Ÿ^HH]ô[ùöŸ^Kù”›Ÿ\êÿ\ŸJ
N¬àYà
Ÿ^HOOHõàà	âà]\[ô H»]ô[ùúô]ô[ùYò][

N»‹ôX]Sô]‘õ⁄ôX›

N»ô]\õé»BàYà
Ÿ^HOOHõ»à	âà]\[ô H»]ô[ùúô]ô[ùYò][

N»	
úõ⁄ôX›ö[R[ú]äKò€X⁄ 
N»ô]\õé»BàYà
Ÿ^HOOHú»äH»]ô[ùúô]ô[ùYò][

N»›€õÿYõ⁄ôX›

N»ô]\õé»BàYà
Ÿ^HOOHôHà	âà]\[ô H»]ô[ùúô]ô[ùYò][

N»^‹ùöY[ 
N»ô]\õé»BàYà
Ÿ^HOOHôà	âà]\[ô»	âàŸ[X›Y^Y\ä
JH»]ô[ùúô]ô[ùYò][

N»\Xÿ]S^Y\ä
N»ô]\õé»BàYà
Ÿ^HOOHûàà	âà]\[ô H»]ô[ùúô]ô[ùYò][

N»]ô[ùú⁄YùŸ^H»ôY 
Hà[ô 
N»ô]\õé»BàYà
Ÿ^HOOHûHà	âà]\[ô H»]ô[ùúô]ô[ùYò][

N»ôY 
N»ô]\õé»BàYà
Ÿ^HOOHöHà	âà]\[ô H»]ô[ùúô]ô[ùYò][

N»	
ö[XYŸQö[R[ú]äKò€X⁄ 
N»ô]\õé»BàBàYà
]ô[ùò€ŸHOOHî‹XŸHà	âà]\[ô»	âàÿ›[Y[ùòX›]ôQ[[Y[ùÀùY”ò[YHOOHêïU”àäH»]ô[ùúô]ô[ùYò][

N»ŸŸ€T^J
N»ô]\õé»BàYà
]ô[ùöŸ^HOOHëåHäH»]ô[ùúô]ô[ùYò][

N»⁄›’ÿ\›
ê›õ
”éàxnÊ⁄H0≠»›õ
”ŒàxnÁ»0≠»›õ
‘Œà1¨H0≠»›õ
—Nàxn©]0≠»›õ
÷ã÷NàËà0ËXÀ€0ËH8n®ZH0≠»›õ
—àö0Ëõà8nÊ‹0≠»‹XŸNà0Ë]Ÿ8nÍ€ô»äN»ô]\õé»BàYà
\Ÿ[X›Y^Y\ä
H\[ô»ÿ›[Y[ùòX›]ôQ[[Y[ùÀùY”ò[YHOOHêïU”àäHô]\õé¬à€€ú››\H]ô[ùú⁄YùŸ^H»çHàN¬àYà
]ô[ùöŸ^HOOHê\úõ›”YùäH»]ô[ùúô]ô[ùYò][

N»ùYŸJ\›\
N»BàYà
]ô[ùöŸ^HOOHê\úõ›‘öY⁄äH»]ô[ùúô]ô[ùYò][

N»ùYŸJ›\
N»BàYà
]ô[ùöŸ^HOOHê\úõ›’\äH»]ô[ùúô]ô[ùYò][

N»ùYŸJ\›\
N»BàYà
]ô[ùöŸ^HOOHê\úõ›—›€àäH»]ô[ùúô]ô[ùYò][

N»ùYŸJ›\
N»BàYà
]ô[ùöŸ^HOOHë[]Hà]ô[ùöŸ^HOOHêòX⁄‹‹XŸHäH»]ô[ùúô]ô[ùYò][

N»[]S^Y\ä
N»BàJN¬àBàŸ]\]ô[ù 
N»ô[ô\ê[

N»Ÿ]›]\ ±$[ô»xnÁ»¯n®€öxn™›x†)àäN»‹[îÿ[\TÿŸ[ôJ
N¬üJJ
N¬