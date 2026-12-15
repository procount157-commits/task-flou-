// Stripe Payment Links (dashboard.stripe.com → Payment links). Empty until the owner creates them.
export const STRIPE_LINKS = { monthly: '', yearly: '' };
export const PRICES = { monthly: 19, yearly: 190 };

export const APK_URL = 'https://github.com/procount157-commits/task-flou-/releases/download/latest/hayati.apk';

export const INVITE_LINK = 'hayati://join';

// Keys come from EXPO_PUBLIC_* variables at build time (.env.local on this machine, repository secrets in CI),
// so they are never written into the source. Both can be replaced from the Settings screen.
export const AI_DEFAULTS = {
  baseUrl: 'https://api.groq.com/openai/v1',
  apiKey: process.env.EXPO_PUBLIC_GROQ_KEY ?? '',
  model: 'openai/gpt-oss-120b',
  sttModel: 'whisper-large-v3',
  // tried when the first service fails or is rate limited
  fallbackUrl: 'https://openrouter.ai/api/v1',
  fallbackKey: process.env.EXPO_PUBLIC_OPENROUTER_KEY ?? '',
  fallbackModel: 'google/gemma-4-31b-it:free',
  // Claude (Anthropic API). Empty until the owner pastes a key from console.anthropic.com in Settings;
  // when set, every AI feature asks Claude first and the services above become the fallback.
  claudeKey: '',
  claudeModel: 'claude-opus-5-5',
  // The local bridge (server/claude-local.mjs) on this Mac: answers with the Claude Code CLI, so it is
  // billed to the Claude subscription's usage, not to an API key. Tried before everything else when it answers.
  localUrl: 'http://127.0.0.1:4317',
  localToken: '',
  localModel: 'sonnet',
};
