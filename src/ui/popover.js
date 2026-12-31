import { SETTINGS_KEY, SETTINGS_EVENT, messageOf } from "../state/settings.js";
import { checkService, describeDestination } from "../services/providers.js";
import { clearTranslationCache } from "../services/cache-store.js";

function createSettingsPopover(ctx, engine, blocks) {
  let panel = null;
  let anchor = null;
  let singleBlock = false;
  let themeSub;
  let serviceCheckToken = 0;

  function toggle(button, enhanced) {
    if (panel && anchor === button) {
      close();
      return;
    }
    open(button, enhanced);
  }

  function open(button, enhanced) {
    close();
    anchor = button;
    singleBlock = enhanced;
    panel = document.createElement("div");
    panel.className = "ekdp-kct-panel ekdp-p-root ekdp-p-card ekdp-p-col";
    panel.dataset.ekdpOwned = "1";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "离线思考翻译设置");
    anchor.setAttribute("aria-expanded", "true");
    const applyTheme = (theme) => {
      const scheme = theme?.scheme === "dark" ? "dark" : "light";
      panel.dataset.ekdpScheme = scheme;
      panel.dataset.colorScheme = scheme;
    };
    applyTheme(ctx.ui?.theme?.());
    themeSub = ctx.ui?.onThemeChange?.(applyTheme);
    (button.ownerDocument || document).body.appendChild(panel);
    render();
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
  }

  function close(restoreFocus = false) {
    if (!panel) return;
    serviceCheckToken += 1;
    themeSub?.dispose?.();
    themeSub = undefined;
    panel.remove();
    panel = null;
    if (anchor?.isConnected) {
      anchor.setAttribute("aria-expanded", "false");
      if (restoreFocus) anchor.focus();
    }
    anchor = null;
    window.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("resize", place);
    window.removeEventListener("scroll", place, true);
  }

  function closeFor(button) {
    if (anchor === button) close();
  }

  function refresh() {
    if (panel) render();
  }

  function dispose() {
    close();
  }

  function onPointerDown(event) {
    if (!panel) return;
    const target = event.composedPath?.()[0] ?? event.target;
    if (panel.contains(target) || anchor?.contains(target)) return;
    close();
  }

  function onKeyDown(event) {
    if (!panel || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    close(true);
  }

  function place() {
    if (!panel) return;
    if (!anchor?.isConnected) {
      close();
      return;
    }
    const rect = anchor.getBoundingClientRect();
    const width = Math.min(320, Math.max(240, window.innerWidth - 16));
    panel.style.width = `${width}px`;
    panel.style.visibility = "hidden";
    const height = panel.offsetHeight;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    let top = rect.bottom + 6;
    if (top + height > window.innerHeight - 8) {
      top = Math.max(8, rect.top - height - 6);
    }
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
    panel.style.visibility = "visible";
  }

  function render() {
    if (!panel) return;
    panel.replaceChildren();

    const heading = document.createElement("div");
    heading.className = "ekdp-kct-panel-head";
    const title = document.createElement("strong");
    title.textContent = "离线翻译设置";
    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "ekdp-kct-btn";
    closeButton.textContent = "关闭";
    closeButton.addEventListener("click", () => close(true));
    heading.append(title, closeButton);

    const note = document.createElement("p");
    note.className = "ekdp-kct-note";
    note.setAttribute("aria-live", "polite");

    async function apply(patch) {
      try {
        const latest = await ctx.storage.get(SETTINGS_KEY);
        const next = { ...engine.settings, ...latest, ...patch, provider: "offline", targetLanguage: "zh" };
        await ctx.storage.set(SETTINGS_KEY, next);
        Object.assign(engine.settings, next);
        window.dispatchEvent(new CustomEvent(SETTINGS_EVENT, { detail: { source: "inline" } }));
      } catch (error) {
        note.textContent = `保存失败：${messageOf(error)}`;
      }
    }

    const auto = document.createElement("label");
    auto.className = "ekdp-kct-check";
    const autoInput = document.createElement("input");
    autoInput.type = "checkbox";
    autoInput.checked = engine.settings.autoTranslate !== false;
    autoInput.addEventListener("change", () => void apply({ autoTranslate: autoInput.checked }));
    auto.append(autoInput, document.createTextNode(" 展开后自动翻译"));

    const stats = document.createElement("p");
    stats.className = "ekdp-kct-note ekdp-kct-stats";
    const refreshStats = () => {
      stats.textContent = `${singleBlock ? 1 : blocks.size} 个思考块 · 缓存 ${engine.cacheCount()} 段 · 本机离线英→中`;
    };
    refreshStats();

    const clear = document.createElement("button");
    clear.type = "button";
    clear.className = "ekdp-kct-btn";
    clear.textContent = "清除翻译缓存";
    clear.addEventListener("click", async () => {
      clear.disabled = true;
      try {
        await clearTranslationCache(ctx.storage, "inline");
        clear.textContent = "缓存已清除";
        refreshStats();
      } catch (error) {
        stats.textContent = `清除缓存失败：${messageOf(error)}`;
      } finally {
        clear.disabled = false;
      }
    });

    const openSettings = document.createElement("button");
    openSettings.type = "button";
    openSettings.className = "ekdp-kct-btn";
    openSettings.textContent = "完整设置";
    openSettings.addEventListener("click", () => {
      if (!ctx.ui.openSettings) {
        note.textContent = "当前宿主没有打开设置页的入口，请在「设置 → 插件」中找到「思考翻译离线版」。";
        return;
      }
      void ctx.ui.openSettings("plugins-ekd").catch(error => {
        note.textContent = `无法打开设置页：${messageOf(error)}`;
      });
    });

    const tools = document.createElement("div");
    tools.className = "ekdp-kct-panel-actions";
    tools.append(clear, openSettings);

    const serviceState = document.createElement("p");
    serviceState.className = "ekdp-kct-note";
    serviceState.textContent = "正在检查本机离线服务…";
    const token = ++serviceCheckToken;
    void checkService(ctx, engine.settings).then(
      () => {
        if (panel && token === serviceCheckToken) serviceState.textContent = "本机服务在线 · 完全离线，不访问翻译网站。";
      },
      () => {
        if (panel && token === serviceCheckToken) {
          serviceState.textContent = "本机服务未连接：请先启动本机离线服务（运行 start-service.vbs）。";
        }
      },
    );

    const hint = document.createElement("p");
    hint.className = "ekdp-kct-note";
    hint.textContent = describeDestination(engine.settings);

    panel.append(heading, auto, tools, stats, serviceState, hint, note);
    place();
  }

  return { toggle, closeFor, refresh, dispose };
}

export { createSettingsPopover };
