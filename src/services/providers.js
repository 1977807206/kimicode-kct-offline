import { DEFAULT_ENDPOINT, messageOf } from "../state/settings.js";

const LOCAL_ENDPOINT_HOSTS = new Set(["127.0.0.1", "[::1]", "localhost"]);

function localEndpoint(settings) {
  const raw = String(settings?.endpoint ?? DEFAULT_ENDPOINT).trim();
  if (!raw) return "";
  let url;
  try {
    url = new URL(raw);
  } catch {
    return "";
  }
  if (url.protocol !== "http:" || !LOCAL_ENDPOINT_HOSTS.has(url.hostname)) return "";
  if (url.username || url.password || url.hash) return "";
  if (!url.pathname || url.pathname === "/") url.pathname = "/translate";
  return url.href;
}

async function translateOffline(ctx, texts, lang, settings) {
  const endpoint = localEndpoint(settings);
  if (!endpoint) {
    throw Object.assign(new Error("本机端点地址无效，只允许 http://127.0.0.1、localhost 或 [::1]"), { status: 400 });
  }
  const target = lang === "zh" ? "zh" : lang;
  const payload = await request(ctx, endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ texts, source: "en", target }),
  });
  const list = payload?.translations;
  if (!Array.isArray(list) || list.length !== texts.length) throw new Error("本机服务返回格式不正确");
  return list.map(item => (typeof item === "string" && item.trim() ? item : null));
}

async function checkService(ctx, settings) {
  const endpoint = localEndpoint(settings);
  if (!endpoint) throw new Error("本机端点地址无效");
  const origin = new URL(endpoint).origin;
  const payload = await request(ctx, `${origin}/health`, { method: "GET" });
  if (payload?.ok !== true) throw new Error("本机服务健康检查未通过");
  return payload;
}

async function request(ctx, url, init) {
  let response;
  try {
    response = await ctx.net.fetch(url, init);
  } catch (error) {
    throw Object.assign(new Error(messageOf(error) || "本机连接失败"), {
      status: 0,
      cause: error,
    });
  }
  if (response.status < 200 || response.status >= 300) {
    const error = Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
    throw error;
  }
  try {
    return JSON.parse(response.body);
  } catch {
    throw new Error("本机服务响应不是 JSON");
  }
}

function describeDestination(settings) {
  const endpoint = localEndpoint(settings);
  if (!endpoint) return "本机端点地址无效：只允许 http://127.0.0.1、http://localhost 或 http://[::1]，翻译已暂停。";
  const origin = new URL(endpoint).origin;
  return `本机离线服务 ${origin} · 只发送英文思考正文，代码与链接留在本机；不访问翻译网站，断网可用（需本机小服务已启动）。`;
}

function errorBrief(error) {
  const status = Number(error?.status) || 0;
  const text = String(error?.message || error || "").trim();
  if (error?.code === "CODE_VALIDATION" || /代码校验失败/.test(text)) return "代码校验失败";
  if (status === 0) return "本机服务未连接";
  if (status === 503) return "本机模型准备中";
  if (status >= 500) return `本机服务返回 ${status}`;
  if (status >= 400) return `HTTP ${status}`;
  if (/超时|timeout|deadline/i.test(text)) return "本机服务超时";
  if (!text) return "本机翻译失败";
  return text.length > 24 ? `${text.slice(0, 24)}…` : text;
}

export { translateOffline, checkService, localEndpoint, describeDestination, errorBrief };
