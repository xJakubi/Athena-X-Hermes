import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { triggerHaptic } from '@/lib/haptics'

import type { AskLive } from './ask-offer'

interface AskControlProps {
  live: AskLive
  name: string
  onChange: () => void
}

/** The real control of a setting, in the size of a card. */
export function AskControl({ live, name, onChange }: AskControlProps) {
  if (live.kind === 'switch') {
    return (
      <Switch
        aria-label={name}
        checked={live.on}
        disabled={live.disabled}
        onCheckedChange={on => {
          triggerHaptic('selection')
          live.set(on)
          onChange()
        }}
      />
    )
  }

  if (live.kind === 'range') {
    return (
      <span className="ask-range">
        <Slider
          aria-label={name}
          aria-valuetext={live.say(live.value)}
          className="ask-slider"
          disabled={live.disabled}
          max={live.max}
          min={live.min}
          onChange={event => {
            triggerHaptic('selection')
            live.set(Number(event.target.value))
            onChange()
          }}
          step={live.step}
          value={live.value}
        />
        <output className="ask-value">{live.say(live.value)}</output>
      </span>
    )
  }

  if (live.kind === 'choice') {
    return (
      <Select
        onValueChange={id => {
          triggerHaptic('selection')
          live.set(id)
          onChange()
        }}
        value={live.value}
      >
        <SelectTrigger aria-label={name} className="ask-select">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {live.options.map(({ id, label }) => (
            <SelectItem key={id} value={id}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    )
  }

  return <output className="ask-fact">{live.text}</output>
}
