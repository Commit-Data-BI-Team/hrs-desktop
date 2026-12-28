import { isTemporary, readSecret, writeSecret } from '../utils/secretVault'
import { settingsStore } from '../utils/settingsFile'

export type SlackChannelMapping = {
  customerName: string
  channelId: string
  channelName: string
  updatedAt: string
}

type Schema = {
  botToken?: string
  mappings?: Record<string, SlackChannelMapping>
}

const store = settingsStore<Schema>('slack-config', 'connection to Slack')

const KEYTAR_SERVICE = 'hrs-desktop-slack'
const KEYTAR_ACCOUNT = 'bot-token'
function nowIso() {
  return new Date().toISOString()
}

async function getStoredBotToken() {
  const legacy = store.get('botToken')
  const value = await readSecret(KEYTAR_SERVICE, KEYTAR_ACCOUNT, legacy)
  if (legacy && value && !isTemporary(KEYTAR_SERVICE, KEYTAR_ACCOUNT)) store.delete('botToken')
  return value
}

async function setStoredBotToken(value: string) {
  await writeSecret(KEYTAR_SERVICE, KEYTAR_ACCOUNT, value.trim())
  store.delete('botToken')
}

async function clearStoredBotToken() {
  await writeSecret(KEYTAR_SERVICE, KEYTAR_ACCOUNT, null)
  store.delete('botToken')
}

export async function getSlackBotToken() {
  return getStoredBotToken()
}

export async function setSlackBotToken(token: string) {
  await setStoredBotToken(token)
  return getSlackConfigStatus()
}

export async function clearSlackConfig() {
  await clearStoredBotToken()
  return getSlackConfigStatus()
}

export function getSlackChannelMappings(): Record<string, SlackChannelMapping> {
  return store.get('mappings') ?? {}
}

export function setSlackChannelMapping(
  customerName: string,
  channelId: string,
  channelName: string
) {
  const customer = customerName.trim()
  const mappings = getSlackChannelMappings()
  mappings[customer] = {
    customerName: customer,
    channelId: channelId.trim(),
    channelName: channelName.trim(),
    updatedAt: nowIso()
  }
  store.set('mappings', mappings)
  return mappings[customer]
}

export function removeSlackChannelMapping(customerName: string) {
  const customer = customerName.trim()
  const mappings = getSlackChannelMappings()
  delete mappings[customer]
  store.set('mappings', mappings)
  return mappings
}

export async function getSlackConfigStatus() {
  const token = await getStoredBotToken()
  return {
    configured: Boolean(token),
    hasToken: Boolean(token),
    mappings: getSlackChannelMappings()
  }
}
