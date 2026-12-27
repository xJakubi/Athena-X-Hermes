import { describe, expect, it } from 'vitest'

import type { CustomEndpoint } from '@/types/hermes'

import { azureBases, findProblem, planAzure, splitNames } from './azure-models'

const ADDRESS = 'https://mine.services.ai.azure.com'

const saved = (id: string, models: string[]): CustomEndpoint => ({
  base_url: `${ADDRESS}/openai/v1`,
  discover_models: false,
  has_api_key: true,
  id,
  model: models[0]!,
  models,
  name: id
})

describe('azure models', () => {
  it('reads the resource from any address the portal shows', () => {
    const openai = `${ADDRESS}/openai/v1`

    for (const address of [
      ADDRESS,
      `${ADDRESS}/`,
      openai,
      `${ADDRESS}/api/projects/one`,
      'mine.services.ai.azure.com'
    ]) {
      expect(azureBases(address)?.openai).toBe(openai)
    }

    expect(azureBases('https://mine.openai.azure.com/')).toEqual({
      claude: `${ADDRESS}/anthropic`,
      openai: 'https://mine.openai.azure.com/openai/v1'
    })
  })

  it('refuses addresses that would send the key somewhere else', () => {
    for (const address of ['', 'http://mine.openai.azure.com', 'https://azure.com.evil.dev', 'https://openai.com/v1']) {
      expect(azureBases(address)).toBeNull()
    }
  })

  it('sorts deployments by the interface that answers for them', () => {
    const plan = planAzure(ADDRESS, ['gpt-5.2', 'DeepSeek-V4', 'claude-opus-5', 'o4-mini', 'gpt-4.1'], 'k', [])

    expect(plan.map(({ api_mode, base_url, models }) => [api_mode, base_url, models])).toEqual([
      ['codex_responses', `${ADDRESS}/openai/v1`, ['gpt-5.2', 'o4-mini']],
      ['chat_completions', `${ADDRESS}/openai/v1`, ['DeepSeek-V4', 'gpt-4.1']],
      ['anthropic_messages', `${ADDRESS}/anthropic`, ['claude-opus-5']]
    ])
  })

  it('adds to what is saved without asking for the key again, and never changes the main model', () => {
    const [update] = planAzure(ADDRESS, ['gpt-5.3'], '', [saved('azure-responses', ['gpt-5.2'])])

    expect(update).toMatchObject({ make_default: false, model: 'gpt-5.2', models: ['gpt-5.2', 'gpt-5.3'] })
    expect(update).not.toHaveProperty('api_key')
    expect(() => planAzure(ADDRESS, ['claude-opus-5'], '', [saved('azure', ['gpt-4.1'])])).toThrow(/key once more/)
  })

  it('names the deployment Azure does not have, and passes other refusals on', async () => {
    const plan = planAzure(ADDRESS, ['gpt-4.1', 'gpt-4.2', 'claude-opus-5'], 'k', [])
    const answer = (missing: string, models: string[]) => async (update: { model: string }) =>
      update.model === missing
        ? { message: 'The endpoint rejected the API key.', models, ok: false, reachable: true }
        : { message: '', models: ['any'], ok: true, reachable: true }

    expect(await findProblem(plan, ['gpt-4.1', 'gpt-4.2'], answer('gpt-4.2', ['any']))).toMatch(/named gpt-4\.2/)
    expect(await findProblem(plan, ['gpt-4.1'], answer('gpt-4.1', []))).toBe('The endpoint rejected the API key.')
    expect(await findProblem(plan, ['gpt-4.1', 'claude-opus-5'], answer('none', []))).toBeNull()
  })

  it('takes names separated any way they were pasted', () => {
    expect(splitNames(' gpt-5.2, gpt-4.1\ngpt-5.2 ')).toEqual(['gpt-5.2', 'gpt-4.1'])
  })
})
