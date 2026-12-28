import { isTemporary, readSecret, writeSecret } from '../utils/secretVault'
import { settingsStore } from '../utils/settingsFile'

type Schema = {
  model?: string
  apiKey?: string
}

const store = settingsStore<Schema>('agenda-ai-config', 'agenda')

const KEYTAR_SERVICE = 'hrs-desktop-agenda-ai'
const KEYTAR_ACCOUNT = 'openai-api-key'
const DEFAULT_MODEL = 'gpt-4o-mini'
async function getStoredApiKey() {
  const legacy = store.get('apiKey')
  const value = await readSecret(KEYTAR_SERVICE, KEYTAR_ACCOUNT, legacy)
  if (legacy && value && !isTemporary(KEYTAR_SERVICE, KEYTAR_ACCOUNT)) store.delete('apiKey')
  return value
}

async function setStoredApiKey(value: string) {
  await writeSecret(KEYTAR_SERVICE, KEYTAR_ACCOUNT, value.trim())
  store.delete('apiKey')
}

async function clearStoredApiKey() {
  await writeSecret(KEYTAR_SERVICE, KEYTAR_ACCOUNT, null)
  store.delete('apiKey')
}

export async function getAgendaAiConfig() {
  const apiKey = await getStoredApiKey()
  return {
    apiKey,
    model: store.get('model') ?? DEFAULT_MODEL
  }
}

export async function setAgendaAiConfig(apiKey: string | null, model: string | null) {
  if (apiKey !== null) {
    if (apiKey.trim()) {
      await setStoredApiKey(apiKey)
    } else {
      await clearStoredApiKey()
    }
  }
  if (model !== null) {
    const trimmedModel = model.trim()
    if (trimmedModel) {
      store.set('model', trimmedModel)
    } else {
      store.delete('model')
    }
  }
  return getAgendaAiConfig()
}

export async function clearAgendaAiConfig() {
  await clearStoredApiKey()
  store.delete('model')
}
