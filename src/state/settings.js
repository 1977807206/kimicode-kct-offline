import { resolveTarget } from "../model/language.js";

const SETTINGS_KEY = "local.kct-offline.settings";
const SETTINGS_EVENT = "local-kct-offline:settings";
const PROVIDERS = ["offline"];
const PROVIDER_LABELS = { offline: "本机轻量离线翻译" };
const DEFAULT_ENDPOINT = "http://127.0.0.1:17895/translate";
const DEFAULTS = {
  targetLanguage: "zh",
  provider: "offline",
  autoTranslate: true,
  endpoint: DEFAULT_ENDPOINT,
};

function translationSignature(settings) {
  const endpoint = String(settings.endpoint || DEFAULT_ENDPOINT).trim();
  return `offline\u0000${resolveTarget(settings)}\u0000${endpoint}`;
}
function messageOf(error) {
  const text = String(error?.message || error || "");
  return text.length > 200 ? text.slice(0, 200) + "…" : text;
}

export { SETTINGS_KEY, SETTINGS_EVENT, PROVIDERS, PROVIDER_LABELS, DEFAULT_ENDPOINT, DEFAULTS, translationSignature, messageOf };
