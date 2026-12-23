(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const canvas = $("previewCanvas");
  const bubbleContentCanvas = document.createElement("canvas");
  let bubbleFrameImage = null;
  const audioPlayer = $("audioPlayer");
  const motionOptions = [
    ["Đứng yên", "still"], ["Đung đưa", "sway"], ["Trôi ngang", "drift"],
    ["Nhấp nhô", "float"], ["Bật lên", "pop"], ["Xoay vòng", "spin"],
    ["Bay đường cong", "curve"], ["Vào – dừng – ra", "enter_exit"],
    ["Parallax", "parallax"], ["Vỗ cánh trái", "wing_left"], ["Vỗ cánh phải", "wing_right"],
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
  const bubbleDefaults = () => ({
    enabled: false, shape: "circle", background: "#211d39", frame_data: "", frame_name: "",
    diameter: 82, center: 50, flight: "hover", direction: "bottom_to_top",
    initial_scale: 45, sway: 30, brightness: 0, opacity: 100,
    ink_enabled: true, color_enabled: true, pcut_enabled: true,
    ink_percent: 60, color_percent: 10, pcut_percent: 40,
  });
  const baseLayer = (name = "Lớp giấy") => ({
    name, image: "", id: crypto.randomUUID ? crypto.randomUUID().replaceAll("-", "") : `${Date.now()}${Math.random()}`,
    x: 800, y: 450, width: 400, height: 300, rotation: 0, opacity: 1, visible: true,
    ...motionDefaults, template_slot: "", fit: "stretch", start: 0, end: 30,
    ...effectDefaults, bubble_stage: "pcut",
    position_locked: false, effect_preset: "custom",
  });
  const newProject = (aspect = "16:9") => ({
    format: "paper-cut-studio", version: 2, title: "Dự án giấy Lite", duration: 30,
    audio_source: "", audio_data: "", audio_mime: "", audio_duration: 0, audio_start: 0,
    fps: 30, output_width: aspect === "9:16" ? 1080 : 1920, zoom: 6, camera: "in",
    aspect_ratio: aspect, layers: [], lite_bubble: bubbleDefaults(),
  });

  const state = {
    project: newProject(), selectedId: "", time: 0, playing: false, dirty: false,
    activeTab: "motion",
    timelineVisible: true, drag: null, stage: null, imageCache: new Map(),
    undo: [], redo: [], audioUrl: "", lastFrame: 0, loopPreview: true,
    layerDragId: "", exporting: false, exportRecorder: null, timelineScrubbing: false, amplitudeSliderActive: false,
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
  function changed(message = "Đã cập nhật") {
    state.dirty = true;
    renderAll();
    setStatus(`${message} · chưa lưu`, true);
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
    image.onerror = () => setStatus(`Không đọc được ảnh của lớp “${layer.name}”`, true);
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
  function bubbleStageAt(time, duration, settings) {
    let rows = [
      { id: "ink", enabled: settings.ink_enabled, weight: Number(settings.ink_percent) || 0 },
      { id: "color", enabled: settings.color_enabled, weight: Number(settings.color_percent) || 0 },
      { id: "pcut", enabled: settings.pcut_enabled, weight: Number(settings.pcut_percent) || 0 },
    ].filter((row) => row.enabled);
    if (!rows.length) return { id: "pcut", progress: 1, rows: [], all: true };
    let total = rows.reduce((sum, row) => sum + row.weight, 0);
    if (total <= 0) { rows.forEach((row) => { row.weight = 1; }); }
    else rows = rows.filter((row) => row.weight > 0);
    total = rows.reduce((sum, row) => sum + row.weight, 0);
    let cursor = clamp(time / Math.max(.1, duration), 0, .999999) * total;
    let index = 0;
    for (; index < rows.length - 1 && cursor >= rows[index].weight; index += 1) cursor -= rows[index].weight;
    const row = rows[index];
    return { id: row.id, progress: clamp(cursor / (row.weight || 1), 0, 1), rows, all: false };
  }
  function bubbleLayerOpacity(layer, phase) {
    if (phase.all) return 1;
    const order = ["ink", "color", "pcut"], ids = phase.rows.map((row) => row.id);
    const desired = order.indexOf(["ink", "color", "pcut"].includes(layer.bubble_stage) ? layer.bubble_stage : "pcut");
    let target = ids.findIndex((id) => order.indexOf(id) >= desired);
    if (target < 0) target = ids.length - 1;
    const current = ids.indexOf(phase.id);
    return target < current ? 1 : target > current ? 0 : phase.progress;
  }
  function bubblePose(settings, size, time) {
    const centerX = .5, centerY = clamp(settings.center, 30, 70) / 100;
    if (settings.flight === "classic") return { x: size.width * centerX, y: size.height * centerY, scale: clamp(settings.diameter, 30, 150) / 100 };
    const paths = {
      bottom_to_top: [[.5, 1.06], [.5, -.06]], top_to_bottom: [[.5, -.06], [.5, 1.06]],
      left_to_right: [[-.06, centerY], [1.06, centerY]], right_to_left: [[1.06, centerY], [-.06, centerY]],
    };
    const [from, to] = paths[settings.direction] || paths.bottom_to_top;
    const u = clamp(time / Math.max(.1, state.project.duration), 0, 1);
    let x, y, distance;
    if (settings.flight === "drift") {
      x = from[0] + (to[0] - from[0]) * u; y = from[1] + (to[1] - from[1]) * u; distance = Math.abs(2 * u - 1);
    } else if (u < .2) {
      const p = u / .2, eased = p * p * (3 - 2 * p);
      x = from[0] + (centerX - from[0]) * eased; y = from[1] + (centerY - from[1]) * eased; distance = 1 - eased;
    } else if (u > .8) {
      const p = (u - .8) / .2, eased = p * p * (3 - 2 * p);
      x = centerX + (to[0] - centerX) * eased; y = centerY + (to[1] - centerY) * eased; distance = eased;
    } else { x = centerX; y = centerY; distance = 0; }
    const wobble = Math.sin(time * 1.8) * clamp(settings.sway, 0, 150) / 100 * .018;
    if (settings.direction === "left_to_right" || settings.direction === "right_to_left") y += wobble; else x += wobble;
    const initial = clamp(settings.initial_scale, 10, 100) / 100;
    return { x: x * size.width, y: y * size.height,
      scale: clamp(settings.diameter, 30, 150) / 100 * (initial + (1 - initial) * (1 - distance)) };
  }
  function drawBubblePreview(context, size, time, settings, phase) {
    const cropCanvas = bubbleContentCanvas;
    if (cropCanvas.width !== size.width || cropCanvas.height !== size.height) { cropCanvas.width = size.width; cropCanvas.height = size.height; }
    renderCanvas(cropCanvas, time, false, true, phase);
    context.fillStyle = settings.background; context.fillRect(0, 0, size.width, size.height);
    const pose = bubblePose(settings, size, time);
    const diameter = Math.min(size.width, size.height) * pose.scale;
    const x = pose.x - diameter / 2, y = pose.y - diameter / 2, rectShape = settings.shape === "rect";
    const radius = diameter * .13, path = new Path2D();
    if (rectShape && path.roundRect) path.roundRect(x, y, diameter, diameter, radius);
    else if (rectShape) path.rect(x, y, diameter, diameter);
    else path.ellipse(pose.x, pose.y, diameter / 2, diameter / 2, 0, 0, Math.PI * 2);
    context.save(); context.shadowColor = "rgba(5,9,23,.58)"; context.shadowBlur = diameter * .065;
    context.fillStyle = "rgba(218,229,248,.1)"; context.fill(path); context.restore();
    context.save(); context.clip(path); context.globalAlpha = clamp(settings.opacity, 0, 100) / 100;
    context.filter = `brightness(${Math.max(0, 100 + clamp(settings.brightness, -100, 100))}%)`;
    const sourceCrop = Math.min(cropCanvas.width, cropCanvas.height);
    context.drawImage(cropCanvas, (cropCanvas.width - sourceCrop) / 2, (cropCanvas.height - sourceCrop) / 2,
      sourceCrop, sourceCrop, x, y, diameter, diameter); context.restore();
    context.save();
    if (settings.frame_data) {
      if (!bubbleFrameImage || bubbleFrameImage._src !== settings.frame_data) {
        bubbleFrameImage = new Image(); bubbleFrameImage._src = settings.frame_data;
        bubbleFrameImage.onload = () => renderCanvas(); bubbleFrameImage.src = settings.frame_data;
      }
      if (bubbleFrameImage.complete && bubbleFrameImage.naturalWidth) context.drawImage(bubbleFrameImage, x, y, diameter, diameter);
    } else {
      const rim = context.createRadialGradient(pose.x - diameter * .17, y + diameter * .12, diameter * .08, pose.x, pose.y, diameter * .54);
      rim.addColorStop(0, "rgba(255,255,255,.04)"); rim.addColorStop(.72, "rgba(196,208,244,.12)"); rim.addColorStop(.9, "rgba(255,255,255,.72)"); rim.addColorStop(.96, "rgba(206,165,255,.82)"); rim.addColorStop(1, "rgba(255,247,220,.9)");
      context.strokeStyle = rim; context.lineWidth = Math.max(4, diameter * .035); context.stroke(path);
      context.strokeStyle = "rgba(255,255,255,.72)"; context.lineWidth = Math.max(1.5, diameter * .008);
      context.beginPath();
      if (rectShape && context.roundRect) context.roundRect(x + diameter * .035, y + diameter * .035, diameter * .93, diameter * .93, radius * .8);
      else if (rectShape) context.rect(x + diameter * .035, y + diameter * .035, diameter * .93, diameter * .93);
      else context.ellipse(pose.x, pose.y, diameter * .465, diameter * .465, 0, 0, Math.PI * 2);
      context.stroke();
      context.fillStyle = "rgba(255,255,255,.68)"; context.beginPath();
      context.ellipse(pose.x - diameter * .26, pose.y - diameter * .29, diameter * .028, diameter * .012, -.45, 0, Math.PI * 2); context.fill();
    }
    context.restore();
  }
  function renderCanvas(target = canvas, time = state.time, showSelection = true, renderInsideBubble = false, bubblePhase = null) {
    const preview = target === canvas;
    const rect = preview ? canvas.getBoundingClientRect() : { width: target.width, height: target.height };
    if (!rect.width || !rect.height) return;
    const context = target.getContext("2d");
    const dpr = preview ? Math.max(1, window.devicePixelRatio || 1) : 1;
    if (preview) { target.width = Math.round(rect.width * dpr); target.height = Math.round(rect.height * dpr); }
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    const width = rect.width; const height = rect.height; const size = canvasSize();
    const scale = preview ? Math.min((width - 28) / size.width, (height - 28) / size.height) : Math.min(width / size.width, height / size.height);
    const stageWidth = size.width * scale; const stageHeight = size.height * scale;
    const stage = { x: (width - stageWidth) / 2, y: (height - stageHeight) / 2, width: stageWidth, height: stageHeight, scale };
    if (preview) state.stage = stage;
    context.clearRect(0, 0, width, height);
    context.fillStyle = preview ? "#e9e5db" : "#10335e"; context.fillRect(0, 0, width, height);
    context.save(); context.shadowColor = "rgba(30,40,34,.22)"; context.shadowBlur = preview ? 20 : 0; context.fillStyle = "#10335e";
    context.fillRect(stage.x, stage.y, stage.width, stage.height); context.restore();
    context.save(); context.beginPath(); context.rect(stage.x, stage.y, stage.width, stage.height); context.clip();
    context.translate(stage.x, stage.y); context.scale(stage.scale, stage.scale);
    const bubbleSettings = normalizeBubbleSettings(state.project.lite_bubble);
    const bubblePreview = !renderInsideBubble && (preview ? state.activeTab === "bubble" : bubbleSettings.enabled);
    if (bubblePreview) {
      const settings = bubbleSettings;
      const phase = bubbleStageAt(time, state.project.duration, settings);
      drawBubblePreview(context, size, time, settings, phase);
    } else {
    const cameraProgress = clamp(time / Math.max(.1, state.project.duration), 0, 1);
    const eased = cameraProgress * cameraProgress * (3 - 2 * cameraProgress);
    const cameraZoom = Number(state.project.zoom || 0) / 100;
    const cameraScale = state.project.camera === "in" ? 1 + cameraZoom * eased : state.project.camera === "out" ? 1 + cameraZoom * (1 - eased) : 1;
    const pan = cameraZoom * eased;
    const cameraX = (state.project.camera === "pan_right" ? 1 : state.project.camera === "pan_left" ? -1 : 0) * size.width * pan;
    const cameraY = (state.project.camera === "pan_down" ? 1 : state.project.camera === "pan_up" ? -1 : 0) * size.height * pan;
    context.translate(size.width / 2, size.height / 2); context.scale(cameraScale, cameraScale); context.translate(-size.width / 2, -size.height / 2); context.translate(cameraX, cameraY);
    const background = context.createLinearGradient(0, 0, 0, size.height); background.addColorStop(0, "#112f59"); background.addColorStop(1, "#2b79a1"); context.fillStyle = background; context.fillRect(0, 0, size.width, size.height);
    for (const layer of state.project.layers) {
      if (!layer.visible || time < layer.start || time > layer.end) continue;
      const bubbleAlpha = bubblePhase ? bubbleLayerOpacity(layer, bubblePhase) : 1;
      if (bubbleAlpha <= .001) continue;
      rememberImage(layer);
      const visual = motionVisual(layer, time); const effects = effectValues(layer, time); const local = Math.max(0, time - layer.start);
      context.save(); context.globalAlpha = clamp(visual.opacity, 0, 1) * bubbleAlpha; applyLayerTransform(context, layer, visual);
      const revealDuration = Math.max(.001, Number(layer.appearance_duration || 0));
      if (Number(layer.appearance_duration) > 0 && (layer.appearance === "wipe_down" || layer.appearance === "wipe_right" || layer.appearance === "radial")) {
        const progress = clamp(local / revealDuration, 0, 1); context.beginPath();
        if (layer.appearance === "wipe_down") context.rect(-layer.width / 2, -layer.height / 2, layer.width, layer.height * progress);
        else if (layer.appearance === "wipe_right") context.rect(-layer.width / 2, -layer.height / 2, layer.width * progress, layer.height);
        else context.ellipse(0, 0, layer.width / 2 * progress, layer.height / 2 * progress, 0, 0, Math.PI * 2);
        context.clip();
      }
      drawEffects(context, layer, time);
      if (layer.glow_enabled && effects.glow > 0) { context.shadowColor = hexToRgba(layer.glow_color, clamp(effects.glow, 0, 1)); context.shadowBlur = Number(layer.glow_radius || 18); }
      if (layer.shadow) {
        const shadowAngle = Number(layer.shadow_angle ?? 55) * Math.PI / 180; const distance = Number(layer.shadow_distance ?? 7);
        context.shadowColor = `rgba(35,42,38,${clamp(Number(layer.shadow_opacity ?? .28), 0, 1)})`;
        context.shadowBlur = Number(layer.shadow_blur ?? 0); context.shadowOffsetX = Math.cos(shadowAngle) * distance; context.shadowOffsetY = Math.sin(shadowAngle) * distance;
      }
      const shift = clamp(Number(layer.color_shift || 0), 0, 100) / 100;
      const hue = hueOf(layer.color_from) + (hueOf(layer.color_to) - hueOf(layer.color_from)) * ((Math.sin(time / Math.max(.1, Number(layer.period || 4)) * Math.PI * 2) + 1) / 2);
      context.filter = `brightness(${Math.max(0, 100 + effects.brightness)}%) hue-rotate(${hue * shift}deg)`;
      const image = state.imageCache.get(layerImageSource(layer));
      if (image && image.complete && image.naturalWidth) context.drawImage(image, -layer.width / 2, -layer.height / 2, layer.width, layer.height);
      else drawPlaceholder(context, layer);
      context.restore();
      if (showSelection && preview && layer.id === state.selectedId) {
        context.save(); applyLayerTransform(context, layer, visual); context.strokeStyle = "#f9f8ed"; context.setLineDash([12, 8]); context.lineWidth = 3 / stage.scale;
        context.strokeRect(-layer.width / 2, -layer.height / 2, layer.width, layer.height); context.restore();
      }
    }
    }
    context.restore();
    if (preview) $("emptyPreview").style.display = state.project.layers.length ? "none" : "grid";
  }
  function renderLayers() {
    const list = $("layersList");
    list.innerHTML = "";
    [...state.project.layers].reverse().forEach((layer) => {
      rememberImage(layer);
      const card = document.createElement("div");
      card.className = `layer-card${layer.id === state.selectedId ? " selected" : ""}`;
      card.dataset.id = layer.id;
      card.draggable = true;
      const image = document.createElement("img");
      image.className = "layer-thumb";
      image.alt = "";
      image.src = layerImageSource(layer) || "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='40'%3E%3Crect width='40' height='40' fill='%238ca47c'/%3E%3Cpath d='M7 31l9-10 7 6 5-5 6 9z' fill='%23f8f3e7'/%3E%3C/svg%3E";
      const text = document.createElement("div");
      text.innerHTML = `<div class="layer-name"></div><span class="layer-meta"></span>`;
      const layerName = text.querySelector(".layer-name");
      layerName.textContent = layer.name;
      layerName.title = "Bấm đúp để đổi tên lớp";
      layerName.addEventListener("dblclick", (event) => { event.stopPropagation(); startLayerRename(layer.id, layerName); });
      text.querySelector(".layer-meta").textContent = `${layer.motion} · ${Math.round(layer.opacity * 100)}%`;
      const lock = document.createElement("button");
      lock.className = `lock-button${layer.position_locked ? " locked" : ""}`;
      lock.textContent = layer.position_locked ? "🔒" : "⌑";
      lock.title = layer.position_locked ? "Mở khóa vị trí" : "Khóa vị trí";
      lock.setAttribute("aria-label", lock.title);
      lock.addEventListener("click", (event) => {
        event.stopPropagation();
        toggleLayerLock(layer.id);
      });
      const visibility = document.createElement("button");
      visibility.className = `lock-button${layer.visible ? "" : " locked"}`;
      visibility.textContent = layer.visible ? "◉" : "◎";
      visibility.title = layer.visible ? "Ẩn lớp" : "Hiện lớp";
      visibility.setAttribute("aria-label", visibility.title);
      visibility.addEventListener("click", (event) => { event.stopPropagation(); checkpoint(); layer.visible = !layer.visible; changed(layer.visible ? "Đã hiện lớp" : "Đã ẩn lớp"); });
      card.addEventListener("dragstart", (event) => { state.layerDragId = layer.id; event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", layer.id); });
      card.addEventListener("dragover", (event) => { if (state.layerDragId && state.layerDragId !== layer.id) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; } });
      card.addEventListener("drop", (event) => { event.preventDefault(); reorderLayer(state.layerDragId || event.dataTransfer.getData("text/plain"), layer.id); state.layerDragId = ""; });
      card.addEventListener("dragend", () => { state.layerDragId = ""; });
      card.append(image, text, visibility, lock);
      card.addEventListener("click", () => { selectLayer(layer.id); canvas.focus(); });
      list.appendChild(card);
    });
  }
  function startLayerRename(id, label) {
    const layer = state.project.layers.find((item) => item.id === id);
    if (!layer || label.querySelector("input")) return;
    const input = document.createElement("input");
    input.className = "layer-rename-input";
    input.type = "text";
    input.maxLength = 200;
    input.value = layer.name;
    label.replaceChildren(input);
    input.focus(); input.select();
    let finished = false;
    const finish = (save) => {
      if (finished) return;
      finished = true;
      const name = input.value.trim().slice(0, 200);
      if (save && name && name !== layer.name) {
        checkpoint(); layer.name = name; changed("Đã đổi tên lớp");
      } else renderLayers();
    };
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") { event.preventDefault(); finish(true); }
      if (event.key === "Escape") { event.preventDefault(); finish(false); }
      event.stopPropagation();
    });
    input.addEventListener("blur", () => finish(true));
  }
  function toggleLayerLock(id = state.selectedId) {
    const layer = state.project.layers.find((item) => item.id === id);
    if (!layer) return;
    checkpoint(); layer.position_locked = !layer.position_locked;
    changed(layer.position_locked ? "Đã khóa vị trí lớp" : "Đã mở khóa vị trí lớp");
  }
  function updateTimelineCursor() {
    const duration = Math.max(.1, state.project.duration);
    const value = clamp(state.time, 0, duration);
    $("timelineRange").max = duration;
    $("timelineRange").value = value;
    const endLabel = $("timelineEndLabel");
    if (endLabel) endLabel.textContent = `${Math.round(duration)}s`;
    $("timeLabel").textContent = `${formatTime(value)} / ${formatTime(duration)}`;
    document.querySelectorAll(".timeline-playhead").forEach((head) => { head.style.left = `${value / duration * 100}%`; head.parentElement?.setAttribute("aria-valuenow", String(value)); });
  }
  function renderTimeline() {
    const duration = Math.max(.1, state.project.duration);
    const ticks = $("timelineTicks");
    ticks.replaceChildren();
    const interval = Math.max(1, Math.ceil(duration / 7));
    const values = [];
    for (let value = 0; value < duration; value += interval) values.push(value);
    if (!values.length || values.at(-1) !== duration) values.push(duration);
    values.forEach((value) => {
      const tick = document.createElement("span");
      tick.className = "ruler-tick";
      tick.style.left = `${value / duration * 100}%`;
      tick.textContent = `${Math.round(value)}s`;
      ticks.appendChild(tick);
    });
    const tracks = $("timelineTracks");
    tracks.replaceChildren();
    const addTrack = (labelText, layer, isCamera = false) => {
      const track = document.createElement("div");
      track.className = `timeline-track${isCamera ? " camera-track" : ""}${layer?.id === state.selectedId ? " selected" : ""}${layer && !layer.visible ? " is-hidden" : ""}`;
      if (layer) track.dataset.id = layer.id;
      const label = document.createElement("button");
      label.type = "button";
      label.className = `timeline-track-label${layer?.id === state.selectedId ? " selected" : ""}${layer && !layer.visible ? " is-hidden" : ""}`;
      label.textContent = labelText;
      label.title = isCamera ? "Chọn cài đặt camera" : labelText;
      label.addEventListener("click", () => {
        if (isCamera) switchTab("camera");
        else if (layer) selectTimelineLayer(layer.id);
      });
      const area = document.createElement("div");
      area.className = "timeline-track-area";
      area.tabIndex = 0;
      area.setAttribute("role", "slider");
      area.setAttribute("aria-label", isCamera ? "Thời gian camera" : `Thời gian lớp ${labelText}`);
      area.setAttribute("aria-valuemin", "0"); area.setAttribute("aria-valuemax", String(duration));
      const clip = document.createElement("div");
      clip.className = "timeline-clip";
      const start = layer ? clamp(layer.start, 0, duration) : 0;
      const end = layer ? clamp(layer.end, start, duration) : duration;
      clip.style.left = `${start / duration * 100}%`;
      clip.style.width = `${Math.max(.35, (end - start) / duration * 100)}%`;
      const clipText = document.createElement("span");
      clipText.textContent = isCamera ? `Máy quay · ${state.project.camera}` : `${formatTime(start)}–${formatTime(end)}`;
      clip.appendChild(clipText);
      const head = document.createElement("div"); head.className = "timeline-playhead";
      area.append(clip, head);
      const updateFromPointer = (event) => {
        if (!state.timelineScrubbing || (event.pointerId !== undefined && area.hasPointerCapture && !area.hasPointerCapture(event.pointerId))) return;
        const rect = area.getBoundingClientRect();
        if (rect.width) seek((event.clientX - rect.left) / rect.width * duration);
      };
      area.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        if (layer) selectTimelineLayer(layer.id);
        state.timelineScrubbing = true;
        area.setPointerCapture(event.pointerId);
        updateFromPointer(event);
      });
      area.addEventListener("pointermove", updateFromPointer);
      area.addEventListener("keydown", (event) => {
        const step = event.shiftKey ? 1 : .1;
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault(); seek(state.time + (event.key === "ArrowRight" ? step : -step));
        } else if (event.key === "Home" || event.key === "End") {
          event.preventDefault(); seek(event.key === "Home" ? 0 : duration);
        }
      });
      const finishScrub = () => { state.timelineScrubbing = false; };
      area.addEventListener("pointerup", finishScrub); area.addEventListener("pointercancel", finishScrub); area.addEventListener("lostpointercapture", finishScrub);
      track.append(label, area); tracks.appendChild(track);
    };
    [...state.project.layers].reverse().forEach((layer) => {
      addTrack(layer.name, layer);
    });
    addTrack(`Camera · ${state.project.camera}`, null, true);
    updateTimelineCursor();
  }
  function selectTimelineLayer(id) {
    if (state.selectedId === id) return;
    state.selectedId = id;
    renderLayers(); renderInspector(); renderCanvas(); updateInspectorTabs();
    document.querySelectorAll(".timeline-track[data-id]").forEach((track) => {
      const selected = track.dataset.id === id;
      track.classList.toggle("selected", selected);
      track.querySelector(".timeline-track-label")?.classList.toggle("selected", selected);
    });
  }
  function setControl(id, value) { const element = $(id); if (element) element.value = value; }
  function updateInspectorTabs() {
    document.querySelectorAll(".tab-button").forEach((button) => {
      const requiresLayer = button.dataset.tab !== "camera";
      button.disabled = requiresLayer && !selectedLayer();
    });
    const activeTab = document.querySelector(".tab-button.active");
    if (activeTab?.disabled) switchTab("camera");
  }
  function toggleControls(disabled) {
    ["motionSelect", "amplitudeInput", "amplitudeSlider", "periodInput", "anchorSelect", "loopInput", "resetMotionButton",
      "xInput", "yInput", "widthInput", "heightInput", "rotationInput", "opacityInput", "startInput", "endInput", "lockInput", "shadowInput",
      "pathXInput", "pathYInput", "pathBendInput", "exitXInput", "exitYInput", "holdTimeInput", "depthInput",
      "presetSelect", "applyPresetButton", "resetEffectsButton", "brightnessInput", "flickerSelect", "flickerIntensityInput", "flickerSpeedInput",
      "glowEnabledInput", "glowRadiusInput", "glowStrengthInput", "glowColorInput", "appearanceSelect", "appearanceDurationInput",
      "shadowAngleInput", "shadowDistanceInput", "shadowBlurInput", "shadowOpacityInput", "raysInput", "raysAngleInput", "raysWidthInput",
      "particlesInput", "particleSizeInput", "particleSpeedInput", "fogInput", "colorShiftInput", "colorFromInput", "colorToInput"].forEach((id) => { if ($(id)) $(id).disabled = disabled; });
  }
  function renderInspector() {
    const layer = selectedLayer();
    $("inspectorTitle").textContent = layer ? layer.name : "Chưa chọn lớp";
    $("selectionHint").textContent = layer ? `${layer.motion} · ${layer.position_locked ? "đang khóa" : "có thể kéo thả"}` : "Chọn một lớp hoặc thêm ảnh để bắt đầu";
    toggleControls(!layer);
    if (!layer) $("pathControls").classList.add("hidden");
    if (!layer) return;
    setControl("motionSelect", layer.motion); setControl("amplitudeInput", layer.amplitude); setControl("periodInput", layer.period); setControl("anchorSelect", layer.anchor);
    setControl("amplitudeSlider", clamp(Number(layer.amplitude) * 10, 0, 150));
    setControl("pathXInput", layer.path_x); setControl("pathYInput", layer.path_y); setControl("pathBendInput", layer.path_bend); setControl("exitXInput", layer.exit_x); setControl("exitYInput", layer.exit_y); setControl("holdTimeInput", layer.hold_time); setControl("depthInput", layer.depth);
    $("pathControls").classList.toggle("hidden", !["curve", "enter_exit", "parallax"].includes(layer.motion));
    $("loopInput").checked = !!layer.loop;
    ["x", "y", "width", "height", "rotation", "start", "end"].forEach((key) => setControl(`${key}Input`, layer[key]));
    setControl("opacityInput", Math.round(layer.opacity * 100)); $("lockInput").checked = !!layer.position_locked; $("shadowInput").checked = !!layer.shadow;
    setControl("presetSelect", layer.effect_preset || "custom"); setControl("brightnessInput", layer.brightness); setControl("flickerSelect", layer.flicker);
    setControl("flickerIntensityInput", layer.flicker_intensity); setControl("flickerSpeedInput", layer.flicker_speed); $("glowEnabledInput").checked = !!layer.glow_enabled;
    setControl("glowRadiusInput", layer.glow_radius); setControl("glowStrengthInput", Math.round(layer.glow_strength * 100)); setControl("glowColorInput", layer.glow_color);
    setControl("appearanceSelect", layer.appearance); setControl("appearanceDurationInput", layer.appearance_duration);
    setControl("shadowAngleInput", layer.shadow_angle); setControl("shadowDistanceInput", layer.shadow_distance); setControl("shadowBlurInput", layer.shadow_blur); setControl("shadowOpacityInput", Math.round(layer.shadow_opacity * 100));
    setControl("raysInput", layer.rays); setControl("raysAngleInput", layer.rays_angle); setControl("raysWidthInput", layer.rays_width);
    setControl("particlesInput", layer.particles); setControl("particleSizeInput", layer.particle_size); setControl("particleSpeedInput", layer.particle_speed); setControl("fogInput", layer.fog);
    setControl("colorShiftInput", layer.color_shift); setControl("colorFromInput", layer.color_from); setControl("colorToInput", layer.color_to);
    $("xInput").disabled = layer.position_locked; $("yInput").disabled = layer.position_locked;
  }
  function renderBubbleControls() {
    const settings = normalizeBubbleSettings(state.project.lite_bubble);
    state.project.lite_bubble = settings;
    $("bubbleEnabledInput").checked = settings.enabled;
    setControl("bubbleShapeSelect", settings.shape); setControl("bubbleBackgroundColor", settings.background);
    setControl("bubbleDiameterInput", settings.diameter); setControl("bubbleCenterInput", settings.center);
    setControl("bubbleFlightSelect", settings.flight); setControl("bubbleDirectionSelect", settings.direction);
    setControl("bubbleInitialScaleInput", settings.initial_scale); setControl("bubbleSwayInput", settings.sway);
    setControl("bubbleBrightnessInput", settings.brightness); setControl("bubbleOpacityInput", settings.opacity);
    $("bubbleInkEnabled").checked = settings.ink_enabled; $("bubbleColorEnabled").checked = settings.color_enabled; $("bubblePcutEnabled").checked = settings.pcut_enabled;
    setControl("bubbleInkPercent", settings.ink_percent); setControl("bubbleColorPercent", settings.color_percent); setControl("bubblePcutPercent", settings.pcut_percent);
    const layer = selectedLayer(); $("bubbleLayerStageSelect").disabled = !layer;
    $("bubbleLayerStageSelect").value = layer?.bubble_stage || "pcut";
    $("bubbleDirectionSelect").disabled = settings.flight === "classic";
    $("bubbleInitialScaleInput").disabled = settings.flight === "classic"; $("bubbleSwayInput").disabled = settings.flight === "classic";
    $("bubbleFrameStatus").textContent = settings.frame_name || (settings.frame_data ? "Đã nhúng viền PNG" : "Chưa chọn viền");
    $("clearBubbleFrameButton").disabled = !settings.frame_data;
  }
  function updateBubbleSetting(key, value, message = "Đã cập nhật Bubble") {
    const settings = normalizeBubbleSettings({ ...state.project.lite_bubble, [key]: value });
    if (JSON.stringify(settings) === JSON.stringify(state.project.lite_bubble)) return;
    checkpoint(); state.project.lite_bubble = settings; changed(message);
  }
  function assignBubbleStage(value) {
    const layer = selectedLayer();
    if (!layer || !["ink", "color", "pcut"].includes(value) || layer.bubble_stage === value) return;
    checkpoint(); layer.bubble_stage = value; changed("Đã gán giai đoạn Bubble cho lớp");
  }
  function renderAll() {
    renderLayers(); renderInspector(); renderBubbleControls(); renderTimeline(); renderCanvas();
    $("aspectRatioSelect").value = state.project.aspect_ratio;
    $("resolutionLabel").textContent = `${state.project.output_width} × ${outputHeight()}`;
    $("cameraSelect").value = state.project.camera; $("zoomInput").value = state.project.zoom;
    $("audioStartInput").value = state.project.audio_start;
    $("clearAudioButton").disabled = !state.project.audio_source;
    $("audioDurationLabel").textContent = state.project.audio_source ? `Audio ${Number(state.project.audio_duration || 0).toFixed(2)}s · video ${Number(state.project.duration || 0).toFixed(2)}s` : "Chưa chọn";
    $("projectTitleInput").value = state.project.title || "";
    $("durationInput").value = state.project.duration; $("durationInput").disabled = !!state.project.audio_source;
    $("outputWidthSelect").innerHTML = "";
    const widths = state.project.aspect_ratio === "9:16" ? [1080, 720, 360] : [1920, 1280, 640];
    widths.forEach((width) => { const option = document.createElement("option"); option.value = width; option.textContent = `${width} × ${Math.round(width * (state.project.aspect_ratio === "9:16" ? 16 : 9) / (state.project.aspect_ratio === "9:16" ? 9 : 16))}`; $("outputWidthSelect").appendChild(option); });
    $("outputWidthSelect").value = state.project.output_width; $("fpsSelect").value = state.project.fps;
    $("loopPreviewInput").checked = state.loopPreview;
    $("exportVideoButton").textContent = state.exporting ? "Hủy xuất" : "Xuất video";
    $("exportVideoButton").disabled = false;
    $("timelinePanel").classList.toggle("hidden", !state.timelineVisible);
    $("timelineToggleButton").textContent = state.timelineVisible ? "Ẩn dòng thời gian" : "Hiện dòng thời gian";
    $("undoButton").disabled = !state.undo.length; $("redoButton").disabled = !state.redo.length;
    $("menuUndoButton").disabled = !state.undo.length; $("menuRedoButton").disabled = !state.redo.length;
    ["menuDuplicateButton", "menuDeleteButton", "menuLockButton"].forEach((id) => { $(id).disabled = !selectedLayer(); });
    $("menuLockButton").textContent = selectedLayer()?.position_locked ? "Mở khóa vị trí lớp" : "Khóa vị trí lớp";
    document.title = `${state.project.title || "Dự án giấy"}${state.dirty ? " •" : ""} · Paper Cut Studio Lite`;
    const source = state.project.audio_source || "";
    $("audioSourceLabel").textContent = source ? (source.startsWith("embedded://") ? source.slice("embedded://".length) : source) : "Chưa chọn âm thanh";
    $("audioSourceLabel").title = $("audioSourceLabel").textContent;
    updateInspectorTabs();
    setStatus(state.dirty ? "Đã thay đổi · hãy lưu .pcut" : "Sẵn sàng chỉnh sửa");
  }
  function selectLayer(id) { state.selectedId = id || ""; renderAll(); }
  function updateLayer(key, value, message = "Đã cập nhật lớp") {
    const layer = selectedLayer();
    if (!layer || (layer.position_locked && (key === "x" || key === "y"))) return;
    if (key === "start") value = Math.min(clamp(value, 0, 3600), layer.end);
    if (key === "end") value = Math.max(clamp(value, 0, 3600), layer.start);
    if (layer[key] === value) return;
    checkpoint(); layer[key] = value;
    if (key !== "effect_preset" && ["brightness", "flicker", "flicker_intensity", "flicker_speed", "glow_enabled", "glow_color", "glow_radius", "glow_strength", "appearance", "appearance_duration", "shadow", "shadow_angle", "shadow_distance", "shadow_blur", "shadow_opacity", "rays", "rays_angle", "rays_width", "particles", "particle_size", "particle_speed", "fog", "color_shift", "color_from", "color_to", "motion", "amplitude", "period", "phase", "loop", "anchor", "path_x", "path_y", "path_bend", "exit_x", "exit_y", "hold_time", "depth"].includes(key)) layer.effect_preset = "custom";
    changed(message);
  }
  function changeMotion(value) {
    const layer = selectedLayer(); if (!layer || layer.motion === value) return;
    checkpoint(); layer.motion = value;
    if (value === "sway") layer.amplitude = 2;
    if (value === "drift" || value === "float") layer.amplitude = 25;
    layer.effect_preset = "custom"; changed("Đã đổi chuyển động");
  }
  function bindLayerField(id, key, convert = (value) => value, event = "change") {
    $(id).addEventListener(event, () => {
      const value = convert($(id).type === "checkbox" ? $(id).checked : $(id).value);
      updateLayer(key, value);
    });
  }
  function resetMotion() {
    const layer = selectedLayer(); if (!layer) return;
    checkpoint(); Object.assign(layer, clone(motionDefaults)); layer.effect_preset = "custom"; changed("Đã đặt lại chuyển động về mặc định");
  }
  const presetValues = {
    angel: { brightness: 10, flicker: "breath", flicker_intensity: 22, flicker_speed: .45, glow_enabled: true, glow_color: "#ffd76a", glow_radius: 34, glow_strength: .7, appearance: "soft", appearance_duration: 1.8 },
    descent: { motion: "curve", amplitude: 2, period: 4, loop: false, path_x: -80, path_y: -240, path_bend: 70, glow_enabled: true, glow_color: "#ffd76a", glow_radius: 34, glow_strength: .65, appearance: "soft", appearance_duration: 2, particles: 35, rays: 30 },
    candle: { brightness: 2, flicker: "soft", flicker_intensity: 12, flicker_speed: 1.8, glow_enabled: true, glow_color: "#ffb347", glow_radius: 20, glow_strength: .45, appearance: "none", appearance_duration: 0 },
    moon: { brightness: -12, flicker: "soft", flicker_intensity: 7, flicker_speed: .35, glow_enabled: true, glow_color: "#9cc7ff", glow_radius: 22, glow_strength: .28, appearance: "none", appearance_duration: 0 },
    sweep: { brightness: 3, flicker: "sweep", flicker_intensity: 65, flicker_speed: .35, glow_enabled: true, glow_color: "#ffe4a3", glow_radius: 12, glow_strength: .28, appearance: "none", appearance_duration: 0 },
    soft: { appearance: "soft", appearance_duration: 2 },
  };
  function applyPreset() {
    const layer = selectedLayer(); if (!layer) return;
    const preset = $("presetSelect").value;
    checkpoint();
    Object.assign(layer, clone(presetValues[preset] || effectDefaults));
    layer.effect_preset = preset;
    if (preset === "descent") {
      let cloudIndex = 0;
      state.project.layers.forEach((cloud) => {
        if (cloud.id === layer.id || !/(cloud|mây)/i.test(cloud.name)) return;
        cloud.motion = "drift"; cloud.amplitude = 70; cloud.period = 18; cloud.phase = cloudIndex % 2 ? Math.PI : 0; cloud.depth = .05; cloudIndex += 1;
      });
      state.project.camera = "pan_down"; state.project.zoom = 4;
    }
    changed(`Đã áp dụng preset ${preset}`);
  }
  function resetEffects() {
    const layer = selectedLayer(); if (!layer) return;
    checkpoint(); Object.assign(layer, clone(effectDefaults)); layer.effect_preset = "custom"; changed("Đã đặt lại hiệu ứng");
  }
  function nudge(dx, dy) {
    const layer = selectedLayer(); if (!layer || layer.position_locked) return;
    checkpoint(); layer.x = clamp(layer.x + dx, -3200, 4800); layer.y = clamp(layer.y + dy, -3200, 4800); changed("Đã di chuyển lớp");
  }
  function moveLayer(direction) {
    const layer = selectedLayer(); if (!layer) return;
    const index = state.project.layers.indexOf(layer); const next = index + direction;
    if (next < 0 || next >= state.project.layers.length) return;
    checkpoint(); [state.project.layers[index], state.project.layers[next]] = [state.project.layers[next], state.project.layers[index]]; changed("Đã sắp xếp lớp");
  }
  function reorderLayer(sourceId, targetId) {
    if (!sourceId || !targetId || sourceId === targetId) return;
    const visibleOrder = [...state.project.layers].reverse();
    const from = visibleOrder.findIndex((layer) => layer.id === sourceId); const to = visibleOrder.findIndex((layer) => layer.id === targetId);
    if (from < 0 || to < 0) return;
    checkpoint(); const [moved] = visibleOrder.splice(from, 1); visibleOrder.splice(to, 0, moved);
    state.project.layers = visibleOrder.reverse(); state.selectedId = sourceId; changed("Đã sắp xếp lớp");
  }
  function duplicateLayer() {
    const layer = selectedLayer(); if (!layer) return;
    checkpoint(); const copyLayer = clone(layer); copyLayer.id = crypto.randomUUID ? crypto.randomUUID().replaceAll("-", "") : `${Date.now()}${Math.random()}`; copyLayer.name += " · bản sao"; copyLayer.x += 25; copyLayer.y += 25;
    const index = state.project.layers.indexOf(layer); state.project.layers.splice(index + 1, 0, copyLayer); state.selectedId = copyLayer.id; changed("Đã nhân bản lớp");
  }
  function deleteLayer() {
    const layer = selectedLayer(); if (!layer) return;
    checkpoint(); state.project.layers = state.project.layers.filter((item) => item.id !== layer.id); state.selectedId = state.project.layers.at(-1)?.id || ""; changed("Đã xóa lớp");
  }
  function base64FromDataUrl(dataUrl) { return dataUrl.includes(",") ? dataUrl.slice(dataUrl.indexOf(",") + 1) : dataUrl; }
  function addImageFile(file) {
    if (state.project.layers.length >= 150) { showToast("Dự án có tối đa 150 lớp."); return; }
    if (!["image/png", "image/jpeg", "image/webp", "image/bmp"].includes(file.type)) { showToast(`Định dạng ảnh không hỗ trợ: ${file.name}`); return; }
    if (file.size > 70_000_000) { showToast(`Ảnh “${file.name}” vượt quá giới hạn 70 MB.`); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        if (image.naturalWidth * image.naturalHeight > 24_000_000) { showToast(`Ảnh “${file.name}” vượt quá giới hạn 24 megapixel.`); return; }
        const size = canvasSize(); const scale = Math.min(1, 600 / image.naturalWidth, 600 / image.naturalHeight);
        checkpoint(); const layer = baseLayer(file.name.replace(/\.[^/.]+$/, "").slice(0, 200));
        layer.image = base64FromDataUrl(reader.result); layer.x = size.width / 2; layer.y = size.height / 2; layer.width = image.naturalWidth * scale; layer.height = image.naturalHeight * scale; layer.end = state.project.duration; layer.shadow = true;
        state.project.layers.push(layer); state.selectedId = layer.id; changed(`Đã thêm ${file.name}`);
      };
      image.onerror = () => showToast(`Không đọc được ảnh “${file.name}”.`);
      image.src = reader.result;
    };
    reader.onerror = () => showToast(`Không đọc được tệp “${file.name}”.`);
    reader.readAsDataURL(file);
  }
  function addEmptyLayer() { checkpoint(); const layer = baseLayer("Lớp trống"); layer.end = state.project.duration; state.project.layers.push(layer); state.selectedId = layer.id; changed("Đã thêm lớp trống"); }
  async function fetchImageData(path) {
    const response = await fetch(new URL(path, document.baseURI), { cache: "no-store" });
    if (!response.ok) throw new Error(`Không tải được asset ${path}`);
    const blob = await response.blob();
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(base64FromDataUrl(reader.result));
      reader.onerror = () => reject(new Error(`Không đọc được asset ${path}`));
      reader.readAsDataURL(blob);
    });
  }
  async function cropAsset(imageData, rect, mask = "") {
    const image = await new Promise((resolve, reject) => {
      const element = new Image(); element.onload = () => resolve(element); element.onerror = () => reject(new Error("Không đọc được asset cảnh mẫu."));
      element.src = `data:image/png;base64,${imageData}`;
    });
    const source = document.createElement("canvas"); source.width = image.naturalWidth; source.height = image.naturalHeight;
    const sourceContext = source.getContext("2d");
    if (mask === "tree" || mask === "flower-left") {
      sourceContext.save(); sourceContext.beginPath();
      if (mask === "tree") {
        sourceContext.rect(0, .215 * source.height, .34 * source.width, .395 * source.height);
        sourceContext.rect(.115 * source.width, .60 * source.height, .10 * source.width, .13 * source.height);
      } else {
        sourceContext.rect(0, .625 * source.height, .112 * source.width, .375 * source.height);
        sourceContext.rect(.112 * source.width, .765 * source.height, .218 * source.width, .235 * source.height);
      }
      sourceContext.clip();
    }
    sourceContext.drawImage(image, 0, 0);
    sourceContext.restore();
    const sx = Math.round(rect.x * image.naturalWidth); const sy = Math.round(rect.y * image.naturalHeight);
    const sw = Math.round(rect.width * image.naturalWidth); const sh = Math.round(rect.height * image.naturalHeight);
    const crop = document.createElement("canvas"); crop.width = Math.max(1, sw); crop.height = Math.max(1, sh);
    crop.getContext("2d").drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);
    return base64FromDataUrl(crop.toDataURL("image/png"));
  }
  async function createDesktopSampleProject(aspect = "16:9") {
    const project = newProject(aspect); project.title = "Ngôi nhà trong gió"; project.sample_scene = "house";
    const width = aspect === "9:16" ? 900 : 1600; const height = aspect === "9:16" ? 1600 : 900;
    const background = await fetchImageData(aspect === "9:16" ? "../assets/background-portrait.png" : "../assets/background.png");
    const atlas = await fetchImageData("../assets/cutouts.png");
    const regions = [
      ["Mây trái", { x: 0, y: 0, width: .28, height: .235 }, "drift", 22, 38, "center", .05, ""],
      ["Mây giữa", { x: .42, y: 0, width: .23, height: .235 }, "drift", 15, 45, "center", .05, ""],
      ["Mây phải", { x: .70, y: 0, width: .30, height: .235 }, "drift", 20, 50, "center", .05, ""],
      ["Cây", { x: .015, y: .215, width: .32, height: .51 }, "sway", .8, 6, "bottom", .4, "tree"],
      ["Hoa tiền cảnh trái", { x: 0, y: .625, width: .33, height: .375 }, "sway", 2, 4, "bottom", 1, "flower-left"],
      ["Hoa tiền cảnh phải", { x: .74, y: .59, width: .26, height: .41 }, "sway", 2, 4.8, "bottom", 1, "",],
    ];
    const layers = [{ ...baseLayer("Bối cảnh · ngôi nhà và đồi"), image: background, x: width / 2, y: height / 2, width, height, depth: 0, template_slot: "background", fit: "cover", end: project.duration }];
    for (let index = 0; index < regions.length; index += 1) {
      const [name, rect, motion, amplitude, period, anchor, depth, mask] = regions[index];
      const image = await cropAsset(atlas, rect, mask);
      layers.push({ ...baseLayer(name), image, x: (rect.x + rect.width / 2) * 1600, y: (rect.y + rect.height / 2) * 900, width: rect.width * 1600, height: rect.height * 900, motion, amplitude, period, anchor, depth, phase: index * .27, template_slot: `piece-${index}`, end: project.duration });
    }
    if (aspect === "9:16") {
      const placements = [[170, 150, .70], [620, 325, .65], [715, 110, .60], [135, 1085, .70], [160, 1450, .70], [755, 1440, .76]];
      layers[0].x = 450; layers[0].y = 800; layers[0].width = 900; layers[0].height = 1600;
      placements.forEach(([x, y, scale], index) => { const layer = layers[index + 1]; layer.x = x; layer.y = y; layer.width *= scale; layer.height *= scale; });
    }
    project.layers = layers; return project;
  }
  function svgPngData(width, height, body) {
    const markup = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        try { const surface = document.createElement("canvas"); surface.width = width; surface.height = height; surface.getContext("2d").drawImage(image, 0, 0, width, height); resolve(base64FromDataUrl(surface.toDataURL("image/png"))); }
        catch (error) { reject(error); }
      };
      image.onerror = () => reject(new Error("Không thể tạo ảnh cho cảnh mẫu."));
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
    });
  }
  async function createSampleProject(aspect = "16:9") {
    try { return await createDesktopSampleProject(aspect); } catch (_) { /* Local file mode may block fetch; keep the self-contained fallback. */ }
    const size = aspect === "9:16" ? { width: 900, height: 1600 } : { width: 1600, height: 900 };
    const horizon = aspect === "9:16" ? 1010 : 600;
    const background = await svgPngData(size.width, size.height, `<defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#a9d4df"/><stop offset="1" stop-color="#f5dfae"/></linearGradient><linearGradient id="hill" x2="0" y2="1"><stop stop-color="#91ad73"/><stop offset="1" stop-color="#536f49"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#sky)"/><circle cx="${size.width * .78}" cy="${size.height * .18}" r="${size.width * .07}" fill="#fff1be" opacity=".82"/><path d="M0 ${horizon} Q${size.width * .23} ${horizon - 160} ${size.width * .5} ${horizon} T${size.width} ${horizon - 20} V${size.height} H0Z" fill="url(#hill)"/><path d="M0 ${horizon + 120} Q${size.width * .42} ${horizon - 10} ${size.width} ${horizon + 110} V${size.height} H0Z" fill="#b7bd83"/><g transform="translate(${size.width * .5} ${horizon + (size.height - horizon) * .28}) scale(${size.width / 1600})"><path d="M-220 20 L0-145 220 20Z" fill="#a94e37"/><path d="M-180 15H180V195H-180Z" fill="#f1d7a4" stroke="#fff1d2" stroke-width="8"/><path d="M-45 70H45V195H-45Z" fill="#8a5c42"/><rect x="-150" y="50" width="56" height="56" rx="8" fill="#92c8d0"/><rect x="94" y="50" width="56" height="56" rx="8" fill="#92c8d0"/><path d="M-158 78h72M-122 42v72M86 78h72M122 42v72" stroke="#f6ebd0" stroke-width="8"/></g>`);
    const cloud = await svgPngData(700, 260, `<g fill="#fffdf2" opacity=".9"><ellipse cx="190" cy="155" rx="145" ry="72"/><circle cx="130" cy="110" r="75"/><circle cx="230" cy="90" r="96"/><circle cx="325" cy="135" r="72"/><ellipse cx="430" cy="160" rx="125" ry="58"/></g>`);
    const tree = await svgPngData(560, 900, `<path d="M284 820Q255 610 292 420Q308 280 276 110" fill="none" stroke="#76573c" stroke-width="58" stroke-linecap="round"/><path d="M287 475Q185 360 100 350M293 360Q385 250 465 230M284 565Q395 465 476 460" fill="none" stroke="#76573c" stroke-width="29" stroke-linecap="round"/><g fill="#58764e"><circle cx="145" cy="295" r="112"/><circle cx="278" cy="205" r="150"/><circle cx="410" cy="275" r="116"/><circle cx="92" cy="405" r="86"/><circle cx="455" cy="435" r="88"/></g><g fill="#77975e" opacity=".75"><circle cx="225" cy="170" r="78"/><circle cx="354" cy="225" r="70"/><circle cx="118" cy="320" r="55"/></g>`);
    const flowers = await svgPngData(850, 420, `<g stroke="#456b48" stroke-width="14" fill="none"><path d="M115 420Q95 300 125 170M260 420Q300 300 285 145M420 420Q410 290 450 190M600 420Q570 300 610 130M760 420Q720 300 740 175"/><path d="M116 310q-75-50-80-15q25 60 80 38M284 280q70-58 90-24q-24 65-90 53M448 320q-72-55-94-20q27 62 94 45M610 290q85-52 96-10q-46 57-96 39M740 310q-70-48-88-8q39 54 88 37"/></g><g fill="#f2bd53"><circle cx="125" cy="158" r="31"/><circle cx="285" cy="133" r="29"/><circle cx="450" cy="178" r="32"/><circle cx="610" cy="118" r="30"/><circle cx="740" cy="163" r="31"/></g><g fill="#f8eee1"><circle cx="105" cy="157" r="12"/><circle cx="145" cy="158" r="12"/><circle cx="125" cy="138" r="12"/><circle cx="125" cy="178" r="12"/><circle cx="267" cy="133" r="12"/><circle cx="303" cy="133" r="12"/><circle cx="285" cy="115" r="12"/><circle cx="285" cy="151" r="12"/></g>`);
    const project = newProject(aspect); project.title = "Ngôi nhà trong gió"; project.sample_scene = "house";
    const add = (name, image, x, y, width, height, extra = {}) => ({ ...baseLayer(name), image, x, y, width, height, end: project.duration, ...extra });
    project.layers = [
      add("Bối cảnh · ngôi nhà và đồi", background, size.width / 2, size.height / 2, size.width, size.height, { fit: "cover", depth: 0 }),
      add("Mây trái", cloud, size.width * .16, size.height * (aspect === "9:16" ? .19 : .16), size.width * .3, size.width * .3 * 260 / 700, { motion: "drift", amplitude: 22, period: 7, depth: .05 }),
      add("Mây giữa", cloud, size.width * .52, size.height * (aspect === "9:16" ? .25 : .22), size.width * .24, size.width * .24 * 260 / 700, { motion: "drift", amplitude: 15, period: 9, depth: .05 }),
      add("Mây phải", cloud, size.width * .84, size.height * (aspect === "9:16" ? .16 : .15), size.width * .28, size.width * .28 * 260 / 700, { motion: "drift", amplitude: 20, period: 8, phase: 2, depth: .05 }),
      add("Cây", tree, size.width * .12, size.height * .76, size.width * .22, size.height * .5, { motion: "sway", amplitude: .8, period: 6, anchor: "bottom", depth: .4 }),
      add("Hoa tiền cảnh trái", flowers, size.width * .25, size.height * .94, size.width * .34, size.width * .34 * 420 / 850, { motion: "sway", amplitude: 2, period: 4, anchor: "bottom", depth: 1 }),
      add("Hoa tiền cảnh phải", flowers, size.width * .82, size.height * .95, size.width * .32, size.width * .32 * 420 / 850, { motion: "sway", amplitude: 2, period: 4.8, phase: 2, anchor: "bottom", depth: 1 }),
    ];
    if (aspect === "9:16") {
      project.layers[1].x = size.width * .32; project.layers[1].y = size.height * .16;
      project.layers[2].x = size.width * .72; project.layers[2].y = size.height * .22;
      project.layers[3].x = size.width * .55; project.layers[3].y = size.height * .12;
      project.layers[4].x = size.width * .15; project.layers[4].y = size.height * .78;
      project.layers[5].x = size.width * .21; project.layers[5].y = size.height * .95;
      project.layers[6].x = size.width * .8; project.layers[6].y = size.height * .96;
    }
    return project;
  }
  async function openSampleScene(aspect) {
    if (state.dirty && !window.confirm("Dự án chưa lưu. Mở cảnh mẫu?")) return;
    try {
      state.playing = false; const project = await createSampleProject(aspect || $("aspectRatioSelect").value);
      state.project = project; state.selectedId = project.layers.at(-1)?.id || ""; state.time = 0; state.undo = []; state.redo = []; state.dirty = false;
      detachAudio(); renderAll(); switchWorkspacePanel("layers"); switchTab("motion"); setStatus(`Đã mở cảnh mẫu · Ngôi nhà trong gió (${project.aspect_ratio})`, true);
    } catch (error) { showToast(error.message || "Không tạo được cảnh mẫu"); }
  }
  async function openOriginalScene() {
    if (state.dirty && !window.confirm("Dự án chưa lưu. Mở ảnh gốc tĩnh?")) return;
    try {
      const ratio = $("aspectRatioSelect").value;
      const imageData = await fetchImageData("../assets/original.png");
      const image = await new Promise((resolve, reject) => {
        const element = new Image(); element.onload = () => resolve(element); element.onerror = () => reject(new Error("Không đọc được ảnh mẫu gốc."));
        element.src = `data:image/png;base64,${imageData}`;
      });
      const size = ratio === "9:16" ? { width: 900, height: 1600 } : { width: 1600, height: 900 };
      const scale = Math.min(size.width / image.naturalWidth, size.height / image.naturalHeight);
      const project = newProject(ratio); project.title = "Cảnh gốc tĩnh"; project.sample_scene = "original";
      const layer = { ...baseLayer("Cảnh gốc"), image: imageData, x: size.width / 2, y: size.height / 2, width: image.naturalWidth * scale, height: image.naturalHeight * scale, end: project.duration };
      project.layers = [layer];
      state.playing = false; detachAudio(); state.project = project; state.selectedId = layer.id; state.time = 0; state.undo = []; state.redo = []; state.dirty = false;
      renderAll(); switchWorkspacePanel("layers"); switchTab("motion"); setStatus("Đã mở ảnh gốc tĩnh", true);
    } catch (error) { showToast(error.message || "Không mở được ảnh mẫu gốc."); }
  }
  function updateLayerDuration(previousDuration) {
    for (const layer of state.project.layers) {
      if (Math.abs(Number(layer.end) - previousDuration) < .001) layer.end = state.project.duration;
      layer.start = Math.min(layer.start, state.project.duration); layer.end = Math.max(layer.start, Math.min(layer.end, state.project.duration));
    }
  }
  function setAudioDuration(duration) {
    if (!Number.isFinite(duration) || duration <= 0) return;
    if (state.project.audio_start + duration > 3600) {
      const previous = state.project.duration; state.project.audio_source = ""; state.project.audio_data = ""; state.project.audio_mime = ""; state.project.audio_duration = 0; state.project.audio_start = 0; state.project.duration = 30; updateLayerDuration(previous); detachAudio(); state.dirty = true; renderAll(); showToast("Âm thanh cộng thời gian chờ vượt quá 3600 giây."); return;
    }
    const previous = state.project.duration;
    state.project.audio_duration = duration; state.project.duration = state.project.audio_start + duration; updateLayerDuration(previous); state.time = Math.min(state.time, state.project.duration); state.dirty = true; renderAll();
    setStatus(`Audio ${duration.toFixed(2)} giây · video ${state.project.duration.toFixed(2)} giây`, true);
  }
  function loadAudioUrl(source, data = "", mime = "") {
    if (state.audioUrl) URL.revokeObjectURL(state.audioUrl);
    state.audioUrl = "";
    if (data) {
      const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
      state.audioUrl = URL.createObjectURL(new Blob([bytes], { type: mime || "audio/mpeg" }));
    } else state.audioUrl = source;
    audioPlayer.src = state.audioUrl || "";
    audioPlayer.load();
    audioPlayer.onloadedmetadata = () => setAudioDuration(audioPlayer.duration);
  }
  function detachAudio() {
    audioPlayer.pause(); audioPlayer.onloadedmetadata = null; audioPlayer.removeAttribute("src"); audioPlayer.load();
    if (state.audioUrl.startsWith("blob:")) URL.revokeObjectURL(state.audioUrl);
    state.audioUrl = "";
  }
  function addAudioFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      checkpoint(); state.project.audio_source = `embedded://${file.name}`; state.project.audio_data = base64FromDataUrl(reader.result); state.project.audio_mime = file.type || "audio/mpeg"; loadAudioUrl(state.project.audio_source, state.project.audio_data, state.project.audio_mime); setStatus(`Đã chọn ${file.name} · đang đọc thời lượng`); renderAll();
    };
    reader.readAsDataURL(file);
  }
  function useAudioUrl() {
    const source = $("audioUrlInput").value.trim();
    if (!/^https?:\/\/[^\s]+$/i.test(source)) { showToast("URL âm thanh phải bắt đầu bằng http:// hoặc https://"); return; }
    checkpoint(); state.project.audio_source = source; state.project.audio_data = ""; state.project.audio_mime = ""; loadAudioUrl(source); renderAll();
  }
  function clearAudio() {
    checkpoint(); const previous = state.project.duration; state.project.audio_source = ""; state.project.audio_data = ""; state.project.audio_mime = ""; state.project.audio_duration = 0; state.project.audio_start = 0; state.project.duration = 30; updateLayerDuration(previous); detachAudio(); renderAll(); setStatus("Đã bỏ âm thanh", true);
  }
  function updateAudioStart() {
    if (!state.project.audio_source) return;
    const value = clamp($("audioStartInput").value, 0, Math.max(0, 3600 - state.project.audio_duration)); checkpoint(); const previous = state.project.duration; state.project.audio_start = value; state.project.duration = Math.min(3600, value + state.project.audio_duration); updateLayerDuration(previous); state.time = Math.min(state.time, state.project.duration); changed(`Âm thanh bắt đầu sau ${value.toFixed(1)} giây`);
  }
  function changeAspect() {
    const ratio = $("aspectRatioSelect").value; if (ratio === state.project.aspect_ratio) return;
    const before = canvasSize();
    const oldWidths = state.project.aspect_ratio === "9:16" ? [1080, 720, 360] : [1920, 1280, 640];
    const newWidths = ratio === "9:16" ? [1080, 720, 360] : [1920, 1280, 640];
    const quality = Math.max(0, oldWidths.indexOf(Number(state.project.output_width)));
    checkpoint(); state.project.aspect_ratio = ratio; const after = canvasSize();
    state.project.output_width = newWidths[quality] || newWidths[0];
    state.project.layers.forEach((layer) => { layer.x *= after.width / before.width; layer.y *= after.height / before.height; });
    changed(`Đã đổi khung ${ratio}`);
  }
  function updateDuration() {
    if (state.project.audio_source) return;
    const value = clamp($("durationInput").value, .1, 3600); if (Math.abs(value - state.project.duration) < .001) return;
    checkpoint(); const previous = state.project.duration; state.project.duration = value; updateLayerDuration(previous);
    state.time = Math.min(state.time, value); changed(`Đã đặt thời lượng ${value.toFixed(1)} giây`);
  }
  function updateProjectSetting(key, value, message) {
    if (state.project[key] === value) return;
    checkpoint(); state.project[key] = value; changed(message);
  }
  function setCamera(key, value) { if (state.project[key] === value) return; checkpoint(); state.project[key] = value; changed("Đã cập nhật máy quay"); }
  function downloadProject() {
    const blob = new Blob([JSON.stringify({ ...state.project, format: "paper-cut-studio", version: 2 }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob); const anchor = document.createElement("a"); anchor.href = url; anchor.download = `${safeFilename(state.project.title, "paper-cut-project")}.pcut`; anchor.click(); URL.revokeObjectURL(url); state.dirty = false; renderAll(); setStatus("Đã tải dự án .pcut", true);
  }
  function supportedRecordingType() {
    if (!window.MediaRecorder) return "";
    const supports = (type) => typeof MediaRecorder.isTypeSupported === "function" ? MediaRecorder.isTypeSupported(type) : type === "video/webm";
    return ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]
      .find(supports) || "";
  }
  function cancelVideoExport() {
    state.cancelExport = true;
    if (state.exportRecorder && state.exportRecorder.state !== "inactive") state.exportRecorder.stop();
  }
  async function exportVideo() {
    if (state.exporting) { cancelVideoExport(); return; }
    const mimeType = supportedRecordingType();
    if (!mimeType || !document.createElement("canvas").captureStream) { showToast("Trình duyệt này chưa hỗ trợ xuất video. Hãy mở bằng Chrome, Edge hoặc Safari mới."); return; }
    state.exporting = true; state.cancelExport = false; state.exportRecorder = null;
    const savedTime = state.time; const chunks = []; let stream = null; let audioStream = null; let exportCanvas = null; let exportError = null;
    state.playing = false; audioPlayer.pause(); audioPlayer.currentTime = 0; state.time = 0; renderAll(); setStatus("Đang chuẩn bị video…");
    try {
      await Promise.all(state.project.layers.map(async (layer) => {
        if (!layer.image) return;
        rememberImage(layer); const image = state.imageCache.get(layerImageSource(layer));
        if (image?.decode) await image.decode().catch(() => {});
      }));
      if (state.cancelExport) return;
      const size = canvasSize(); exportCanvas = document.createElement("canvas"); exportCanvas.width = state.project.output_width; exportCanvas.height = outputHeight();
      renderCanvas(exportCanvas, 0, false); stream = exportCanvas.captureStream(state.project.fps);
      if (state.project.audio_source) {
        const capture = audioPlayer.captureStream || audioPlayer.mozCaptureStream;
        if (capture) {
          audioStream = capture.call(audioPlayer);
          audioStream.getAudioTracks().forEach((track) => stream.addTrack(track));
          audioPlayer.pause(); audioPlayer.currentTime = 0;
          try { audioPlayer.muted = true; await audioPlayer.play(); audioPlayer.pause(); audioPlayer.muted = false; audioPlayer.currentTime = 0; }
          catch (_) { audioPlayer.muted = false; showToast("Âm thanh có thể không được phép thu bởi trình duyệt hoặc nguồn URL."); }
        } else showToast("Trình duyệt không cho thu âm thanh; video sẽ chỉ có hình.");
      }
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: state.project.output_width >= 1920 ? 8_000_000 : 4_000_000, audioBitsPerSecond: 192_000 }); state.exportRecorder = recorder;
      recorder.ondataavailable = (event) => { if (event.data && event.data.size) chunks.push(event.data); };
      recorder.onerror = (event) => { exportError = event.error || new Error("Lỗi khi mã hóa video."); };
      const recording = new Promise((resolve) => { recorder.onstop = resolve; });
      recorder.start(500);
      let previous = performance.now(); let audioStarted = false; let lastStatus = 0;
      const renderFrame = (now) => {
        if (state.cancelExport) { if (recorder.state !== "inactive") recorder.stop(); return; }
        const delta = Math.max(0, (now - previous) / 1000); previous = now;
        state.time = Math.min(state.project.duration, state.time + delta);
        renderCanvas(exportCanvas, state.time, false); renderCanvas();
        updateTimelineCursor();
        if (state.project.audio_source && audioStream && !audioStarted && state.time >= state.project.audio_start) {
          audioStarted = true; audioPlayer.currentTime = 0; audioPlayer.play().catch(() => showToast("Không phát được âm thanh trong video xuất."));
        }
        if (now - lastStatus > 1000) { setStatus(`Đang xuất video · ${Math.round(state.time / state.project.duration * 100)}%`); lastStatus = now; }
        if (state.time >= state.project.duration) { if (recorder.state !== "inactive") recorder.stop(); return; }
        state.exportFrame = requestAnimationFrame(renderFrame);
      };
      state.exportFrame = requestAnimationFrame(renderFrame);
      await recording;
      if (exportError) throw exportError;
      if (!state.cancelExport && chunks.length) {
        const blob = new Blob(chunks, { type: recorder.mimeType || mimeType });
        const extension = (recorder.mimeType || mimeType).includes("mp4") ? "mp4" : "webm";
        const safeName = safeFilename(state.project.title, "paper-cut-video");
        const url = URL.createObjectURL(blob); const anchor = document.createElement("a"); anchor.href = url; anchor.download = `${safeName}.${extension}`; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
        setStatus(`Đã xuất ${extension.toUpperCase()} · ${(blob.size / 1024 / 1024).toFixed(1)} MB`, true);
      } else if (state.cancelExport) setStatus("Đã hủy xuất video", true);
      else throw new Error("Không tạo được tệp video.");
    } catch (error) {
      showToast(error.message || "Không xuất được video"); setStatus("Xuất video thất bại", true);
    } finally {
      if (state.exportFrame) cancelAnimationFrame(state.exportFrame);
      if (audioStream) audioStream.getTracks().forEach((track) => track.stop());
      if (stream) stream.getTracks().forEach((track) => track.stop());
      audioPlayer.pause(); audioPlayer.muted = false; state.exportRecorder = null; state.exporting = false; state.playing = false; state.time = Math.min(savedTime, state.project.duration);
      renderAll(); if (state.cancelExport) setStatus("Đã hủy xuất video", true);
    }
  }
  function normalizeLayer(raw) { return { ...baseLayer(raw?.name || "Lớp giấy"), ...(raw || {}) }; }
  function normalizeBubbleSettings(raw) {
    const defaults = bubbleDefaults(), value = raw && typeof raw === "object" ? raw : {};
    const number = (input, low, high, fallback) => Number.isFinite(Number(input)) ? clamp(input, low, high) : fallback;
    const color = /^#[0-9a-f]{6}$/i.test(String(value.background || "")) ? String(value.background) : defaults.background;
    return { ...defaults, enabled: value.enabled === true, shape: ["circle", "rect"].includes(value.shape) ? value.shape : defaults.shape,
      background: color,
      frame_data: typeof value.frame_data === "string" && value.frame_data.length <= 30_000_000 && /^data:image\/(png|webp);base64,/i.test(value.frame_data) ? value.frame_data : "",
      frame_name: typeof value.frame_name === "string" ? value.frame_name.slice(0, 180) : "",
      diameter: number(value.diameter, 30, 150, defaults.diameter), center: number(value.center, 30, 70, defaults.center),
      flight: ["classic", "hover", "drift"].includes(value.flight) ? value.flight : defaults.flight,
      direction: ["bottom_to_top", "top_to_bottom", "left_to_right", "right_to_left"].includes(value.direction) ? value.direction : defaults.direction,
      initial_scale: number(value.initial_scale, 10, 100, defaults.initial_scale), sway: number(value.sway, 0, 150, defaults.sway),
      brightness: number(value.brightness, -100, 100, defaults.brightness), opacity: number(value.opacity, 0, 100, defaults.opacity),
      ink_enabled: value.ink_enabled !== false, color_enabled: value.color_enabled !== false, pcut_enabled: value.pcut_enabled !== false,
      ink_percent: number(value.ink_percent, 0, 100, defaults.ink_percent), color_percent: number(value.color_percent, 0, 100, defaults.color_percent),
      pcut_percent: number(value.pcut_percent, 0, 100, defaults.pcut_percent) };
  }
  function validateProject(data) {
    if (!data || data.format !== "paper-cut-studio" || ![1, 2].includes(data.version)) throw new Error("File không phải dự án Paper Cut Studio phiên bản 1 hoặc 2.");
    if (!Array.isArray(data.layers) || data.layers.length > 150) throw new Error("Dự án có tối đa 150 lớp.");
    const aspect = data.aspect_ratio || "16:9";
    if (!["16:9", "9:16"].includes(aspect)) throw new Error("Tỉ lệ khung hình trong dự án không hợp lệ.");
    const project = { ...newProject(aspect), ...data, aspect_ratio: aspect };
    project.lite_bubble = normalizeBubbleSettings(project.lite_bubble);
    if (typeof project.duration !== "number" || !Number.isFinite(project.duration) || project.duration < .1 || project.duration > 3600) throw new Error("Thời lượng dự án phải từ 0,1 đến 3600 giây.");
    const widths = aspect === "9:16" ? [1080, 720, 360] : [1920, 1280, 640];
    if (!widths.includes(project.output_width) || ![24, 25, 30, 60].includes(project.fps)) throw new Error("Định dạng xuất của dự án không hợp lệ.");
    if (typeof project.title !== "string" || project.title.length > 200) throw new Error("Tên dự án không hợp lệ.");
    if (typeof project.audio_data === "string" && project.audio_data.length > 120_000_000) throw new Error("Dữ liệu âm thanh nhúng vượt quá giới hạn.");
    if (typeof project.audio_source === "string" && project.audio_source.startsWith("embedded://") && !project.audio_data) throw new Error("Dữ liệu âm thanh nhúng không có trong dự án.");
    const layers = data.layers.map((raw) => {
      if (!raw || typeof raw !== "object" || typeof raw.image !== "string" || raw.image.length > 70_000_000) throw new Error("Dữ liệu lớp ảnh không hợp lệ hoặc quá lớn.");
      const layer = normalizeLayer(raw);
      for (const key of ["x", "y", "width", "height", "rotation", "opacity", "amplitude", "period", "start", "end", "depth"]) {
        if (typeof layer[key] !== "number" || !Number.isFinite(layer[key])) throw new Error(`Thông số lớp không hợp lệ: ${key}.`);
      }
      if (layer.width < 1 || layer.height < 1 || layer.start > layer.end || layer.start < 0 || layer.end > 3600) throw new Error("Thời gian hoặc kích thước lớp không hợp lệ.");
      return layer;
    });
    return { ...project, layers };
  }
  function openProjectFile(file) {
    if (file.size > 250_000_000) { setStatus(`Không mở được ${file.name}: dự án vượt quá giới hạn 250 MB.`, true); return; }
    if (state.dirty && !window.confirm("Dự án chưa lưu. Mở tệp khác?")) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result || "").replace(/^\uFEFF/, "");
        const data = validateProject(JSON.parse(text));
        state.project = data; state.selectedId = data.layers.at(-1)?.id || ""; state.time = 0; state.undo = []; state.redo = []; state.dirty = false;
        if (data.audio_source) loadAudioUrl(data.audio_source, data.audio_data, data.audio_mime);
        else detachAudio();
        renderAll(); setStatus(`Đã mở ${file.name}`, true);
      } catch (error) { setStatus(`Không mở được ${file.name}: ${error.message || "tệp dự án không hợp lệ"}`, true); }
    };
    reader.onerror = () => setStatus(`Không đọc được tệp ${file.name}. Hãy chọn lại tệp và thử mở lại.`, true);
    reader.readAsText(file);
  }
  function createNewProject() {
    if (state.dirty && !window.confirm("Dự án chưa lưu. Tạo dự án mới?")) return false;
    state.playing = false; detachAudio(); state.project = newProject($("aspectRatioSelect").value); state.selectedId = ""; state.time = 0; state.undo = []; state.redo = []; state.dirty = false; renderAll(); setStatus("Đã tạo dự án mới", true); return true;
  }
  function seek(value) { state.time = clamp(value, 0, state.project.duration); updateTimelineCursor(); renderCanvas(); syncAudio(); }
  function syncAudio() {
    if (!state.project.audio_source) return;
    const relative = state.time - state.project.audio_start;
    if (relative <= 0) { audioPlayer.pause(); audioPlayer.currentTime = 0; return; }
    try { audioPlayer.currentTime = relative; } catch (_) { /* metadata may still be loading */ }
    if (state.playing) audioPlayer.play().catch(() => {}); else audioPlayer.pause();
  }
  function animationFrame(timestamp) {
    if (!state.playing) return;
    if (!state.lastFrame) state.lastFrame = timestamp;
    state.time += (timestamp - state.lastFrame) / 1000; state.lastFrame = timestamp;
    if (state.time >= state.project.duration) {
      if (state.loopPreview) { state.time %= state.project.duration; syncAudio(); }
      else { state.time = state.project.duration; state.playing = false; audioPlayer.pause(); $("playButton").textContent = "▶"; }
    }
    updateTimelineCursor(); renderCanvas();
    if (state.playing) requestAnimationFrame(animationFrame);
  }
  function togglePlay() {
    if (!state.playing && state.time >= state.project.duration) state.time = 0;
    state.playing = !state.playing; $("playButton").textContent = state.playing ? "Ⅱ" : "▶"; state.lastFrame = 0; syncAudio();
    if (state.playing) requestAnimationFrame(animationFrame);
  }
  function pointToScene(event) {
    if (!state.stage) return null;
    const rect = canvas.getBoundingClientRect(); const x = event.clientX - rect.left; const y = event.clientY - rect.top;
    if (x < state.stage.x || x > state.stage.x + state.stage.width || y < state.stage.y || y > state.stage.y + state.stage.height) return null;
    return { x: (x - state.stage.x) / state.stage.scale, y: (y - state.stage.y) / state.stage.scale };
  }
  function hitTest(point) {
    if (!point) return "";
    const size = canvasSize();
    const progress = clamp(state.time / Math.max(.1, state.project.duration), 0, 1);
    const eased = progress * progress * (3 - 2 * progress);
    const zoom = Number(state.project.zoom || 0) / 100;
    const cameraScale = state.project.camera === "in" ? 1 + zoom * eased : state.project.camera === "out" ? 1 + zoom * (1 - eased) : 1;
    const pan = zoom * eased;
    const cameraX = (state.project.camera === "pan_right" ? 1 : state.project.camera === "pan_left" ? -1 : 0) * size.width * pan;
    const cameraY = (state.project.camera === "pan_down" ? 1 : state.project.camera === "pan_up" ? -1 : 0) * size.height * pan;
    point = { x: (point.x - size.width / 2) / cameraScale + size.width / 2 - cameraX,
      y: (point.y - size.height / 2) / cameraScale + size.height / 2 - cameraY };
    for (let index = state.project.layers.length - 1; index >= 0; index -= 1) {
      const layer = state.project.layers[index]; if (!layer.visible || state.time < layer.start || state.time > layer.end) continue;
      const visual = motionVisual(layer, state.time); const angle = -visual.rotation * Math.PI / 180;
      const dx = point.x - visual.x; const dy = point.y - visual.y;
      const localX = dx * Math.cos(angle) - dy * Math.sin(angle); const localY = dx * Math.sin(angle) + dy * Math.cos(angle);
      if (Math.abs(localX) <= layer.width * visual.scale / 2 && Math.abs(localY) <= layer.height * visual.scale / 2) return layer.id;
    }
    return "";
  }
  function pointerDown(event) {
    const point = pointToScene(event); const id = hitTest(point); selectLayer(id); canvas.focus();
    if (!id) return;
    const layer = selectedLayer(); if (!layer || layer.position_locked) return;
    state.drag = { x: point.x, y: point.y, snapshot: clone(state.project) }; canvas.setPointerCapture(event.pointerId);
  }
  function pointerMove(event) {
    if (!state.drag) return; const point = pointToScene(event); if (!point) return;
    const layer = selectedLayer(); if (!layer) return;
    layer.x = clamp(layer.x + point.x - state.drag.x, -3200, 4800); layer.y = clamp(layer.y + point.y - state.drag.y, -3200, 4800); state.drag.x = point.x; state.drag.y = point.y; state.project.layers[state.project.layers.indexOf(layer)] = layer; state.dirty = true; renderInspector(); renderCanvas(); renderLayers();
  }
  function pointerUp() {
    if (!state.drag) return; state.undo.push(state.drag.snapshot); state.redo = []; state.drag = null; renderAll(); setStatus("Đã di chuyển lớp · chưa lưu", true);
  }
  function undo() { if (!state.undo.length) return; state.redo.push(clone(state.project)); state.project = state.undo.pop(); state.selectedId = state.project.layers.some((l) => l.id === state.selectedId) ? state.selectedId : state.project.layers.at(-1)?.id || ""; renderAll(); setStatus("Đã hoàn tác", true); }
  function redo() { if (!state.redo.length) return; state.undo.push(clone(state.project)); state.project = state.redo.pop(); renderAll(); setStatus("Đã làm lại", true); }
  function switchTab(tab) {
    const selected = document.querySelector(`.tab-button[data-tab="${tab}"]`);
    if (!selected || selected.disabled) return;
    document.querySelectorAll(".tab-button").forEach((button) => {
      const active = button === selected;
      button.classList.toggle("active", active); button.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll(".tab-page").forEach((page) => page.classList.toggle("active", page.dataset.page === tab));
    state.activeTab = tab;
    renderCanvas();
  }
  function showHelp(about = false) {
    $("helpDialogTitle").textContent = about ? "Về Paper Cut Studio Lite" : "Hướng dẫn nhanh";
    $("helpDialogBody").innerHTML = about
      ? `<p><strong>Paper Cut Studio Lite · 2026.12.23b</strong></p><p>Bản web dùng bố cục và các tab của ứng dụng Desktop: lớp, thư viện, xem trước, dòng thời gian, chuyển động, thuộc tính, camera, hiệu ứng và Bubble.</p><p>Dự án được lưu thành tệp <code>.pcut</code> tương thích với Paper Cut Studio.</p>`
      : `<p><strong>Tệp dự án:</strong> <kbd>Ctrl+N</kbd> mở cảnh mẫu, <kbd>Ctrl+O</kbd> mở .pcut, <kbd>Ctrl+S</kbd> lưu .pcut, <kbd>Ctrl+Shift+S</kbd> tải thêm một bản .pcut, <kbd>Ctrl+I</kbd> thêm ảnh, <kbd>Ctrl+E</kbd> xuất video.</p><p><strong>Chỉnh sửa:</strong> <kbd>Ctrl+Z</kbd>/<kbd>Ctrl+Y</kbd> hoàn tác/làm lại, <kbd>Ctrl+D</kbd> nhân lớp, <kbd>Ctrl+L</kbd> khóa vị trí, <kbd>Delete</kbd> xóa lớp. Bấm đúp tên lớp để đổi tên; kéo lớp để đổi thứ tự.</p><p><strong>Xem trước:</strong> kéo lớp trực tiếp trên khung hình hoặc kéo playhead trong dòng thời gian để tua; <kbd>Space</kbd> phát hoặc dừng; giữ <kbd>Shift</kbd> khi dùng phím mũi tên để di chuyển nhanh.</p><p>Chọn lớp rồi dùng các tab <em>Chuyển động</em>, <em>Thuộc tính</em> và <em>Hiệu ứng</em>. Tab <em>Camera</em> có định dạng xuất và âm thanh.</p>`;
    const dialog = $("helpDialog");
    if (typeof dialog.showModal === "function" && !dialog.open) dialog.showModal();
    else dialog.setAttribute("open", "");
  }
  function bindMenuAction(id, action) {
    $(id).addEventListener("click", () => {
      action();
      document.querySelectorAll(".menu-dropdown[open]").forEach((menu) => { menu.open = false; });
    });
  }
  function switchWorkspacePanel(panel) {
    document.querySelectorAll(".left-tab").forEach((button) => {
      const active = button.dataset.leftTab === panel;
      button.classList.toggle("active", active); button.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll(".left-page").forEach((page) => {
      const active = page.id === (panel === "library" ? "leftLibraryPage" : "leftLayersPage");
      page.classList.toggle("active", active); page.hidden = !active;
    });
  }
  function setupEffectGroups() {
    document.querySelectorAll(".effect-section").forEach((section) => {
      const heading = section.querySelector("h3"); if (!heading || heading.dataset.bound) return;
      heading.dataset.bound = "1"; heading.tabIndex = 0; heading.setAttribute("role", "button"); heading.setAttribute("aria-expanded", "false"); section.classList.add("collapsed");
      const toggle = () => { const expanded = section.classList.toggle("collapsed") === false; heading.setAttribute("aria-expanded", String(expanded)); };
      heading.addEventListener("click", toggle); heading.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggle(); } });
    });
  }
  function setupMotionOptions() { motionOptions.forEach(([label, value]) => { const option = document.createElement("option"); option.textContent = label; option.value = value; $("motionSelect").appendChild(option); }); }
  function setupEvents() {
    setupMotionOptions();
    setupEffectGroups();
    $("openProjectButton").addEventListener("click", () => $("projectFileInput").click()); $("saveProjectButton").addEventListener("click", downloadProject); $("exportVideoButton").addEventListener("click", exportVideo);
    bindMenuAction("menuSampleButton", () => openSampleScene());
    bindMenuAction("menuBlankButton", createNewProject);
    bindMenuAction("menuOpenButton", () => $("projectFileInput").click());
    bindMenuAction("menuSaveButton", downloadProject);
    bindMenuAction("menuSaveAsButton", downloadProject);
    bindMenuAction("menuImportButton", () => $("imageFileInput").click());
    bindMenuAction("menuExportButton", exportVideo);
    bindMenuAction("menuUndoButton", undo); bindMenuAction("menuRedoButton", redo);
    bindMenuAction("menuDuplicateButton", duplicateLayer); bindMenuAction("menuDeleteButton", deleteLayer);
    bindMenuAction("menuLockButton", () => toggleLayerLock());
    bindMenuAction("menuHelpButton", () => showHelp(false)); bindMenuAction("menuAboutButton", () => showHelp(true));
    $("libraryAnimatedButton").addEventListener("click", () => openSampleScene("16:9")); $("libraryPortraitButton").addEventListener("click", () => openSampleScene("9:16")); $("libraryOriginalButton").addEventListener("click", openOriginalScene); $("libraryBlankButton").addEventListener("click", () => { if (createNewProject()) switchWorkspacePanel("layers"); });
    $("libraryHelpButton").addEventListener("click", () => showHelp(false));
    document.querySelectorAll(".left-tab").forEach((button) => button.addEventListener("click", () => switchWorkspacePanel(button.dataset.leftTab)));
    $("projectFileInput").addEventListener("change", (event) => { if (event.target.files[0]) openProjectFile(event.target.files[0]); event.target.value = ""; });
    $("imageFileInput").addEventListener("change", (event) => { [...event.target.files].forEach(addImageFile); event.target.value = ""; }); $("audioFileInput").addEventListener("change", (event) => { if (event.target.files[0]) addAudioFile(event.target.files[0]); event.target.value = ""; });
    $("clearAudioButton").addEventListener("click", clearAudio); $("addEmptyLayerButton").addEventListener("click", addEmptyLayer); $("duplicateLayerButton").addEventListener("click", duplicateLayer); $("deleteLayerButton").addEventListener("click", deleteLayer);
    $("moveLayerUpButton").addEventListener("click", () => moveLayer(1)); $("moveLayerDownButton").addEventListener("click", () => moveLayer(-1)); $("undoButton").addEventListener("click", undo); $("redoButton").addEventListener("click", redo);
    $("timelineToggleButton").addEventListener("click", () => { state.timelineVisible = !state.timelineVisible; renderAll(); }); $("timelineStartButton").addEventListener("click", () => { state.playing = false; $("playButton").textContent = "▶"; seek(0); }); $("playButton").addEventListener("click", togglePlay); $("timelineRange").addEventListener("input", (event) => seek(event.target.value)); $("loopPreviewInput").addEventListener("change", (event) => { state.loopPreview = event.target.checked; });
    $("helpDialogDone").addEventListener("click", () => $("helpDialog").close());
    $("aspectRatioSelect").addEventListener("change", changeAspect); $("cameraSelect").addEventListener("change", (event) => setCamera("camera", event.target.value)); $("zoomInput").addEventListener("change", (event) => setCamera("zoom", clamp(event.target.value, 0, 30)));
    $("projectTitleInput").addEventListener("change", (event) => updateProjectSetting("title", event.target.value.trim().slice(0, 200) || "Dự án giấy Lite", "Đã đổi tên dự án"));
    $("durationInput").addEventListener("change", updateDuration); $("outputWidthSelect").addEventListener("change", (event) => updateProjectSetting("output_width", Number(event.target.value), "Đã đổi độ phân giải")); $("fpsSelect").addEventListener("change", (event) => updateProjectSetting("fps", Number(event.target.value), "Đã đổi tốc độ khung hình"));
    $("audioStartInput").addEventListener("change", updateAudioStart); $("useAudioUrlButton").addEventListener("click", useAudioUrl);
    $("motionSelect").addEventListener("change", (event) => changeMotion(event.target.value)); $("resetMotionButton").addEventListener("click", resetMotion);
    bindLayerField("pathXInput", "path_x", (value) => clamp(value, -6400, 6400)); bindLayerField("pathYInput", "path_y", (value) => clamp(value, -6400, 6400)); bindLayerField("pathBendInput", "path_bend", (value) => clamp(value, -3200, 3200)); bindLayerField("exitXInput", "exit_x", (value) => clamp(value, -6400, 6400)); bindLayerField("exitYInput", "exit_y", (value) => clamp(value, -6400, 6400)); bindLayerField("holdTimeInput", "hold_time", (value) => clamp(value, 0, 3600)); bindLayerField("depthInput", "depth", (value) => clamp(value, 0, 1));
    bindLayerField("amplitudeInput", "amplitude", (value) => clamp(value, 0, 500)); bindLayerField("periodInput", "period", (value) => clamp(value, .1, 3600)); bindLayerField("anchorSelect", "anchor"); bindLayerField("loopInput", "loop");
    const amplitudeSlider = $("amplitudeSlider");
    const updateAmplitudeSlider = () => {
      const layer = selectedLayer(); if (!layer) return;
      const value = clamp(amplitudeSlider.value, 0, 150) / 10;
      if (layer.amplitude === value) return;
      if (!state.amplitudeSliderActive) checkpoint();
      state.amplitudeSliderActive = true; layer.amplitude = value; layer.effect_preset = "custom"; state.dirty = true;
      $("amplitudeInput").value = value; renderCanvas(); renderLayers(); setStatus("Đã cập nhật biên độ · chưa lưu");
    };
    amplitudeSlider.addEventListener("pointerdown", () => { state.amplitudeSliderActive = false; });
    amplitudeSlider.addEventListener("input", updateAmplitudeSlider);
    const finishAmplitudeSlider = () => {
      if (!state.amplitudeSliderActive) return;
      state.amplitudeSliderActive = false; renderAll(); setStatus("Đã cập nhật biên độ · chưa lưu", true);
    };
    amplitudeSlider.addEventListener("change", finishAmplitudeSlider); amplitudeSlider.addEventListener("pointerup", finishAmplitudeSlider); amplitudeSlider.addEventListener("pointercancel", finishAmplitudeSlider);
    bindLayerField("xInput", "x", (value) => clamp(value, -3200, 4800)); bindLayerField("yInput", "y", (value) => clamp(value, -3200, 4800)); bindLayerField("widthInput", "width", (value) => clamp(value, 1, 6400)); bindLayerField("heightInput", "height", (value) => clamp(value, 1, 6400)); bindLayerField("rotationInput", "rotation", (value) => clamp(value, -360, 360)); bindLayerField("startInput", "start", (value) => clamp(value, 0, 3600)); bindLayerField("endInput", "end", (value) => clamp(value, 0, 3600)); bindLayerField("opacityInput", "opacity", (value) => clamp(value, 0, 100) / 100); bindLayerField("lockInput", "position_locked"); bindLayerField("shadowInput", "shadow");
    bindLayerField("brightnessInput", "brightness", (value) => clamp(value, -100, 100)); bindLayerField("flickerSelect", "flicker"); bindLayerField("flickerIntensityInput", "flicker_intensity", (value) => clamp(value, 0, 100)); bindLayerField("flickerSpeedInput", "flicker_speed", (value) => clamp(value, .1, 20));
    bindLayerField("glowEnabledInput", "glow_enabled"); bindLayerField("glowRadiusInput", "glow_radius", (value) => clamp(value, 0, 160)); bindLayerField("glowStrengthInput", "glow_strength", (value) => clamp(value, 0, 100) / 100); bindLayerField("glowColorInput", "glow_color"); bindLayerField("appearanceSelect", "appearance"); bindLayerField("appearanceDurationInput", "appearance_duration", (value) => clamp(value, 0, 3600));
    bindLayerField("shadowAngleInput", "shadow_angle", (value) => clamp(value, -360, 360)); bindLayerField("shadowDistanceInput", "shadow_distance", (value) => clamp(value, 0, 200)); bindLayerField("shadowBlurInput", "shadow_blur", (value) => clamp(value, 0, 80)); bindLayerField("shadowOpacityInput", "shadow_opacity", (value) => clamp(value, 0, 100) / 100);
    bindLayerField("raysInput", "rays", (value) => clamp(value, 0, 100)); bindLayerField("raysAngleInput", "rays_angle", (value) => clamp(value, -360, 360)); bindLayerField("raysWidthInput", "rays_width", (value) => clamp(value, 1, 160));
    bindLayerField("particlesInput", "particles", (value) => clamp(value, 0, 200)); bindLayerField("particleSizeInput", "particle_size", (value) => clamp(value, .5, 30)); bindLayerField("particleSpeedInput", "particle_speed", (value) => clamp(value, 0, 200)); bindLayerField("fogInput", "fog", (value) => clamp(value, 0, 100));
    bindLayerField("colorShiftInput", "color_shift", (value) => clamp(value, 0, 100)); bindLayerField("colorFromInput", "color_from"); bindLayerField("colorToInput", "color_to");
    $("applyPresetButton").addEventListener("click", applyPreset); $("resetEffectsButton").addEventListener("click", resetEffects);
    document.querySelectorAll(".tab-button").forEach((button) => button.addEventListener("click", () => switchTab(button.dataset.tab)));
    const bubbleFields = [
      ["bubbleShapeSelect", "shape", (value) => value], ["bubbleBackgroundColor", "background", (value) => value],
      ["bubbleDiameterInput", "diameter", Number], ["bubbleCenterInput", "center", Number],
      ["bubbleFlightSelect", "flight", (value) => value], ["bubbleDirectionSelect", "direction", (value) => value],
      ["bubbleInitialScaleInput", "initial_scale", Number], ["bubbleSwayInput", "sway", Number],
      ["bubbleBrightnessInput", "brightness", Number], ["bubbleOpacityInput", "opacity", Number],
      ["bubbleInkPercent", "ink_percent", Number], ["bubbleColorPercent", "color_percent", Number],
      ["bubblePcutPercent", "pcut_percent", Number],
    ];
    $("bubbleEnabledInput").addEventListener("change", () => updateBubbleSetting("enabled", $("bubbleEnabledInput").checked));
    bubbleFields.forEach(([id, key, convert]) => $(id).addEventListener("change", () => updateBubbleSetting(key, convert($(id).value))));
    [["bubbleInkEnabled", "ink_enabled"], ["bubbleColorEnabled", "color_enabled"], ["bubblePcutEnabled", "pcut_enabled"]]
      .forEach(([id, key]) => $(id).addEventListener("change", () => updateBubbleSetting(key, $(id).checked)));
    $("bubbleLayerStageSelect").addEventListener("change", (event) => assignBubbleStage(event.target.value));
    $("bubbleFrameInput").addEventListener("change", (event) => {
      const file = event.target.files?.[0]; event.target.value = "";
      if (!file) return;
      if (file.size > 20_000_000) { setStatus("Viền Bubble PNG/WebP tối đa 20 MB", true); return; }
      const reader = new FileReader();
      reader.onload = () => {
        checkpoint(); state.project.lite_bubble = normalizeBubbleSettings({ ...state.project.lite_bubble,
          frame_data: String(reader.result || ""), frame_name: file.name });
        changed("Đã nạp viền Bubble");
      };
      reader.onerror = () => setStatus("Không đọc được tệp viền Bubble", true);
      reader.readAsDataURL(file);
    });
    $("clearBubbleFrameButton").addEventListener("click", () => {
      checkpoint(); state.project.lite_bubble = { ...state.project.lite_bubble, frame_data: "", frame_name: "" }; changed("Đã gỡ viền Bubble");
    });
    $("resetBubbleSettingsButton").addEventListener("click", () => {
      checkpoint(); state.project.lite_bubble = bubbleDefaults(); changed("Đã đặt lại thiết lập Bubble");
    });
    canvas.addEventListener("pointerdown", pointerDown); canvas.addEventListener("pointermove", pointerMove); canvas.addEventListener("pointerup", pointerUp); canvas.addEventListener("pointercancel", pointerUp);
    window.addEventListener("resize", renderCanvas);
    window.addEventListener("beforeunload", (event) => { if (state.dirty) { event.preventDefault(); event.returnValue = ""; } });
    window.addEventListener("dragover", (event) => { if ([...(event.dataTransfer?.items || [])].some((item) => item.kind === "file")) event.preventDefault(); });
    window.addEventListener("drop", (event) => {
      const files = [...(event.dataTransfer?.files || [])]; const images = files.filter((file) => file.type.startsWith("image/"));
      if (images.length) { event.preventDefault(); images.forEach(addImageFile); }
    });
    window.addEventListener("keydown", (event) => {
      const typing = ["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement?.tagName);
      if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        const key = event.key.toLowerCase();
        if (key === "n" && !typing) { event.preventDefault(); openSampleScene(); return; }
        if (key === "o" && !typing) { event.preventDefault(); $("projectFileInput").click(); return; }
        if (key === "s") { event.preventDefault(); downloadProject(); return; }
        if (key === "e" && !typing) { event.preventDefault(); exportVideo(); return; }
        if (key === "d" && !typing && selectedLayer()) { event.preventDefault(); duplicateLayer(); return; }
        if (key === "z" && !typing) { event.preventDefault(); event.shiftKey ? redo() : undo(); return; }
        if (key === "y" && !typing) { event.preventDefault(); redo(); return; }
        if (key === "i" && !typing) { event.preventDefault(); $("imageFileInput").click(); return; }
        if (key === "l" && !typing) { event.preventDefault(); toggleLayerLock(); return; }
      }
      if (event.code === "Space" && !typing && document.activeElement?.tagName !== "BUTTON") { event.preventDefault(); togglePlay(); return; }
      if (event.key === "F1") { event.preventDefault(); showHelp(false); return; }
      if (!selectedLayer() || typing || document.activeElement?.tagName === "BUTTON") return;
      const step = event.shiftKey ? 25 : 5;
      if (event.key === "ArrowLeft") { event.preventDefault(); nudge(-step, 0); }
      if (event.key === "ArrowRight") { event.preventDefault(); nudge(step, 0); }
      if (event.key === "ArrowUp") { event.preventDefault(); nudge(0, -step); }
      if (event.key === "ArrowDown") { event.preventDefault(); nudge(0, step); }
      if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); deleteLayer(); }
    });
  }
  setupEvents(); renderAll(); setStatus("Đang mở cảnh mẫu…"); openSampleScene();
})();

