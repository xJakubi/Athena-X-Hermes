/** The places that stand for agents: each has a subject, a colour and an outline of its own, so nobody has to read a name
 *  to know whose chat it is. */
const pictures = import.meta.glob<string>('../assets/agent-places/*.webp', { eager: true, import: 'default' })

export interface AgentPlace {
  /** `#rrggbb`, the light of the picture; the card's edge takes it. */
  color: string
  id: string
  name: string
  picture: string
}

const place = (id: string, name: string, color: string): AgentPlace => ({
  color,
  id,
  name,
  picture: pictures[`../assets/agent-places/${id}.webp`] ?? ''
})

/** Only ever add at the end: a picked place is saved as its position in this list. */
export const AGENT_PLACES: readonly AgentPlace[] = [
  place('moon', 'Moon', '#dfe7f7'),
  place('sword', 'Sword', '#a660ff'),
  place('gate', 'Gate', '#1fd3d0'),
  place('pine', 'Pine', '#3acb60'),
  place('palm', 'Palm', '#ffd326'),
  place('tower', 'Tower', '#ff8c30'),
  place('doorway', 'Doorway', '#ff404c'),
  place('corridor', 'Corridor', '#4584ff'),
  place('mountain', 'Mountain', '#ff4fa8'),
  place('planet', 'Planet', '#e8b464'),
  place('lighthouse', 'Lighthouse', '#8fe6b4'),
  place('waterfall', 'Waterfall', '#bee843'),
  place('arch', 'Arch', '#ff8fae'),
  place('iceberg', 'Iceberg', '#9fdfea')
]

/** The place an agent gets if nobody has it yet. */
const WISHES: Readonly<Record<string, string>> = { default: 'moon', hermes: 'moon' }

/** For everybody else, in this order. */
const SPARE = AGENT_PLACES.map(entry => entry.id).filter(id => id !== 'moon')

/** Picked places share the number space of the old artwork (0 to 255), far enough above it that a Hermes without places
 *  reads the number as "nothing picked". */
const FIRST_INDEX = 500

export const isPlaceIndex = (index: number | undefined): index is number =>
  index !== undefined && Number.isInteger(index) && index >= FIRST_INDEX && index < FIRST_INDEX + AGENT_PLACES.length

export const placeIndex = (id: string): number => FIRST_INDEX + AGENT_PLACES.findIndex(entry => entry.id === id)

export const placeAt = (index: number | undefined): AgentPlace | undefined =>
  isPlaceIndex(index) ? AGENT_PLACES[index - FIRST_INDEX] : undefined

/** What this agent would get now: its wish, else the first free one, else the one the fewest agents have. */
export function freePlace(key: string, taken: readonly string[]): string {
  const wish = WISHES[key]

  if (wish && !taken.includes(wish)) {
    return wish
  }

  const count = (id: string) => taken.filter(other => other === id).length

  return SPARE.reduce((best, id) => (count(id) < count(best) ? id : best))
}

export const isPlace = (id: string): boolean => AGENT_PLACES.some(entry => entry.id === id)

export const placeById = (id: string): AgentPlace => AGENT_PLACES.find(entry => entry.id === id) ?? AGENT_PLACES[0]!
