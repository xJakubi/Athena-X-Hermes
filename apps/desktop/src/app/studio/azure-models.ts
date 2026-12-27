import type { CustomEndpoint, CustomEndpointUpdate, CustomEndpointValidationResponse } from '@/types/hermes'

/** Azure serves its models through three different interfaces, so one resource becomes up to three endpoints. */
const FAMILIES = [
  { api_mode: 'anthropic_messages', id: 'azure-claude', match: /^claude/, name: 'Azure Claude' },
  // These only answer on the Responses API (hermes_cli/models_catalog_static.py keeps the same list).
  { api_mode: 'codex_responses', id: 'azure-responses', match: /^(codex|gpt-5|o1|o3|o4)/, name: 'Azure Responses' },
  { api_mode: 'chat_completions', id: 'azure', match: /^/, name: 'Azure' }
] as const

export type AzureFamily = (typeof FAMILIES)[number]

const AZURE_HOST = /^([a-z0-9-]+)\.(?:services\.ai|openai|cognitiveservices)\.azure\.com$/

export const isAzureEndpoint = ({ id }: Pick<CustomEndpoint, 'id'>) => FAMILIES.some(family => family.id === id)

export const splitNames = (value: string) => [...new Set(value.split(/[\s,]+/).filter(Boolean))]

/** Any address copied from the Azure portal names the resource; the paths are ours to add. */
export function azureBases(address: string): null | { claude: string; openai: string } {
  try {
    const url = new URL(/^https?:\/\//i.test(address.trim()) ? address.trim() : `https://${address.trim()}`)
    const resource = AZURE_HOST.exec(url.hostname.toLowerCase())?.[1]

    return url.protocol === 'https:' && resource
      ? {
          claude: `https://${resource}.services.ai.azure.com/anthropic`,
          openai: `https://${url.hostname.toLowerCase()}/openai/v1`
        }
      : null
  } catch {
    return null
  }
}

/** The endpoints to save for these deployments. A saved endpoint keeps its models and its key. */
export function planAzure(
  address: string,
  deployments: readonly string[],
  key: string,
  saved: readonly CustomEndpoint[]
): CustomEndpointUpdate[] {
  const bases = azureBases(address)

  if (!bases) {
    throw new Error('That is not an Azure address. It looks like https://your-resource.services.ai.azure.com')
  }

  const groups = new Map<AzureFamily, string[]>()

  for (const name of deployments) {
    const family = FAMILIES.find(item => item.match.test(name.toLowerCase()))!
    groups.set(family, [...(groups.get(family) ?? []), name])
  }

  return [...groups].map(([{ api_mode, id, name }, names]) => {
    const before = saved.find(endpoint => endpoint.id === id)

    if (!key && !before?.has_api_key) {
      throw new Error(`Paste the key once more: ${names[0]} is the first model of its kind here.`)
    }

    return {
      ...(key ? { api_key: key } : {}),
      api_mode,
      base_url: api_mode === 'anthropic_messages' ? bases.claude : bases.openai,
      // Azure lists every model it sells, not the ones deployed, so the picker shows only these.
      discover_models: false,
      id,
      make_default: false,
      model: before?.model || names[0]!,
      models: [...new Set([...(before?.models ?? []), ...names])],
      name
    }
  })
}

/**
 * Why these cannot be saved, or null. Azure answers 404 for a deployment it does not have, which the shared check
 * reads as a missing API; with the model list already answered, the name is what is wrong. Claude's address lists
 * no models to check against, so those names are first tried by a chat.
 */
export async function findProblem(
  plan: readonly CustomEndpointUpdate[],
  added: readonly string[],
  check: (update: CustomEndpointUpdate) => Promise<CustomEndpointValidationResponse>
): Promise<null | string> {
  for (const update of plan.filter(({ api_mode }) => api_mode !== 'anthropic_messages')) {
    for (const model of update.models?.filter(name => added.includes(name)) ?? []) {
      const result = await check({ ...update, model })

      if (!result.ok) {
        return result.models.length ? `Azure has no chat deployment named ${model}.` : result.message
      }
    }
  }

  return null
}
