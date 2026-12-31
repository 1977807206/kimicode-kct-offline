import { DEFAULTS, DEFAULT_ENDPOINT, SETTINGS_KEY, SETTINGS_EVENT, messageOf } from "../state/settings.js";
import { CACHE_INDEX_KEY, CACHE_EVENT, clearTranslationCache } from "../services/cache-store.js";
import { localEndpoint, describeDestination, checkService, translateOffline, errorBrief } from "../services/providers.js";

export async function renderSettings(ctx, element) {
  let disposed = false;
  let card = null;
  let onExternalChange = null;
  let onCacheChanged = null;
  let themeSub;
  const dirty = new Set();
  let readRevision = 0;
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    if (onExternalChange) window.removeEventListener(SETTINGS_EVENT, onExternalChange);
    if (onCacheChanged) window.removeEventListener(CACHE_EVENT, onCacheChanged);
    themeSub?.dispose?.();
    card?.remove();
  };
  ctx.onDispose?.(cleanup);
  if (disposed) return cleanup;

  const stored = await ctx.storage.get(SETTINGS_KEY).catch(() => undefined);
  if (disposed) return cleanup;
  const settings = { ...DEFAULTS, ...(stored && typeof stored === "object" ? stored : {}) };

  card = createNode("section", "ekdp-settings");
  const applyTheme = (theme) => {
    const scheme = theme?.scheme === "dark" ? "dark" : "light";
    card.dataset.ekdpScheme = scheme;
    card.dataset.colorScheme = scheme;
  };
  applyTheme(ctx.ui?.theme?.());
  themeSub = ctx.ui?.onThemeChange?.(applyTheme);

  const intro = createNode(
    "p",
    "ekdp-intro",
    "把英文思考过程离线翻成简体中文。翻译全部在本机完成，不发送给 Bing、Google 或任何翻译网站；代码、命令和链接留在本机。",
  );

  const primaryGroup = createNode("div", "ekdp-group");

  let autoChecked = settings.autoTranslate !== false;
  const autoSwitch = createSwitch("展开后自动翻译", autoChecked, next => {
    autoChecked = next;
    dirty.add("autoTranslate");
  });
  const autoRow = settingRow("展开后自动翻译", "关闭后只在点击思考块上的「翻译」时请求。", autoSwitch);
  primaryGroup.append(autoRow);

  const endpointGroup = createNode("div", "ekdp-group ekdp-subcard");
  const endpointInput = document.createElement("input");
  endpointInput.type = "url";
  endpointInput.className = "ekdp-input";
  endpointInput.placeholder = DEFAULT_ENDPOINT;
  endpointInput.value = settings.endpoint || DEFAULT_ENDPOINT;

  const endpointHint = createNode("small", "ekdp-hint");
  const endpointField = stackedField("本机离线服务地址", "默认 " + DEFAULT_ENDPOINT + "。只允许本机回环地址（127.0.0.1 / localhost / [::1]）。", endpointInput);
  endpointField.append(endpointHint);

  const serviceState = createNode("small", "ekdp-hint", "正在检查本机离线服务…");
  const checkButton = createButton("检查服务", "ekdp-button", () => void refreshService());
  const testButton = createButton("测试翻译", "ekdp-button", () => void runTestTranslation());
  const resetButton = createButton("恢复默认地址", "ekdp-button ekdp-button-quiet", () => {
    endpointInput.value = DEFAULT_ENDPOINT;
    dirty.add("endpoint");
    syncServiceHint();
  });
  const serviceBar = createNode("div", "ekdp-input-row");
  serviceBar.append(checkButton, testButton, resetButton);
  const serviceRow = settingRow("本机小服务状态", serviceState, serviceBar);

  const testResult = createNode("small", "ekdp-hint");
  testResult.setAttribute("aria-live", "polite");
  const testWrap = createNode("div", "ekdp-field");
  testWrap.append(testResult);

  endpointGroup.append(endpointField, serviceRow, testWrap);

  const cacheGroup = createNode("div", "ekdp-group");
  const cacheState = createNode("small", "ekdp-hint", "正在检查缓存…");
  const cacheClear = document.createElement("button");
  cacheClear.type = "button";
  cacheClear.className = "ekdp-button ekdp-button-quiet";
  cacheClear.textContent = "清除翻译缓存";
  const cacheRow = settingRow("翻译缓存", cacheState, cacheClear);
  cacheGroup.append(cacheRow);

  const footer = createNode("div", "ekdp-footer");
  const status = createNode("p", "ekdp-status");
  status.setAttribute("aria-live", "polite");
  const save = document.createElement("button");
  save.type = "button";
  save.className = "ekdp-button ekdp-button-primary";
  save.textContent = "保存设置";
  footer.append(status, save);

  const diagnostics = createNode("p", "ekdp-diag");
  diagnostics.setAttribute("aria-live", "polite");
  let serviceSummary = "服务未检查";
  let cacheSummary = "缓存未检查";

  card.append(intro, primaryGroup, endpointGroup, cacheGroup, footer, diagnostics);
  element.append(card);

  function setStatus(text, tone = "neutral") {
    status.textContent = text;
    status.dataset.tone = tone;
  }

  function updateDiagnostics() {
    diagnostics.textContent = `本机离线翻译（Argos） · 简体中文 · ${cacheSummary} · ${serviceSummary} · v${ctx.plugin.version}`;
  }

  function syncServiceHint() {
    endpointHint.textContent = describeDestination({ endpoint: endpointInput.value });
    updateDiagnostics();
  }
  endpointInput.addEventListener("input", () => {
    dirty.add("endpoint");
    syncServiceHint();
  });
  syncServiceHint();

  function syncControls(next) {
    Object.assign(settings, next);
    if (!dirty.has("autoTranslate") && next.autoTranslate !== undefined) {
      autoChecked = next.autoTranslate !== false;
      setSwitchState(autoSwitch, autoChecked);
    }
    if (!dirty.has("endpoint") && next.endpoint !== undefined) endpointInput.value = next.endpoint;
    syncServiceHint();
  }

  onExternalChange = async () => {
    if (disposed) return;
    const revision = ++readRevision;
    const next = await ctx.storage.get(SETTINGS_KEY).catch(() => undefined);
    if (disposed || revision !== readRevision || !next || typeof next !== "object") return;
    syncControls({ ...settings, ...next });
  };
  window.addEventListener(SETTINGS_EVENT, onExternalChange);

  async function refreshService() {
    if (disposed) return;
    const draftEndpoint = endpointInput.value.trim();
    if (!localEndpoint({ endpoint: draftEndpoint })) {
      serviceState.textContent = "地址无效：只允许 http://127.0.0.1、localhost 或 http://[::1]。";
      serviceSummary = "地址无效";
      updateDiagnostics();
      return;
    }
    serviceState.textContent = "正在连接本机小服务…";
    try {
      await checkService(ctx, { endpoint: draftEndpoint });
      if (disposed) return;
      serviceState.textContent = "本机服务在线，离线模型已就绪（不联网）。";
      serviceSummary = "服务在线";
    } catch (error) {
      if (disposed) return;
      serviceState.textContent = "本机服务未连接：请先启动本机离线服务（运行 start-service.vbs）后再点「检查服务」。";
      serviceSummary = "服务未连接";
    }
    updateDiagnostics();
  }

  async function runTestTranslation() {
    const draftEndpoint = endpointInput.value.trim();
    if (!localEndpoint({ endpoint: draftEndpoint })) {
      testResult.textContent = "请先填写有效的本机服务地址（http://127.0.0.1:17895/translate）。";
      return;
    }
    testButton.disabled = true;
    testResult.textContent = "正在本机试翻…";
    try {
      const result = await translateOffline(
        ctx,
        ["Let's check whether offline translation still works when external websites are unreachable."],
        "zh",
        { endpoint: draftEndpoint },
      );
      if (disposed) return;
      testResult.textContent = `测试译文：${result[0] || "（空）"}`;
      serviceState.textContent = "本机服务在线，离线模型已就绪（不联网）。";
      serviceSummary = "服务在线";
      updateDiagnostics();
    } catch (error) {
      if (disposed) return;
      testResult.textContent = `测试失败：${errorBrief(error)}（${messageOf(error)}）`;
    } finally {
      testButton.disabled = false;
    }
  }

  async function saveSettings() {
    const normalized = localEndpoint({ endpoint: endpointInput.value.trim() });
    if (!normalized) {
      setStatus("本机服务地址无效：只允许 http://127.0.0.1、http://localhost 或 http://[::1]。", "error");
      return;
    }
    save.disabled = true;
    try {
      const latest = await ctx.storage.get(SETTINGS_KEY);
      if (disposed) return;
      const next = {
        ...DEFAULTS,
        ...(latest && typeof latest === "object" ? latest : {}),
        targetLanguage: "zh",
        provider: "offline",
        autoTranslate: autoChecked,
        endpoint: normalized,
      };
      await ctx.storage.set(SETTINGS_KEY, next);
      dirty.clear();
      syncControls(next);
      endpointInput.value = next.endpoint;
      setStatus("已保存。已展开的思考块会按新设置重新翻译。", "ok");
      window.dispatchEvent(new Event(SETTINGS_EVENT));
      void refreshService();
    } catch (error) {
      setStatus(`保存失败：${messageOf(error)}`, "error");
    } finally {
      save.disabled = false;
    }
  }

  save.addEventListener("click", () => void saveSettings());

  async function refreshCache() {
    if (disposed) return;
    try {
      const index = await ctx.storage.get(CACHE_INDEX_KEY);
      const entries = Array.isArray(index) ? index : index?.entries || [];
      if (disposed) return;
      cacheState.textContent = entries.length
        ? `已缓存 ${entries.length} 个段落，命中时直接复用译文（断网也直接显示）。`
        : "暂无缓存段落。";
      cacheSummary = entries.length ? `缓存 ${entries.length} 段` : "无缓存";
    } catch {
      if (disposed) return;
      cacheState.textContent = "无法读取缓存状态。";
      cacheSummary = "缓存状态不可读";
    }
    updateDiagnostics();
  }

  cacheClear.addEventListener("click", async () => {
    cacheClear.disabled = true;
    try {
      await clearTranslationCache(ctx.storage, "settings");
      if (disposed) return;
      setStatus("翻译缓存已清除。", "ok");
      await refreshCache();
    } catch (error) {
      if (disposed) return;
      setStatus(`清除缓存失败：${messageOf(error)}`, "error");
    } finally {
      cacheClear.disabled = false;
    }
  });

  await refreshCache().catch(() => {});
  if (disposed) return cleanup;
  await refreshService().catch(() => {});

  onCacheChanged = event => {
    if (disposed || event.detail?.source === "settings") return;
    queueMicrotask(() => void Promise.resolve(event.detail?.clear).then(refreshCache, refreshCache));
  };
  window.addEventListener(CACHE_EVENT, onCacheChanged);

  return cleanup;
}

function createNode(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function createButton(text, className, onClick) {
  const button = createNode("button", className, text);
  button.type = "button";
  button.addEventListener("click", onClick);
  return button;
}

function fieldCopy(label, hint) {
  return [createNode("strong", "ekdp-label", label),
    typeof hint === "string" ? createNode("small", "ekdp-hint", hint) : hint].filter(Boolean);
}

function settingRow(label, hint, control) {
  const row = createNode("div", "ekdp-setting-row");
  const copy = createNode("div", "ekdp-setting-copy");
  const slot = createNode("div", "ekdp-setting-control");
  copy.append(...fieldCopy(label, hint));
  slot.append(control);
  row.append(copy, slot);
  return row;
}

function stackedField(label, hint, control) {
  const wrapper = createNode("div", "ekdp-field");
  wrapper.append(...fieldCopy(label, hint), control);
  return wrapper;
}

function setSwitchState(button, checked) {
  button.setAttribute("aria-checked", String(Boolean(checked)));
  button.dataset.checked = checked ? "true" : "false";
}

function createSwitch(label, initial, onChange) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "ekdp-switch";
  button.setAttribute("role", "switch");
  button.setAttribute("aria-label", label);
  setSwitchState(button, initial);
  button.addEventListener("click", () => {
    if (button.disabled) return;
    const next = button.getAttribute("aria-checked") !== "true";
    setSwitchState(button, next);
    onChange(next);
  });
  return button;
}
