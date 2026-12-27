import './answer-rain.css'

import { useEffect, useRef } from 'react'

import { useAnimationsDisabled } from '@/app/chat/composer/portal/portal-placeholder'

import { rainAnswer } from './rain-answer'

/** Lies over an answer while it is written: its letters fall in as signs. Goes in the answer's own positioned box. */
export function AnswerRain({ running }: { running: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const still = useAnimationsDisabled()

  useEffect(() => {
    const surface = canvas.current
    const answer = surface?.parentElement

    if (running && !still && surface && answer && typeof Highlight !== 'undefined') {
      return rainAnswer(answer, surface)
    }
  }, [running, still])

  return running && !still ? <canvas aria-hidden className="answer-rain" ref={canvas} /> : null
}
