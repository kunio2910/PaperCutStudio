(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const canvas = $("previewCanvas");
  const ctx = canvas.getContext("2d");
  const audioPlayer = $("audioPlayer");
  const motionOptions = PCSMotion.options;
  const motionDefaults = PCSMotion.defaults;
  const motionRecipes = PCSMotion.presets;
  const parameterSpecs = { ...PCSMotion.parameters,
    path_x: ["Điểm đầu ΔX", -6400, 6400, 10], path_y: ["Điểm đầu ΔY", -6400, 6400, 10],
    path_bend: ["Độ cong", -3200, 3200, 10], exit_x: ["Điểm ra ΔX", -6400, 6400, 10],
    exit_y: ["Điểm ra ΔY", -6400, 6400, 10], hold_time: ["Dừng tại chỗ (s)", 0, 3600, .5],
    depth: ["Chiều sâu parallax", 0, 1, .1],
    anchor_x: ["Tâm xoay X (%)", 0, 100, .1], anchor_y: ["Tâm xoay Y (%)", 0, 100, .1],
  };
  const parameterVisibility = {
    travel_x: ["butterfly", "walk"], travel_y: ["leaf_fall", "butterfly", "orbit"],
    turn: ["leaf_fall", "butterfly", "shake", "walk"], flutter: ["leaf_fall", "butterfly", "spring", "shake", "walk"],
    damping: ["spring"], motion_delay: ["stagger"], stagger_step: ["stagger"],
    path_x: ["curve", "enter_exit"], path_y: ["curve", "enter_exit"], path_bend: ["curve"],
    exit_x: ["enter_exit"], exit_y: ["enter_exit"], hold_time: ["enter_exit"], depth: ["parallax"],
  };
  const motionStorageKey = "paper-cut-studio-motion-presets-v1";
  let personalMotions = {};
  let motionStorageError = "";
  const effectDefaults = {
    brightness: 0, flicker: "off", flicker_intensity: 0, flicker_speed: 1,
    glow_enabled: false, glow_color: "#ffd76a", glow_radius: 18, glow_strength: 0,
    appearance: "none", appearance_duration: 0, shadow: false,
  };
  const baseLayer = (name = "Lớp giấy") => ({
    name, image: "", id: crypto.randomUUID ? crypto.randomUUID().replaceAll("-", "") : `${Date.now()}${Math.random()}`,
    x: 800, y: 450, width: 400, height: 300, rotation: 0, opacity: 1, visible: true,
    ...motionDefaults, template_slot: "", fit: "stretch", start: 0, end: 30,
    ...effectDefaults, shadow_angle: 55, shadow_distance: 7, shadow_blur: 0, shadow_opacity: .28,
    rays: 0, rays_angle: 70, rays_width: 45, particles: 0, particle_size: 3, particle_speed: 12,
    fog: 0, color_shift: 0, color_from: "#304f99", color_to: "#ffd76a",
    position_locked: false, effect_preset: "custom", motion_preset: "custom", motion_base: "custom",
  });
  const newProject = (aspect = "16:9") => ({
    format: "paper-cut-studio", version: 2, title: "Dự án giấy Lite", duration: 30,
    audio_source: "", audio_data: "", audio_mime: "", audio_duration: 0, audio_start: 0,
    fps: 30, output_width: aspect === "9:16" ? 1080 : 1920, zoom: 6, camera: "in",
    aspect_ratio: aspect, layers: [],
  });

  const state = {
    project: newProject(), selectedId: "", time: 0, playing: false, dirty: false,
    timelineVisible: true, drag: null, stage: null, imageCache: new Map(),
    undo: [], redo: [], audioUrl: "", lastFrame: 0,
    revision: 0, recoveryEpoch: 0, projectBusy: false, recoveryId: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
    recoveryEntries: [], autosavedToken: "", autosavePending: null,
    scenes: [], sceneNames: [], sceneIds: [], sceneIndex: 0, globalTime: 0, globalAudioTracks: [],
  };
  state.scenes = [state.project]; state.sceneNames = ["Cảnh 1"]; state.sceneIds = [state.project.id || (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}${Math.random()}`)];
  let autosaveTimer = 0;
  const fieldBindings = new Map();

  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function clamp(value, min, max) { return Math.min(max, Math.max(min, Number(value) || 0)); }
  function selectedLayer() { return state.project.layers.find((layer) => layer.id === state.selectedId) || null; }
  function projectDuration() { return state.scenes.reduce((sum, scene) => sum + Math.max(.1, Number(scene.duration) || .1), 0); }
  function sceneStart(index) { return state.scenes.slice(0, index).reduce((sum, scene) => sum + Math.max(.1, Number(scene.duration) || .1), 0); }
  function sceneAtGlobal(value) {
    let start = 0;
    for (let i = 0; i < state.scenes.length; i++) {
      const duration = Math.max(.1, Number(state.scenes[i].duration) || .1);
      if (value < start + duration || i === state.scenes.length - 1) return { index: i, local: Math.max(0, value - start), start };
      start += duration;
    }
    return { index: 0, local: 0, start: 0 };
  }
  function syncActiveScene() { state.scenes[state.sceneIndex] = state.project; }
  function setActiveScene(index, localTime = 0) {
    syncActiveScene();
    state.sceneIndex = clamp(index, 0, state.scenes.length - 1);
    state.project = state.scenes[state.sceneIndex];
    state.selectedId = state.project.layers.at(-1)?.id || "";
    state.time = clamp(localTime, 0, state.project.duration);
  }
  function projectEnvelope() {
    syncActiveScene();
    return { format: "paper-cut-studio", version: 4, title: state.project.title || "Dự án giấy Lite",
      aspect_ratio: state.project.aspect_ratio, fps: state.project.fps, output_width: state.project.output_width,
      audio_tracks: clone(state.globalAudioTracks || []), scenes: state.scenes.map((scene, index) => ({ ...clone(scene), id: state.sceneIds[index], name: state.sceneNames[index] || `Cảnh ${index + 1}` })) };
  }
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
    syncActiveScene();
    state.undo.push({ scenes: clone(state.scenes), names: clone(state.sceneNames), ids: clone(state.sceneIds), globalAudioTracks: clone(state.globalAudioTracks || []), index: state.sceneIndex, time: state.globalTime });
    if (state.undo.length > 40) state.undo.shift();
    state.redo = [];
  }
  function changed(message = "Đã cập nhật") {
    syncActiveScene();
    state.dirty = true;
    state.revision += 1;
    scheduleAutosave();
    renderAll();
    setStatus(`${message} · chưa lưu`, true);
  }
  function scheduleAutosave() {
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => { void autosaveProject(); }, 1000);
  }
  function pendingLayerEdit() {
    const input = document.activeElement, binding = input && fieldBindings.get(input.id), layer = selectedLayer();
    if (!binding || !layer || (input.validity && !input.validity.valid)) return null;
    const value = binding.convert(input.type === "checkbox" ? input.checked : input.value);
    if (layer[binding.key] === value || (typeof value === "number" && !Number.isFinite(value)) ||
        (layer.position_locked && ["x", "y"].includes(binding.key))) return null;
    return { key: binding.key, value, layerId: layer.id };
  }
  function hasUnsavedChanges() { return state.dirty || !!pendingLayerEdit(); }
  async function autosaveProject(force = false) {
    clearTimeout(autosaveTimer);
    if (state.projectBusy) return;
    const edit = pendingLayerEdit(), token = JSON.stringify([state.revision, edit]);
    if ((!state.dirty && !force && !edit) || (!force && state.autosavedToken === token)) return;
    if (state.autosavePending) {
      await state.autosavePending;
      return autosaveProject(force);
    }
    const epoch = state.recoveryEpoch;
    const id = state.recoveryId, project = state.scenes.length > 1 ? projectEnvelope() : clone(state.project), selectedId = state.selectedId, time = state.scenes.length > 1 ? state.globalTime : state.time;
    if (edit) {
      const scene = project.scenes ? project.scenes[state.sceneIndex] : project;
      const layer = scene.layers.find(l => l.id === edit.layerId);
      layer[edit.key] = edit.value;
      if (["anchor_x", "anchor_y"].includes(edit.key)) {
        layer.anchor_x ??= 50;
        layer.anchor_y ??= layer.anchor === "bottom" ? 100 : layer.anchor === "top" ? 0 : 50;
        layer.anchor = "custom";
      }
    }
    try { validateProject(project); }
    catch (error) {
      $("autosaveStatus").textContent = "Chưa tự lưu · hãy kiểm tra thông số";
      $("autosaveStatus").title = error.message;
      return;
    }
    $("autosaveStatus").textContent = "Tự lưu: đang lưu…";
    const pending = PCSRecovery.save(id, project, selectedId, time);
    state.autosavePending = pending.catch(() => {});
    try {
      await pending;
      if (epoch === state.recoveryEpoch) {
        state.autosavedToken = token;
        $("autosaveStatus").textContent = `Tự lưu: ${new Date().toLocaleTimeString("vi-VN")}`;
      }
    } catch (error) {
      if (epoch === state.recoveryEpoch) {
        $("autosaveStatus").textContent = "Tự lưu chưa thành công · hãy lưu .pcut";
        $("autosaveStatus").title = error.message;
      }
    } finally {
      state.autosavePending = null;
    }
  }
  function confirmReplaceProject() {
    if (state.projectBusy) return false;
    return !hasUnsavedChanges() || window.confirm("Dự án có thay đổi chưa lưu thành .pcut. Tiếp tục sẽ thay thế dự án đang mở. Chọn Hủy để lưu .pcut trước.");
  }
  async function prepareProjectReplacement(discard) {
    state.projectBusy = true;
    document.querySelector("main").inert = true;
    document.querySelector("header").inert = true;
    clearTimeout(autosaveTimer);
    state.recoveryEpoch += 1;
    const oldId = state.recoveryId;
    if (state.autosavePending) await state.autosavePending;
    if (discard) {
      try { await PCSRecovery.remove(oldId); }
      catch (_) { /* Keep a previous snapshot when deletion is unavailable. */ }
    }
    state.recoveryId = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
    state.autosavedToken = "";
    state.revision += 1;
    $("autosaveStatus").textContent = "Tự lưu: sẵn sàng";
    stopPlayback();
    state.projectBusy = false;
    document.querySelector("main").inert = false;
    document.querySelector("header").inert = false;
  }
  function stopPlayback() {
    state.playing = false;
    state.lastFrame = 0;
    audioPlayer.pause();
    audioPlayer.removeAttribute("src");
    $("playButton").textContent = "▶";
  }
  async function refreshRecoveries(showEmpty = false) {
    try {
      state.recoveryEntries = await PCSRecovery.list(state.recoveryId);
      const select = $("recoverySelect"); select.replaceChildren();
      state.recoveryEntries.forEach(record => {
        const option = document.createElement("option");
        option.value = record.id;
        option.textContent = `${record.project?.title || "Dự án"} · ${new Date(record.savedAt).toLocaleString("vi-VN")}`;
        select.appendChild(option);
      });
      $("recoveryBanner").hidden = !state.recoveryEntries.length;
      if (showEmpty && !state.recoveryEntries.length) setStatus("Không có bản phục hồi từ phiên trước", true);
    } catch (error) {
      $("autosaveStatus").textContent = "Bộ nhớ tự lưu chưa sẵn sàng · hãy lưu .pcut";
      $("autosaveStatus").title = error.message;
    }
  }
  async function restoreRecovery() {
    const id = $("recoverySelect").value;
    if (!id) return;
    try {
      const record = await PCSRecovery.read(id);
      if (!record || record.format !== "paper-cut-studio-recovery" || record.version !== 1) throw new Error("Bản phục hồi không hợp lệ");
      const project = validateProject(record.project);
      if (!confirmReplaceProject()) return;
      await prepareProjectReplacement(hasUnsavedChanges());
      if (project.__multi) {
        state.scenes = project.scenes; state.sceneNames = project.names; state.sceneIds = project.ids; state.globalAudioTracks = project.globalAudioTracks || []; state.sceneIndex = 0; state.project = project.scenes[0];
      } else {
        state.scenes = [project]; state.sceneNames = [project.title || "Cảnh 1"]; state.sceneIds = [crypto.randomUUID ? crypto.randomUUID().replaceAll("-", "") : `${Date.now()}${Math.random()}`]; state.globalAudioTracks = []; state.sceneIndex = 0; state.project = project;
      }
      const active = sceneAtGlobal(clamp(record.time, 0, project.__multi ? project.scenes.reduce((sum, scene) => sum + scene.duration, 0) : project.duration));
      setActiveScene(active.index, active.local);
      state.globalTime = clamp(record.time, 0, project.__multi ? project.scenes.reduce((sum, scene) => sum + scene.duration, 0) : project.duration);
      state.undo = []; state.redo = [];
      if (state.project.audio_source) loadAudioUrl(state.project.audio_source, state.project.audio_data, state.project.audio_mime);
      changed("Đã khôi phục dự án · hãy lưu .pcut");
      $("recoveryBanner").hidden = true;
      await autosaveProject();
    } catch (error) { setStatus(`Chưa khôi phục được: ${error.message}`, true); }
  }
  async function deleteRecovery() {
    const id = $("recoverySelect").value; if (!id) return;
    if (!window.confirm("Xóa bản phục hồi đã chọn? Tệp .pcut gốc và dự án đang mở được giữ nguyên.")) return;
    try { await PCSRecovery.remove(id); await refreshRecoveries(); }
    catch (error) { setStatus(`Chưa xóa được bản phục hồi: ${error.message}`, true); }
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
    const extra = PCSMotion.extraPose(layer, time);
    opacity *= extra[5];
    return { x: x + extra[0], y: y + extra[1], rotation: layer.rotation + angle + extra[2],
      scaleX: scale * extra[3], scaleY: scale * extra[4], opacity, camera, eased };
  }
  function applyLayerTransform(context, layer, visual) {
    const ax = layer.anchor_x ?? 50;
    const ay = layer.anchor_y ?? (layer.anchor === "bottom" ? 100 : layer.anchor === "top" ? 0 : 50);
    const pivotX = (ax / 100 - .5) * layer.width;
    const pivot = (ay / 100 - .5) * layer.height;
    const wingPivot = layer.motion === "wing_left" ? layer.width / 2 : layer.motion === "wing_right" ? -layer.width / 2 : 0;
    context.translate(visual.x, visual.y);
    context.translate(pivotX, pivot);
    context.translate(wingPivot, 0);
    context.rotate(visual.rotation * Math.PI / 180);
    context.translate(-wingPivot, 0);
    context.scale(visual.scaleX, visual.scaleY);
    context.translate(-pivotX, -pivot);
  }
  function effectValues(layer, time) {
    let brightness = Number(layer.brightness || 0);
    let glow = Number(layer.glow_strength || 0);
    if (layer.flicker !== "off") {
      const pulse = Math.sin(time * Math.max(.1, Number(layer.flicker_speed || 1)) * 4) * Number(layer.flicker_intensity || 0) / 2;
      brightness += pulse;
      if (layer.flicker === "strong") brightness += Math.sin(time * 17) * Number(layer.flicker_intensity || 0) / 2;
      if (layer.flicker === "breath") glow += (Math.sin(time * 2) + 1) / 2 * .25;
    }
    return { brightness, glow };
  }
  function hexToRgba(hex, alpha) {
    const safe = /^#[0-9a-f]{6}$/i.test(hex || "") ? hex : "#ffd76a";
    const number = parseInt(safe.slice(1), 16);
    return `rgba(${number >> 16},${number >> 8 & 255},${number & 255},${alpha})`;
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
  function renderCanvas() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const width = rect.width;
    const height = rect.height;
    const stage = fitStage(width, height);
    state.stage = stage;
    const size = canvasSize();
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = "#e9e5db";
    ctx.fillRect(0, 0, width, height);
    ctx.save();
    ctx.shadowColor = "rgba(30,40,34,.22)";
    ctx.shadowBlur = 20;
    ctx.fillStyle = "#10335e";
    ctx.fillRect(stage.x, stage.y, stage.width, stage.height);
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.rect(stage.x, stage.y, stage.width, stage.height);
    ctx.clip();
    ctx.translate(stage.x, stage.y);
    ctx.scale(stage.scale, stage.scale);
    const cameraProgress = clamp(state.time / Math.max(.1, state.project.duration), 0, 1);
    const eased = cameraProgress * cameraProgress * (3 - 2 * cameraProgress);
    const cameraZoom = Number(state.project.zoom || 0) / 100;
    const cameraScale = state.project.camera === "in" ? 1 + cameraZoom * eased : state.project.camera === "out" ? 1 + cameraZoom * (1 - eased) : 1;
    const pan = cameraZoom * eased;
    const cameraX = (state.project.camera === "pan_right" ? 1 : state.project.camera === "pan_left" ? -1 : 0) * size.width * pan;
    const cameraY = (state.project.camera === "pan_down" ? 1 : state.project.camera === "pan_up" ? -1 : 0) * size.height * pan;
    ctx.translate(size.width / 2, size.height / 2);
    ctx.scale(cameraScale, cameraScale);
    ctx.translate(-size.width / 2, -size.height / 2);
    ctx.translate(cameraX, cameraY);
    const background = ctx.createLinearGradient(0, 0, 0, size.height);
    background.addColorStop(0, "#112f59");
    background.addColorStop(1, "#2b79a1");
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, size.width, size.height);
    for (const layer of state.project.layers) {
      if (!layer.visible || state.time < layer.start || state.time > layer.end) continue;
      rememberImage(layer);
      const visual = motionVisual(layer, state.time);
      const effects = effectValues(layer, state.time);
      ctx.save();
      ctx.globalAlpha = clamp(visual.opacity, 0, 1);
      applyLayerTransform(ctx, layer, visual);
      if (layer.glow_enabled) {
        ctx.shadowColor = hexToRgba(layer.glow_color, clamp(effects.glow, 0, 1) || .25);
        ctx.shadowBlur = Number(layer.glow_radius || 18);
      }
      if (layer.shadow) {
        ctx.shadowColor = `rgba(35,42,38,${clamp(Number(layer.shadow_opacity || .28), 0, 1)})`;
        ctx.shadowBlur = Number(layer.shadow_blur || 8) + 7;
        ctx.shadowOffsetX = Number(layer.shadow_distance || 7) / 2;
        ctx.shadowOffsetY = Number(layer.shadow_distance || 7);
      }
      ctx.filter = `brightness(${Math.max(0, 100 + effects.brightness)}%)`;
      const image = state.imageCache.get(layerImageSource(layer));
      if (image && image.complete && image.naturalWidth) ctx.drawImage(image, -layer.width / 2, -layer.height / 2, layer.width, layer.height);
      else drawPlaceholder(ctx, layer);
      ctx.restore();
      if (layer.id === state.selectedId) {
        ctx.save();
        applyLayerTransform(ctx, layer, visual);
        ctx.strokeStyle = "#f9f8ed";
        ctx.setLineDash([12, 8]);
        ctx.lineWidth = 3 / stage.scale;
        ctx.strokeRect(-layer.width / 2, -layer.height / 2, layer.width, layer.height);
        ctx.restore();
      }
    }
    ctx.restore();
    $("emptyPreview").style.display = state.project.layers.length ? "none" : "grid";
  }
  function renderLayers() {
    const list = $("layersList");
    list.innerHTML = "";
    [...state.project.layers].reverse().forEach((layer) => {
      rememberImage(layer);
      const card = document.createElement("div");
      card.className = `layer-card${layer.id === state.selectedId ? " selected" : ""}`;
      card.dataset.id = layer.id;
      const image = document.createElement("img");
      image.className = "layer-thumb";
      image.alt = "";
      image.src = layerImageSource(layer) || "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='40'%3E%3Crect width='40' height='40' fill='%238ca47c'/%3E%3Cpath d='M7 31l9-10 7 6 5-5 6 9z' fill='%23f8f3e7'/%3E%3C/svg%3E";
      const text = document.createElement("div");
      text.innerHTML = `<div class="layer-name"></div><span class="layer-meta"></span>`;
      text.querySelector(".layer-name").textContent = layer.name;
      text.querySelector(".layer-meta").textContent = `${layer.motion} · ${Math.round(layer.opacity * 100)}%`;
      const lock = document.createElement("button");
      lock.className = `lock-button${layer.position_locked ? " locked" : ""}`;
      lock.textContent = layer.position_locked ? "🔒" : "⌑";
      lock.title = layer.position_locked ? "Mở khóa vị trí" : "Khóa vị trí";
      lock.setAttribute("aria-label", lock.title);
      lock.addEventListener("click", (event) => {
        event.stopPropagation();
        checkpoint();
        layer.position_locked = !layer.position_locked;
        changed(layer.position_locked ? "Đã khóa vị trí lớp" : "Đã mở khóa vị trí lớp");
      });
      card.append(image, text, lock);
      card.addEventListener("click", () => { selectLayer(layer.id); canvas.focus(); });
      list.appendChild(card);
    });
  }
  function renderTimeline() {
    const duration = Math.max(.1, state.project.duration), total = Math.max(.1, projectDuration());
    $("timelineRange").max = total;
    $("timelineRange").value = clamp(state.globalTime, 0, total);
    $("timelineEndLabel").textContent = `${Math.round(total)}s`;
    $("timeLabel").textContent = `${formatTime(state.globalTime)} / ${formatTime(total)}`;
    const sceneStrip = $("sceneStrip");
    if (sceneStrip) {
      sceneStrip.replaceChildren();
      $("sceneTotalLabel").textContent = `${Number(total.toFixed(1))} giây toàn phim`;
      state.scenes.forEach((scene, index) => {
        const card = document.createElement("button"); card.type = "button"; card.className = `scene-card${index === state.sceneIndex ? " active" : ""}`;
        card.style.flexGrow = String(Math.max(1, scene.duration));
        const title = document.createElement("strong"); title.textContent = `${index + 1} · ${state.sceneNames[index] || `Cảnh ${index + 1}`}`;
        const meta = document.createElement("small"); meta.textContent = `${formatTime(sceneStart(index))}–${formatTime(sceneStart(index) + scene.duration)} · ${scene.duration}s`;
        card.append(title, meta); card.addEventListener("click", () => { state.globalTime = sceneStart(index); setActiveScene(index, 0); renderAll(); }); sceneStrip.appendChild(card);
      });
    }
    const tracks = $("timelineTracks");
    tracks.innerHTML = "";
    [...state.project.layers].reverse().forEach((layer) => {
      const track = document.createElement("div");
      track.className = "timeline-track";
      const clip = document.createElement("div");
      clip.style.cssText = `position:absolute;left:${layer.start / duration * 100}%;width:${Math.max(1, (layer.end - layer.start) / duration * 100)}%;height:100%;background:${layer.id === state.selectedId ? "#9caf7d" : "#c8d4ae"};border-radius:5px`;
      const label = document.createElement("span");
      label.textContent = layer.name;
      clip.appendChild(label);
      track.appendChild(clip);
      track.addEventListener("click", () => selectLayer(layer.id));
      tracks.appendChild(track);
    });
  }
  function setControl(id, value) { const element = $(id); if (element) element.value = value; }
  function toggleControls(disabled) {
    ["motionSelect", "amplitudeInput", "periodInput", "anchorSelect", "loopInput", "resetMotionButton",
      "xInput", "yInput", "widthInput", "heightInput", "rotationInput", "opacityInput", "startInput", "endInput", "lockInput", "shadowInput",
      "presetSelect", "applyPresetButton", "resetEffectsButton", "brightnessInput", "flickerSelect", "flickerIntensityInput", "flickerSpeedInput",
      "glowEnabledInput", "glowRadiusInput", "glowStrengthInput", "glowColorInput", "appearanceSelect", "appearanceDurationInput"].forEach((id) => { if ($(id)) $(id).disabled = disabled; });
  }
  function renderInspector() {
    const layer = selectedLayer();
    $("inspectorTitle").textContent = layer ? layer.name : "Chưa chọn lớp";
    $("selectionHint").textContent = layer ? `${layer.motion} · ${layer.position_locked ? "đang khóa" : "có thể kéo thả"}` : "Chọn một lớp hoặc thêm ảnh để bắt đầu";
    toggleControls(!layer);
    refreshMotionRecipes(layer);
    if (!layer) return;
    setControl("motionSelect", layer.motion); setControl("amplitudeInput", layer.amplitude); setControl("periodInput", layer.period); setControl("anchorSelect", layer.anchor);
    $("loopInput").checked = !!layer.loop;
    ["x", "y", "width", "height", "rotation", "start", "end"].forEach((key) => setControl(`${key}Input`, layer[key]));
    setControl("opacityInput", Math.round(layer.opacity * 100)); $("lockInput").checked = !!layer.position_locked; $("shadowInput").checked = !!layer.shadow;
    setControl("presetSelect", layer.effect_preset || "custom"); setControl("brightnessInput", layer.brightness); setControl("flickerSelect", layer.flicker);
    setControl("flickerIntensityInput", layer.flicker_intensity); setControl("flickerSpeedInput", layer.flicker_speed); $("glowEnabledInput").checked = !!layer.glow_enabled;
    setControl("glowRadiusInput", layer.glow_radius); setControl("glowStrengthInput", Math.round(layer.glow_strength * 100)); setControl("glowColorInput", layer.glow_color);
    setControl("appearanceSelect", layer.appearance); setControl("appearanceDurationInput", layer.appearance_duration);
    $("xInput").disabled = layer.position_locked; $("yInput").disabled = layer.position_locked;
  }
  function renderAll() {
    renderLayers(); renderInspector(); renderTimeline(); renderCanvas();
    $("aspectRatioSelect").value = state.project.aspect_ratio;
    $("resolutionLabel").textContent = `${state.project.output_width} × ${outputHeight()}`;
    $("cameraSelect").value = state.project.camera; $("zoomInput").value = state.project.zoom;
    $("audioStartInput").value = state.project.audio_start;
    $("clearAudioButton").disabled = !state.project.audio_source;
    $("audioDurationLabel").textContent = state.project.audio_source ? `Audio ${Number(state.project.audio_duration || 0).toFixed(2)}s · video ${Number(state.project.duration || 0).toFixed(2)}s` : "Chưa chọn";
    $("timelinePanel").classList.toggle("hidden", !state.timelineVisible);
    $("timelineToggleButton").textContent = state.timelineVisible ? "Ẩn dòng thời gian" : "Hiện dòng thời gian";
    $("undoButton").disabled = !state.undo.length; $("redoButton").disabled = !state.redo.length;
    setStatus(state.dirty ? "Đã thay đổi · hãy lưu .pcut" : "Sẵn sàng chỉnh sửa");
  }
  function selectLayer(id) { state.selectedId = id || ""; renderAll(); }
  function updateLayer(key, value, message = "Đã cập nhật lớp") {
    const layer = selectedLayer();
    if (!layer || (layer.position_locked && (key === "x" || key === "y"))) return;
    if (layer[key] === value) return;
    checkpoint(); layer[key] = value;
    if (key === "motion") {
      layer.motion_preset = "custom";
      layer.motion_base = Object.keys(motionRecipes).find(k => motionRecipes[k].values.motion === value) || "custom";
    }
    if (key === "anchor") layer.anchor_x = layer.anchor_y = value === "custom" ? 50 : null;
    if (key === "anchor_x" || key === "anchor_y") {
      layer.anchor_x ??= 50;
      layer.anchor_y ??= layer.anchor === "bottom" ? 100 : layer.anchor === "top" ? 0 : 50;
      layer.anchor = "custom";
    }
    if (key !== "effect_preset" && ["brightness", "flicker", "flicker_intensity", "flicker_speed", "glow_enabled", "glow_color", "glow_radius", "glow_strength", "appearance", "appearance_duration", "shadow", "motion", "amplitude", "period", "phase", "loop", "anchor", "path_x", "path_y", "path_bend", "exit_x", "exit_y", "hold_time", "depth"].includes(key)) layer.effect_preset = "custom";
    changed(message);
  }
  function bindLayerField(id, key, convert = (value) => value, event = "change") {
    fieldBindings.set(id, { key, convert });
    $(id).addEventListener("input", scheduleAutosave);
    $(id).addEventListener(event, () => {
      const value = convert($(id).type === "checkbox" ? $(id).checked : $(id).value);
      updateLayer(key, value);
    });
  }
  function resetMotion() {
    const layer = selectedLayer(); if (!layer) return;
    checkpoint(); Object.assign(layer, clone(motionDefaults)); layer.effect_preset = "custom"; layer.motion_preset = layer.motion_base = "custom"; changed("Đã đặt lại chuyển động về mặc định");
  }
  function readMotionRecipes() {
    try {
      const raw = localStorage.getItem(motionStorageKey);
      if (!raw) return;
      if (raw.length > 2000000) throw new Error("Thư viện quá lớn");
      const data = JSON.parse(raw);
      if (!data || data.version !== 1 || !data.presets || typeof data.presets !== "object" || Array.isArray(data.presets) || Object.keys(data.presets).length > 200) throw new Error("Sai định dạng thư viện");
      for (const [key, record] of Object.entries(data.presets)) {
        if (!key.startsWith("user_") || key.length > 100 || !record || typeof record.name !== "string" || !record.name.trim() || record.name.length > 80 ||
            !(record.base === "custom" || Object.hasOwn(motionRecipes, record.base)) || !PCSMotion.validValues(record.values)) throw new Error("Mẫu không hợp lệ");
      }
      personalMotions = data.presets;
    } catch (error) { motionStorageError = error.message; }
  }
  function writeMotionRecipes(records) {
    try {
      if (motionStorageError) throw new Error(motionStorageError);
      localStorage.setItem(motionStorageKey, JSON.stringify({ version: 1, presets: records }));
      personalMotions = records;
      return true;
    } catch (error) { setStatus(`Chưa lưu được thư viện mẫu: ${error.message}`, true); return false; }
  }
  function recipeRecord(key) { return motionRecipes[key] || personalMotions[key]; }
  function updateMotionRecipeButtons() {
    const selected = !!selectedLayer();
    const key = $("motionRecipeSelect").value;
    $("applyMotionRecipeButton").disabled = !selected || !recipeRecord(key);
    $("saveMotionRecipeButton").disabled = !selected;
    $("updateMotionRecipeButton").disabled = !selected || !personalMotions[key];
    $("deleteMotionRecipeButton").disabled = !personalMotions[key];
    $("defaultMotionRecipeButton").disabled = !selected;
    $("staggerLayersButton").disabled = !selected;
  }
  function refreshMotionRecipes(layer) {
    const select = $("motionRecipeSelect");
    select.replaceChildren();
    const option = (key, label) => { const item = document.createElement("option"); item.value = key; item.textContent = label; select.appendChild(item); };
    option("custom", "Tùy chỉnh");
    Object.entries(motionRecipes).forEach(([key, r]) => option(key, r.name));
    Object.entries(personalMotions).forEach(([key, r]) => option(key, `Của tôi · ${r.name}`));
    const key = layer?.motion_preset || "custom";
    if (key !== "custom" && !recipeRecord(key)) option(key, "Mẫu riêng từ dự án");
    select.value = key;
    const record = recipeRecord(key);
    const modified = layer && record && JSON.stringify(PCSMotion.values(layer)) !== JSON.stringify(record.values);
    $("motionRecipeStatus").textContent = motionStorageError ? `Không đọc được mẫu riêng: ${motionStorageError}` : modified ? "Đã chỉnh thông số · lưu để dùng lại" : "Mẫu riêng lưu trong trình duyệt này; thông số của lớp lưu cùng .pcut.";
    for (const field of Object.keys(parameterSpecs)) {
      const control = $(`motionParam_${field}`);
      control.disabled = !layer;
      const visible = !!layer && (field === "phase" || field.startsWith("anchor_") || parameterVisibility[field]?.includes(layer.motion));
      control.parentElement.hidden = !visible;
      if (layer) control.value = layer[field] ?? (field === "anchor_x" ? 50 : layer.anchor === "bottom" ? 100 : layer.anchor === "top" ? 0 : 50);
    }
    $("staggerLayersButton").hidden = !layer || layer.motion !== "stagger";
    $("butterflyHint").hidden = !layer || layer.motion !== "butterfly";
    updateMotionRecipeButtons();
  }
  function assignRecipe(layer, key, record) {
    Object.assign(layer, clone(record.values));
    layer.motion_preset = key;
    layer.motion_base = Object.hasOwn(motionRecipes, key) ? key : record.base || "custom";
    if (layer.effect_preset === "descent") layer.effect_preset = "custom";
  }
  function applyMotionRecipe() {
    const layer = selectedLayer(), key = $("motionRecipeSelect").value, record = recipeRecord(key);
    if (!layer || !record) return;
    checkpoint(); assignRecipe(layer, key, record); changed(`Đã áp dụng «${record.name}»`);
  }
  function saveMotionRecipe(update = false) {
    const layer = selectedLayer(); if (!layer) return;
    const previousKey = $("motionRecipeSelect").value;
    const record = personalMotions[previousKey];
    if (update && !record) return;
    const name = update ? record.name : window.prompt("Tên mẫu riêng (tối đa 80 ký tự):", "Chuyển động của tôi");
    if (name === null) return;
    if (!name.trim() || name.trim().length > 80 || !PCSMotion.validValues(PCSMotion.values(layer))) { setStatus("Tên hoặc thông số mẫu chưa hợp lệ", true); return; }
    if (!update && Object.keys(personalMotions).length >= 200) { setStatus("Thư viện có tối đa 200 mẫu riêng", true); return; }
    const key = update ? previousKey : "user_" + (globalThis.crypto?.randomUUID?.() || `${Date.now()}${Math.random()}`);
    const records = { ...personalMotions, [key]: { name: name.trim(), base: layer.motion_base || "custom", values: PCSMotion.values(layer) } };
    if (!writeMotionRecipes(records)) return;
    checkpoint(); layer.motion_preset = key; changed(`Đã lưu mẫu «${name.trim()}» để dùng lại`);
  }
  function deleteMotionRecipe() {
    const key = $("motionRecipeSelect").value; if (!personalMotions[key]) return;
    const records = { ...personalMotions }; delete records[key];
    if (writeMotionRecipes(records)) { renderInspector(); setStatus("Đã xóa mẫu riêng; chuyển động trên lớp vẫn được giữ", true); }
  }
  function resetMotionRecipe() {
    const layer = selectedLayer(); if (!layer) return;
    let base = layer.motion_base;
    if (!motionRecipes[base]) base = Object.keys(motionRecipes).find(k => motionRecipes[k].values.motion === layer.motion) || "custom";
    const record = motionRecipes[base] || { values: { ...motionDefaults, motion: layer.motion } };
    checkpoint(); assignRecipe(layer, base, record); changed("Đã về thông số gốc của mẫu; mẫu riêng đã lưu vẫn được giữ");
  }
  function applyStaggerToLayers() {
    const layer = selectedLayer(); if (!layer || layer.motion !== "stagger") return;
    const targets = state.project.layers.slice(state.project.layers.indexOf(layer)).filter(l => l.visible);
    const values = PCSMotion.values(layer);
    checkpoint();
    targets.forEach((other, index) => {
      assignRecipe(other, layer.motion_preset, { values, base: layer.motion_base });
      other.motion_delay = Math.min(3600, values.motion_delay + index * values.stagger_step);
    });
    changed(`Đã áp dụng xuất hiện nối tiếp cho ${targets.length} lớp`);
  }
  const presetValues = {
    angel: { brightness: 12, glow_enabled: true, glow_color: "#ffd76a", glow_radius: 34, glow_strength: .65, flicker: "breath", flicker_intensity: 10, flicker_speed: 1.2 },
    descent: { motion: "curve", amplitude: 18, period: 8, path_x: 0, path_y: -420, path_bend: 160, exit_x: 0, exit_y: 0, glow_enabled: true, glow_radius: 30, glow_strength: .55, appearance: "soft", appearance_duration: 1.2 },
    candle: { brightness: 8, glow_enabled: true, glow_color: "#ffb45c", glow_radius: 24, glow_strength: .45, flicker: "strong", flicker_intensity: 18, flicker_speed: 1.6 },
    moon: { brightness: -5, glow_enabled: true, glow_color: "#a8c9ff", glow_radius: 28, glow_strength: .38, flicker: "soft", flicker_intensity: 4, flicker_speed: .5 },
    sweep: { glow_enabled: true, glow_color: "#ffe7a3", glow_radius: 18, glow_strength: .35, flicker: "sweep", flicker_intensity: 20, flicker_speed: 1.1 },
    soft: { appearance: "soft", appearance_duration: 1.5 },
  };
  function applyPreset() {
    const layer = selectedLayer(); if (!layer) return;
    const preset = $("presetSelect").value;
    checkpoint();
    Object.assign(layer, clone(presetValues[preset] || effectDefaults));
    layer.effect_preset = preset;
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
    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        const size = canvasSize(); const scale = Math.min(1, 600 / image.naturalWidth, 600 / image.naturalHeight);
        checkpoint(); const layer = baseLayer(file.name.replace(/\.[^/.]+$/, "").slice(0, 200));
        layer.image = base64FromDataUrl(reader.result); layer.x = size.width / 2; layer.y = size.height / 2; layer.width = image.naturalWidth * scale; layer.height = image.naturalHeight * scale; layer.end = state.project.duration; layer.shadow = true;
        state.project.layers.push(layer); state.selectedId = layer.id; changed(`Đã thêm ${file.name}`);
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  }
  function addEmptyLayer() { checkpoint(); const layer = baseLayer("Lớp trống"); layer.end = state.project.duration; state.project.layers.push(layer); state.selectedId = layer.id; changed("Đã thêm lớp trống"); }
  function updateLayerDuration(previousDuration) {
    for (const layer of state.project.layers) {
      if (Math.abs(Number(layer.end) - previousDuration) < .001) layer.end = state.project.duration;
      layer.start = Math.min(layer.start, state.project.duration); layer.end = Math.max(layer.start, Math.min(layer.end, state.project.duration));
    }
  }
  function setAudioDuration(duration) {
    if (!Number.isFinite(duration) || duration <= 0) return;
    const previous = state.project.duration;
    state.project.audio_duration = duration; state.project.duration = Math.min(3600, state.project.audio_start + duration); updateLayerDuration(previous); state.time = Math.min(state.time, state.project.duration); state.dirty = true; renderAll();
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
    checkpoint(); const previous = state.project.duration; state.project.audio_source = ""; state.project.audio_data = ""; state.project.audio_mime = ""; state.project.audio_duration = 0; state.project.audio_start = 0; state.project.duration = 30; updateLayerDuration(previous); audioPlayer.pause(); audioPlayer.removeAttribute("src"); renderAll(); setStatus("Đã bỏ âm thanh", true);
  }
  function updateAudioStart() {
    if (!state.project.audio_source) return;
    const value = clamp($("audioStartInput").value, 0, Math.max(0, 3600 - state.project.audio_duration)); checkpoint(); const previous = state.project.duration; state.project.audio_start = value; state.project.duration = Math.min(3600, value + state.project.audio_duration); updateLayerDuration(previous); state.time = Math.min(state.time, state.project.duration); changed(`Âm thanh bắt đầu sau ${value.toFixed(1)} giây`);
  }
  function changeAspect() {
    const ratio = $("aspectRatioSelect").value; if (ratio === state.project.aspect_ratio) return;
    const before = canvasSize(); checkpoint(); const after = ratio === "9:16" ? { width: 900, height: 1600 } : { width: 1600, height: 900 };
    state.scenes.forEach(scene => { scene.aspect_ratio = ratio; scene.output_width = ratio === "9:16" ? 1080 : 1920; scene.layers.forEach((layer) => { layer.x *= after.width / before.width; layer.y *= after.height / before.height; }); });
    state.project = state.scenes[state.sceneIndex];
    changed(`Đã đổi khung ${ratio}`);
  }
  function setCamera(key, value) { checkpoint(); state.project[key] = value; changed("Đã cập nhật máy quay"); }
  function downloadProject() {
    const pendingEdit = pendingLayerEdit();
    if (pendingEdit) updateLayer(pendingEdit.key, pendingEdit.value);
    try { validateProject(projectEnvelope()); }
    catch (error) { setStatus(error.message, true); return; }
    // Browsers cannot confirm a completed download; retain a recovery copy.
    void autosaveProject(true);
    const blob = new Blob([JSON.stringify(projectEnvelope(), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob); const anchor = document.createElement("a"); anchor.href = url; anchor.download = `${(state.project.title || "paper-cut-project").replace(/[^\w\-]+/g, "-")}.pcut`; anchor.click(); URL.revokeObjectURL(url); state.dirty = false; renderAll(); setStatus("Đã tải dự án .pcut", true);
  }
  function normalizeLayer(raw) { return { ...baseLayer(raw?.name || "Lớp giấy"), ...(raw || {}) }; }
  function validateProject(data) {
    if (data && data.format === "paper-cut-studio" && data.version === 4) {
      if (!Array.isArray(data.scenes) || data.scenes.length < 1 || data.scenes.length > 100) throw new Error("Dự án cần có từ 1 đến 100 cảnh.");
      const scenes = data.scenes.map((raw, index) => {
        const scene = validateProject({ ...raw, format: "paper-cut-studio", version: 2,
        aspect_ratio: data.aspect_ratio, fps: data.fps, output_width: data.output_width,
        title: String(raw.name || `Cảnh ${index + 1}`), audio_source: raw.audio_source || "", audio_data: raw.audio_data || "", audio_mime: raw.audio_mime || "", audio_duration: raw.audio_duration || 0, audio_start: raw.audio_start || 0 });
        scene.audio_tracks = Array.isArray(raw.audio_tracks) ? clone(raw.audio_tracks) : [];
        return scene;
      });
      const meta = newProject(data.aspect_ratio === "9:16" ? "9:16" : "16:9");
      meta.title = String(data.title || "Dự án giấy Lite"); meta.fps = Number(data.fps || 30); meta.output_width = Number(data.output_width || meta.output_width);
      if (![24, 25, 30, 60].includes(meta.fps) || ![360, 640, 720, 1080, 1280, 1920].includes(meta.output_width)) throw new Error("Định dạng dự án nhiều cảnh không hợp lệ.");
      return { __multi: true, meta, globalAudioTracks: Array.isArray(data.audio_tracks) ? clone(data.audio_tracks) : [], scenes, names: data.scenes.map((raw, i) => String(raw.name || `Cảnh ${i + 1}`)), ids: data.scenes.map(raw => String(raw.id || crypto.randomUUID().replaceAll("-", ""))) };
    }
    if (!data || data.format !== "paper-cut-studio" || ![1, 2, 3].includes(data.version)) throw new Error("File không phải dự án Paper Cut Studio phiên bản 1, 2 hoặc 3.");
    if (!Array.isArray(data.layers) || data.layers.length > 150) throw new Error("Dự án có tối đa 150 lớp.");
    const layers = data.layers.map(normalizeLayer);
    if (!layers.every(l => PCSMotion.validValues(PCSMotion.values(l)))) throw new Error("Thông số chuyển động trong dự án không hợp lệ.");
    const project = { ...newProject(data.aspect_ratio === "9:16" ? "9:16" : "16:9"), ...data, layers };
    const number = (value, low, high) => typeof value === "number" && Number.isFinite(value) && value >= low && value <= high;
    if (typeof project.title !== "string" || project.title.length > 200 || !number(project.duration, .1, 3600) ||
        !["16:9", "9:16"].includes(project.aspect_ratio) || ![24,25,30,60].includes(project.fps) ||
        !(project.aspect_ratio === "9:16" ? [360,720,1080] : [640,1280,1920]).includes(project.output_width) ||
        !number(project.zoom,0,30) || !["still","in","out","pan_left","pan_right","pan_up","pan_down"].includes(project.camera))
      throw new Error("Định dạng hoặc thời lượng dự án không hợp lệ.");
    for (const layer of layers) {
      if (typeof layer.name !== "string" || layer.name.length > 200 || typeof layer.image !== "string" || layer.image.length > 70000000 ||
          !number(layer.x,-3200,4800) || !number(layer.y,-3200,4800) || !number(layer.width,1,6400) || !number(layer.height,1,6400) ||
          !number(layer.rotation,-360,360) || !number(layer.opacity,0,1) || !number(layer.start,0,3600) || !number(layer.end,layer.start,3600))
        throw new Error("Thông số lớp ảnh trong dự án không hợp lệ.");
    }
    return project;
  }
  function openProjectFile(file) {
    if (file.size > 250_000_000) { setStatus(`Không mở được ${file.name}: dự án vượt quá giới hạn 250 MB.`, true); return; }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const text = String(reader.result || "").replace(/^\uFEFF/, "");
        const data = validateProject(JSON.parse(text));
        if (!confirmReplaceProject()) return;
        await prepareProjectReplacement(hasUnsavedChanges());
        if (data.__multi) {
          state.scenes = data.scenes; state.sceneNames = data.names; state.sceneIds = data.ids; state.globalAudioTracks = data.globalAudioTracks || []; state.sceneIndex = 0; state.project = data.scenes[0];
        } else {
          state.scenes = [data]; state.sceneNames = [data.title || "Cảnh 1"]; state.sceneIds = [crypto.randomUUID ? crypto.randomUUID().replaceAll("-", "") : `${Date.now()}${Math.random()}`]; state.globalAudioTracks = []; state.sceneIndex = 0; state.project = data;
        }
        state.selectedId = state.project.layers.at(-1)?.id || ""; state.time = 0; state.globalTime = 0; state.undo = []; state.redo = []; state.dirty = false;
        if (state.project.audio_source) loadAudioUrl(state.project.audio_source, state.project.audio_data, state.project.audio_mime);
        else audioPlayer.removeAttribute("src");
        renderAll(); setStatus(`Đã mở ${file.name}`, true);
      } catch (error) { setStatus(`Không mở được ${file.name}: ${error.message || "tệp dự án không hợp lệ"}`, true); }
    };
    reader.onerror = () => setStatus(`Không đọc được tệp ${file.name}. Hãy chọn lại tệp và thử mở lại.`, true);
    reader.readAsText(file);
  }
  async function createNewProject() {
    if (!confirmReplaceProject()) return;
    await prepareProjectReplacement(hasUnsavedChanges());
    state.project = newProject($("aspectRatioSelect").value); state.scenes = [state.project]; state.sceneNames = ["Cảnh 1"]; state.sceneIds = [crypto.randomUUID ? crypto.randomUUID().replaceAll("-", "") : `${Date.now()}${Math.random()}`]; state.globalAudioTracks = []; state.sceneIndex = 0; state.selectedId = ""; state.time = 0; state.globalTime = 0; state.undo = []; state.redo = []; state.dirty = false; audioPlayer.removeAttribute("src"); renderAll(); setStatus("Đã tạo dự án mới", true);
  }
  function seek(value) {
    const global = clamp(value, 0, projectDuration());
    const active = sceneAtGlobal(global);
    if (active.index !== state.sceneIndex) setActiveScene(active.index, active.local); else state.time = active.local;
    state.globalTime = global;
    renderTimeline(); renderCanvas(); syncAudio();
  }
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
    state.globalTime += (timestamp - state.lastFrame) / 1000; state.lastFrame = timestamp;
    if (state.globalTime >= projectDuration()) { state.globalTime = projectDuration(); state.playing = false; audioPlayer.pause(); $("playButton").textContent = "▶"; }
    const active = sceneAtGlobal(state.globalTime);
    if (active.index !== state.sceneIndex) setActiveScene(active.index, active.local); else state.time = active.local;
    renderTimeline(); renderCanvas();
    if (state.playing) requestAnimationFrame(animationFrame);
  }
  function togglePlay() {
    if (state.globalTime >= projectDuration()) state.globalTime = 0;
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
    for (let index = state.project.layers.length - 1; index >= 0; index -= 1) {
      const layer = state.project.layers[index]; if (!layer.visible || state.time < layer.start || state.time > layer.end) continue;
      const visual = motionVisual(layer, state.time); const angle = -visual.rotation * Math.PI / 180;
      if (visual.opacity <= .001) continue;
      const px = ((layer.anchor_x ?? 50) / 100 - .5) * layer.width;
      const py = ((layer.anchor_y ?? (layer.anchor === "bottom" ? 100 : layer.anchor === "top" ? 0 : 50)) / 100 - .5) * layer.height;
      const wing = layer.motion === "wing_left" ? layer.width / 2 : layer.motion === "wing_right" ? -layer.width / 2 : 0;
      const dx = point.x - visual.x - px - wing; const dy = point.y - visual.y - py;
      const localX = (dx * Math.cos(angle) - dy * Math.sin(angle) + wing) / visual.scaleX + px;
      const localY = (dx * Math.sin(angle) + dy * Math.cos(angle)) / visual.scaleY + py;
      if (Math.abs(localX) <= layer.width / 2 && Math.abs(localY) <= layer.height / 2) return layer.id;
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
  function restoreHistory(entry) {
    if (entry && Array.isArray(entry.scenes)) {
      state.scenes = entry.scenes; state.sceneNames = entry.names; state.sceneIds = entry.ids; state.globalAudioTracks = entry.globalAudioTracks || []; state.sceneIndex = clamp(entry.index, 0, state.scenes.length - 1); state.project = state.scenes[state.sceneIndex]; state.globalTime = Number(entry.time) || 0;
      const active = sceneAtGlobal(state.globalTime); state.sceneIndex = active.index; state.project = state.scenes[active.index]; state.time = active.local;
    } else {
      state.scenes = [entry]; state.sceneNames = [entry.title || "Cảnh 1"]; state.sceneIds = [crypto.randomUUID ? crypto.randomUUID().replaceAll("-", "") : `${Date.now()}${Math.random()}`]; state.globalAudioTracks = []; state.sceneIndex = 0; state.project = entry; state.time = 0; state.globalTime = 0;
    }
    state.selectedId = state.project.layers.some((l) => l.id === state.selectedId) ? state.selectedId : state.project.layers.at(-1)?.id || "";
  }
  function undo() { if (!state.undo.length) return; syncActiveScene(); state.redo.push({ scenes: clone(state.scenes), names: clone(state.sceneNames), ids: clone(state.sceneIds), globalAudioTracks: clone(state.globalAudioTracks || []), index: state.sceneIndex, time: state.globalTime }); restoreHistory(state.undo.pop()); changed("Đã hoàn tác"); }
  function redo() { if (!state.redo.length) return; syncActiveScene(); state.undo.push({ scenes: clone(state.scenes), names: clone(state.sceneNames), ids: clone(state.sceneIds), globalAudioTracks: clone(state.globalAudioTracks || []), index: state.sceneIndex, time: state.globalTime }); restoreHistory(state.redo.pop()); changed("Đã làm lại"); }
  function switchTab(tab) {
    document.querySelectorAll(".tab-button").forEach((button) => button.classList.toggle("active", button.dataset.tab === tab));
    document.querySelectorAll(".tab-page").forEach((page) => page.classList.toggle("active", page.dataset.page === tab));
  }
  function setupMotionOptions() { motionOptions.forEach(([label, value]) => { const option = document.createElement("option"); option.textContent = label; option.value = value; $("motionSelect").appendChild(option); }); }
  function setupEvents() {
    setupMotionOptions();
    readMotionRecipes();
    $("showRecoveryButton").addEventListener("click", () => { void refreshRecoveries(true); });
    $("addSceneButton").addEventListener("click", () => {
      checkpoint(); syncActiveScene();
      const blank = newProject(state.project.aspect_ratio); blank.title = "Cảnh trống"; blank.duration = 4; blank.layers = [];
      state.scenes.splice(state.sceneIndex + 1, 0, blank); state.sceneNames.splice(state.sceneIndex + 1, 0, "Cảnh trống"); state.sceneIds.splice(state.sceneIndex + 1, 0, crypto.randomUUID ? crypto.randomUUID().replaceAll("-", "") : `${Date.now()}${Math.random()}`);
      setActiveScene(state.sceneIndex + 1, 0); changed("Đã thêm cảnh trống");
    });
    $("duplicateSceneButton").addEventListener("click", () => {
      checkpoint(); syncActiveScene();
      const copy = clone(state.project); copy.title = `${state.sceneNames[state.sceneIndex] || "Cảnh"} · bản sao`;
      state.scenes.splice(state.sceneIndex + 1, 0, copy); state.sceneNames.splice(state.sceneIndex + 1, 0, copy.title); state.sceneIds.splice(state.sceneIndex + 1, 0, crypto.randomUUID ? crypto.randomUUID().replaceAll("-", "") : `${Date.now()}${Math.random()}`);
      setActiveScene(state.sceneIndex + 1, 0); changed("Đã nhân bản cảnh");
    });
    $("renameSceneButton").addEventListener("click", () => {
      const name = window.prompt("Tên cảnh", state.sceneNames[state.sceneIndex] || `Cảnh ${state.sceneIndex + 1}`);
      if (name && name.trim()) { checkpoint(); state.sceneNames[state.sceneIndex] = name.trim().slice(0, 200); state.project.title = state.sceneNames[state.sceneIndex]; changed("Đã đổi tên cảnh"); }
    });
    $("setSceneDurationButton").addEventListener("click", () => {
      const value = Number(window.prompt("Độ dài cảnh (giây)", String(state.project.duration)));
      if (!Number.isFinite(value) || value < .1 || value > 3600) return;
      checkpoint(); const previous = state.project.duration; state.project.duration = value;
      state.project.layers.forEach(layer => { if (Math.abs(Number(layer.end) - previous) < .001) layer.end = value; layer.start = Math.min(layer.start, value); layer.end = Math.max(layer.start, Math.min(layer.end, value)); });
      state.time = Math.min(state.time, value); state.globalTime = sceneStart(state.sceneIndex) + state.time; changed("Đã đổi độ dài cảnh");
    });
    $("deleteSceneButton").addEventListener("click", () => {
      if (state.scenes.length <= 1) { setStatus("Dự án cần giữ lại ít nhất một cảnh", true); return; }
      if (!window.confirm("Xóa cảnh đang chọn?")) return;
      checkpoint(); state.scenes.splice(state.sceneIndex, 1); state.sceneNames.splice(state.sceneIndex, 1); state.sceneIds.splice(state.sceneIndex, 1); setActiveScene(Math.min(state.sceneIndex, state.scenes.length - 1), 0); changed("Đã xóa cảnh");
    });
    $("restoreRecoveryButton").addEventListener("click", () => { void restoreRecovery(); });
    $("deleteRecoveryButton").addEventListener("click", () => { void deleteRecovery(); });
    $("hideRecoveryButton").addEventListener("click", () => { $("recoveryBanner").hidden = true; });
    window.addEventListener("beforeunload", event => {
      if (hasUnsavedChanges()) { event.preventDefault(); event.returnValue = ""; }
    });
    document.addEventListener("visibilitychange", () => { if (document.hidden) void autosaveProject(); });
    window.addEventListener("pagehide", () => { void autosaveProject(); });
    setInterval(() => { void autosaveProject(); }, 15000);
    for (const [key, [title, low, high, step]] of Object.entries(parameterSpecs)) {
      const label = document.createElement("label"); label.textContent = title;
      const input = document.createElement("input"); input.id = `motionParam_${key}`; input.type = "number";
      input.min = low; input.max = high; input.step = step; label.appendChild(input); $("motionParameters").appendChild(label);
      bindLayerField(input.id, key, value => clamp(value, low, high));
    }
    $("motionRecipeSelect").addEventListener("change", updateMotionRecipeButtons);
    $("applyMotionRecipeButton").addEventListener("click", applyMotionRecipe);
    $("saveMotionRecipeButton").addEventListener("click", () => saveMotionRecipe(false));
    $("updateMotionRecipeButton").addEventListener("click", () => saveMotionRecipe(true));
    $("deleteMotionRecipeButton").addEventListener("click", deleteMotionRecipe);
    $("defaultMotionRecipeButton").addEventListener("click", resetMotionRecipe);
    $("staggerLayersButton").addEventListener("click", applyStaggerToLayers);
    $("newProjectButton").addEventListener("click", createNewProject); $("openProjectButton").addEventListener("click", () => $("projectFileInput").click()); $("saveProjectButton").addEventListener("click", downloadProject);
    $("projectFileInput").addEventListener("change", (event) => { if (event.target.files[0]) openProjectFile(event.target.files[0]); event.target.value = ""; });
    $("imageFileInput").addEventListener("change", (event) => { [...event.target.files].forEach(addImageFile); event.target.value = ""; }); $("audioFileInput").addEventListener("change", (event) => { if (event.target.files[0]) addAudioFile(event.target.files[0]); event.target.value = ""; });
    $("clearAudioButton").addEventListener("click", clearAudio); $("addEmptyLayerButton").addEventListener("click", addEmptyLayer); $("duplicateLayerButton").addEventListener("click", duplicateLayer); $("deleteLayerButton").addEventListener("click", deleteLayer);
    $("moveLayerUpButton").addEventListener("click", () => moveLayer(1)); $("moveLayerDownButton").addEventListener("click", () => moveLayer(-1)); $("undoButton").addEventListener("click", undo); $("redoButton").addEventListener("click", redo);
    $("timelineToggleButton").addEventListener("click", () => { state.timelineVisible = !state.timelineVisible; renderAll(); }); $("timelineStartButton").addEventListener("click", () => { state.playing = false; $("playButton").textContent = "▶"; seek(0); }); $("playButton").addEventListener("click", togglePlay); $("timelineRange").addEventListener("input", (event) => seek(event.target.value));
    $("aspectRatioSelect").addEventListener("change", changeAspect); $("cameraSelect").addEventListener("change", (event) => setCamera("camera", event.target.value)); $("zoomInput").addEventListener("change", (event) => setCamera("zoom", clamp(event.target.value, 0, 30)));
    $("audioStartInput").addEventListener("change", updateAudioStart); $("useAudioUrlButton").addEventListener("click", useAudioUrl);
    $("motionSelect").addEventListener("change", (event) => { updateLayer("motion", event.target.value); }); $("resetMotionButton").addEventListener("click", resetMotion);
    bindLayerField("amplitudeInput", "amplitude", (value) => clamp(value, 0, 500)); bindLayerField("periodInput", "period", (value) => clamp(value, .1, 3600)); bindLayerField("anchorSelect", "anchor"); bindLayerField("loopInput", "loop");
    ["x", "y", "width", "height", "rotation", "start", "end"].forEach((key) => bindLayerField(`${key}Input`, key, (value) => Number(value))); bindLayerField("opacityInput", "opacity", (value) => clamp(value, 0, 100) / 100); bindLayerField("lockInput", "position_locked"); bindLayerField("shadowInput", "shadow");
    bindLayerField("brightnessInput", "brightness", (value) => clamp(value, -100, 100)); bindLayerField("flickerSelect", "flicker"); bindLayerField("flickerIntensityInput", "flicker_intensity", (value) => clamp(value, 0, 100)); bindLayerField("flickerSpeedInput", "flicker_speed", (value) => clamp(value, .1, 20));
    bindLayerField("glowEnabledInput", "glow_enabled"); bindLayerField("glowRadiusInput", "glow_radius", (value) => clamp(value, 0, 160)); bindLayerField("glowStrengthInput", "glow_strength", (value) => clamp(value, 0, 100) / 100); bindLayerField("glowColorInput", "glow_color"); bindLayerField("appearanceSelect", "appearance"); bindLayerField("appearanceDurationInput", "appearance_duration", (value) => clamp(value, 0, 3600));
    $("applyPresetButton").addEventListener("click", applyPreset); $("resetEffectsButton").addEventListener("click", resetEffects);
    document.querySelectorAll(".tab-button").forEach((button) => button.addEventListener("click", () => switchTab(button.dataset.tab)));
    canvas.addEventListener("pointerdown", pointerDown); canvas.addEventListener("pointermove", pointerMove); canvas.addEventListener("pointerup", pointerUp); canvas.addEventListener("pointercancel", pointerUp);
    window.addEventListener("resize", renderCanvas);
    window.addEventListener("keydown", (event) => {
      if (!selectedLayer() || ["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(document.activeElement?.tagName)) return;
      const step = event.shiftKey ? 25 : 5;
      if (event.key === "ArrowLeft") { event.preventDefault(); nudge(-step, 0); }
      if (event.key === "ArrowRight") { event.preventDefault(); nudge(step, 0); }
      if (event.key === "ArrowUp") { event.preventDefault(); nudge(0, -step); }
      if (event.key === "ArrowDown") { event.preventDefault(); nudge(0, step); }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") { event.preventDefault(); event.shiftKey ? redo() : undo(); }
    });
  }
  setupEvents(); renderAll();
  void refreshRecoveries();
})();
