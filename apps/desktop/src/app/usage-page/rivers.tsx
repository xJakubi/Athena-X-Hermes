import { type CSSProperties, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { MetalSurface } from '../metal/metal-surface'

import { type Column, layoutRiver, nodeAt, type RiverNode } from './river-layout'
import { createRiverMotion } from './river-motion'
import type { Flow } from './usage'

const HEIGHT = 460
const PAD = 20
const COLUMNS: readonly [Column, string][] = [
  [0, 'Programs'],
  [1, 'Models'],
  [2, 'Projects']
]

function useWidth() {
  const host = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)

  useLayoutEffect(() => {
    const element = host.current

    if (!element) {
      return
    }

    const read = () => setWidth(element.clientWidth)
    read()
    const sizes = new ResizeObserver(read)
    sizes.observe(element)

    return () => sizes.disconnect()
  }, [])

  return { host, width }
}

function Name({
  format,
  hot,
  names,
  node,
  room
}: {
  format: (usd: number) => string
  hot: boolean
  names: Map<string, HTMLElement>
  node: RiverNode
  room: number
}) {
  return (
    <li
      data-column={node.column}
      data-hot={hot || undefined}
      data-thin={node.thin || undefined}
      ref={element => {
        if (element) {
          names.set(node.id, element)
        }

        return () => void names.delete(node.id)
      }}
      style={{ '--x': `${node.x}px`, '--y': `${node.y}px`, maxWidth: room } as CSSProperties}
      title={`${node.name}, ${format(node.usd)}`}
    >
      <span>{node.name}</span> <small>{format(node.usd)}</small>
    </li>
  )
}

/** Money on its way from program through model to project, every strand as thick as what went through it. */
export function Rivers({ flows, format }: { flows: readonly Flow[]; format: (usd: number) => string }) {
  const { host, width } = useWidth()
  const [motion] = useState(createRiverMotion)
  const [names] = useState(() => new Map<string, HTMLElement>())
  const [hot, setHot] = useState<null | string>(null)
  const [arrived, setArrived] = useState(false)
  const river = useMemo(() => (width ? layoutRiver(flows, width, HEIGHT) : null), [flows, width])
  // The node may have gone with the last period.
  const lit = river?.nodes.some(node => node.id === hot) ? hot : null

  return (
    <div
      className="usage-river"
      data-arriving={arrived ? undefined : ''}
      onAnimationEnd={event => {
        if (event.target instanceof HTMLElement && event.target.dataset.column === '2') {
          setArrived(true)
        }
      }}
      onPointerLeave={() => setHot(null)}
      onPointerMove={event => {
        const box = event.currentTarget.getBoundingClientRect()
        setHot(river && nodeAt(river, event.clientX - box.left, event.clientY - box.top))
      }}
      ref={host}
      style={{ height: HEIGHT }}
    >
      {river && <MetalSurface pad={PAD} painter={paint => motion.paint(paint, river, lit, names)} />}
      {river &&
        COLUMNS.map(([column, label]) => (
          <ul aria-label={label} key={column}>
            {river.nodes
              .filter(node => node.column === column)
              .map(node => (
                <Name
                  format={format}
                  hot={node.id === lit}
                  key={node.id}
                  names={names}
                  node={node}
                  room={river.room[column]}
                />
              ))}
          </ul>
        ))}
      <div className="sr-only">
        <table>
          <caption>What each program spent, by model and project</caption>
          <thead>
            <tr>
              <th scope="col">Program</th>
              <th scope="col">Model</th>
              <th scope="col">Project</th>
              <th scope="col">Worth</th>
            </tr>
          </thead>
          <tbody>
            {flows.map(flow => (
              <tr key={JSON.stringify([flow.program, flow.model, flow.project])}>
                <td>{flow.program}</td>
                <td>{flow.model}</td>
                <td>{flow.project}</td>
                <td>{format(flow.usd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
