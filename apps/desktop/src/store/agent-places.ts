import { type AgentPlace, freePlace, isPlace, placeById } from '@/lib/agent-places'
import { Codecs, persistentAtom } from '@/lib/persisted'

/** Which place each agent was given, by its appearance key. Written down once, so an agent never changes its picture
 *  because another one came or went. What the user picks himself is stored with the agent's other looks. */
export const $agentPlaces = persistentAtom<Record<string, string>>(
  'hermes.studio.agentPlaces.v1',
  {},
  Codecs.stringRecord
)

export function givenPlace(key: string, given: Readonly<Record<string, string>>): AgentPlace {
  const own = given[key]

  return placeById(own && isPlace(own) ? own : freePlace(key, Object.values(given)))
}

/** Gives every agent that has none a place no other agent has, as long as there are any. */
export function givePlaces(keys: readonly string[], picked: readonly string[] = []): void {
  const given = { ...$agentPlaces.get() }
  const fresh = keys.filter(key => !given[key] || !isPlace(given[key]))

  if (!fresh.length) {
    return
  }

  for (const key of fresh) {
    given[key] = freePlace(key, [...Object.values(given), ...picked])
  }

  $agentPlaces.set(given)
}

/** A renamed agent keeps its place; a deleted one gives it back. */
export function movePlace(from: string, to?: string): void {
  const { [from]: own, ...rest } = $agentPlaces.get()

  if (own) {
    $agentPlaces.set(to === undefined ? rest : { ...rest, [to]: own })
  }
}
