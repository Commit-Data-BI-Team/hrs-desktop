import type { EngineId } from './contract'

// What the page and the app behind it both know about the engines. No key and no request here.

/** Every engine that is asked over the internet. */
export type Service = Exclude<EngineId, 'local'>
/** name: on the screen. to: who gets what is sent. key: the page on which a key is made. */
export const SERVICES: Record<Service, { name: string; to: string; key: string }> = {
  claude: { name: 'Claude', to: 'Anthropic', key: 'https://platform.claude.com/keys/api-keys' },
  chatgpt: { name: 'ChatGPT', to: 'OpenAI', key: '' },
  openai: { name: 'OpenAI', to: 'OpenAI', key: 'https://platform.openai.com/api-keys' },
  gemini: { name: 'Gemini', to: 'Google', key: 'https://aistudio.google.com/apikey' },
  grok: { name: 'Grok', to: 'xAI', key: 'https://console.x.ai/' },
  mistral: { name: 'Mistral', to: 'Mistral', key: 'https://console.mistral.ai/api-keys' },
  deepseek: { name: 'DeepSeek', to: 'DeepSeek', key: 'https://platform.deepseek.com/api_keys' },
  groq: { name: 'Groq', to: 'Groq', key: 'https://console.groq.com/keys' },
  openrouter: { name: 'OpenRouter', to: 'OpenRouter and the maker of the model', key: 'https://openrouter.ai/settings/keys' },
  azure: { name: 'Azure', to: 'Microsoft', key: 'https://portal.azure.com/' }
}
/** Where ChatGPT shows what is left of the plan, and where the sign-in with it begins. */
export const USAGE = 'https://chatgpt.com/settings/usage', AUTHORIZE = 'https://auth.openai.com/api/accounts/authorize'
/** The pages that a link of the row "AI" opens in the browser, and no others. */
export const opens = (address: string) => address === USAGE || address.startsWith(AUTHORIZE + '?') || Object.values(SERVICES).some(({ key }) => key && key === address)

/** The resource and the deployment in an address of Azure, as the portal shows it: "https://acme.openai.azure.com/openai/deployments/reader/…". Only these two kinds of hosts. */
export function azureOf(address: string) {
  const host = /^(?:https:\/\/)?([a-z0-9][a-z0-9-]*\.(?:openai|services\.ai)\.azure\.com)(?:[:/?#]|$)/i.exec(address.trim())?.[1].toLowerCase() ?? ''
  return { host, deployment: host && (/\/deployments\/([\w.-]{1,64})/.exec(address)?.[1] ?? '') }
}

/** The longest call: characters of the facts and of one turn, and the number of turns. */
export const LONGEST = { facts: 200_000, text: 100_000, turns: 60 }
