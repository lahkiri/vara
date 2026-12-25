/**
 * Built-in provider presets: a name, the wire protocol, the endpoint and the
 * conventional env var — so adding one is "paste your key", nothing else.
 * Model lists are fetched from the provider itself; `suggestedModels` only
 * seeds a usable default before the first fetch.
 */
export interface ProviderPreset {
  name: string
  label: string
  type: 'openai' | 'anthropic'
  baseUrl: string
  apiKeyEnv: string
  keyless?: boolean
  flavor?: 'ollama'
  /** Used with an account instead of a key; for OpenRouter that is a second way beside the key. */
  signIn?: 'chatgpt' | 'openrouter'
  suggestedModels: string[]
  /** Where to get a key / what to run. */
  note: string
}

export const PRESETS: ProviderPreset[] = [
  { name: 'openai', label: 'OpenAI', type: 'openai', baseUrl: 'https://api.openai.com/v1', apiKeyEnv: 'OPENAI_API_KEY', suggestedModels: ['gpt-6.2-sol', 'gpt-6.3-astra', 'gpt-6-luna'], note: 'platform.openai.com/api-keys' },
  { name: 'anthropic', label: 'Anthropic', type: 'anthropic', baseUrl: 'https://api.anthropic.com', apiKeyEnv: 'ANTHROPIC_API_KEY', suggestedModels: ['claude-sonnet-5-5', 'claude-haiku-5-5'], note: 'console.anthropic.com/settings/keys' },
  // Its list has hundreds of models in no useful order. Without a choice the first one was taken, often the dearest:
  // the free router costs nothing until the person picks a model.
  { name: 'openrouter', label: 'OpenRouter', type: 'openai', baseUrl: 'https://openrouter.ai/api/v1', apiKeyEnv: 'OPENROUTER_API_KEY', signIn: 'openrouter', suggestedModels: ['openrouter/free'], note: 'openrouter.ai/keys — hundreds of models, one key' },
  { name: 'deepseek', label: 'DeepSeek', type: 'openai', baseUrl: 'https://api.deepseek.com/v1', apiKeyEnv: 'DEEPSEEK_API_KEY', suggestedModels: ['deepseek-chat', 'deepseek-reasoner'], note: 'platform.deepseek.com/api_keys' },
  { name: 'groq', label: 'Groq', type: 'openai', baseUrl: 'https://api.groq.com/openai/v1', apiKeyEnv: 'GROQ_API_KEY', suggestedModels: ['llama-3.3-70b-versatile'], note: 'console.groq.com/keys' },
  { name: 'gemini', label: 'Google Gemini', type: 'openai', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', apiKeyEnv: 'GEMINI_API_KEY', suggestedModels: ['gemini-2.5-flash', 'gemini-2.5-pro'], note: 'aistudio.google.com/apikey' },
  { name: 'mistral', label: 'Mistral', type: 'openai', baseUrl: 'https://api.mistral.ai/v1', apiKeyEnv: 'MISTRAL_API_KEY', suggestedModels: ['mistral-large-latest'], note: 'console.mistral.ai/api-keys' },
  { name: 'xai', label: 'xAI', type: 'openai', baseUrl: 'https://api.x.ai/v1', apiKeyEnv: 'XAI_API_KEY', suggestedModels: [], note: 'console.x.ai' },
  { name: 'together', label: 'Together AI', type: 'openai', baseUrl: 'https://api.together.xyz/v1', apiKeyEnv: 'TOGETHER_API_KEY', suggestedModels: [], note: 'api.together.ai/settings/api-keys' },
  { name: 'chatgpt', label: 'ChatGPT plan', type: 'openai', baseUrl: 'chatgpt://plan', apiKeyEnv: '', signIn: 'chatgpt', suggestedModels: [], note: 'your Plus or Pro plan, no key' },
  { name: 'opencode', label: 'OpenCode', type: 'openai', baseUrl: 'opencode://local', apiKeyEnv: '', keyless: true, suggestedModels: [], note: 'the models of your OpenCode' },
  { name: 'ollama', label: 'Ollama (local)', type: 'openai', baseUrl: 'http://localhost:11434/v1', apiKeyEnv: '', keyless: true, flavor: 'ollama', suggestedModels: [], note: 'no key, runs on this computer' },
  { name: 'lmstudio', label: 'LM Studio (local)', type: 'openai', baseUrl: 'http://localhost:1234/v1', apiKeyEnv: '', keyless: true, suggestedModels: [], note: 'no key, runs on this computer' },
]

export function findPreset(name: string): ProviderPreset | undefined {
  return PRESETS.find((p) => p.name === name)
}
