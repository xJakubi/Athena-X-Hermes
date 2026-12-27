import { beforeEach, describe, expect, it } from 'vitest'

import { AGENT_PLACES, freePlace, isPlaceIndex, placeAt, placeIndex } from '@/lib/agent-places'

import { $agentPlaces, givenPlace, givePlaces } from './agent-places'

const TEAM = ['default', 'writer', 'tester', 'planner', 'cook', 'driver', 'painter', 'gardener']

beforeEach(() => $agentPlaces.set({}))

describe('places for agents', () => {
  it('has a picture, a colour and a number of its own for each', () => {
    expect(new Set(AGENT_PLACES.map(place => place.color)).size).toBe(AGENT_PLACES.length)

    for (const place of AGENT_PLACES) {
      expect(place.picture).toContain(place.id)
      expect(place.color).toMatch(/^#[\da-f]{6}$/)
      expect(placeAt(placeIndex(place.id))).toBe(place)
    }

    expect([0, 30, 255, 256, 499].some(isPlaceIndex)).toBe(false)
  })

  it('gives no two agents the same one while there are enough', () => {
    const more = ['remote:default', 'pilot', 'doctor', 'singer', 'baker', 'sailor']

    givePlaces([...TEAM, ...more])
    expect(TEAM.map(key => $agentPlaces.get()[key])).toEqual([
      'moon',
      'sword',
      'gate',
      'pine',
      'palm',
      'tower',
      'doorway',
      'corridor'
    ])
    expect(new Set(Object.values($agentPlaces.get())).size).toBe(AGENT_PLACES.length)

    givePlaces(['one-too-many'])
    expect(givenPlace('one-too-many', $agentPlaces.get()).id).toBe('sword')
  })

  it('never changes one that was given, and leaves out what the user picked for another agent', () => {
    givePlaces(['writer'])
    const before = $agentPlaces.get()
    givePlaces(['writer'])
    expect($agentPlaces.get()).toBe(before)

    givePlaces(['tester'], ['moon'])
    expect($agentPlaces.get()).toEqual({ tester: 'gate', writer: 'sword' })
  })

  it('shows an agent that is still being made the place it will get', () => {
    givePlaces(TEAM)
    const shown = givenPlace('brand-new', $agentPlaces.get()).id
    givePlaces([...TEAM, 'brand-new'])
    expect($agentPlaces.get()['brand-new']).toBe(shown)
    expect(freePlace('default', ['moon'])).not.toBe('moon')
  })
})
