import { useLayoutEffect, useRef, useState } from 'react'
import { constrain, fitScale, initialView, magnify, maxZoom, reframe, type Point, type Size, type View } from './layout'

const center = { x: 0, y: 0 }

function midpoint(a: Point, b: Point) {
  return {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2}
}

function distance(a: Point, b: Point) {
  return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
}

export function useViewer(active: string | null, {width, height}: Size) {
  const plane = useRef<HTMLDivElement>(null)
  const surface = useRef<HTMLDivElement>(null)
  const percent = useRef<HTMLButtonElement>(null)
  const view = useRef(initialView)
  const [pan, setPan] = useState(false)
  const apply = useRef<((next: View) => void) | null>(null)

  function zoom(factor: number) {
    apply.current?.(magnify(view.current, view.current.zoom * factor, center))
    setPan(view.current.zoom > 1)
  }

  function rotate() {
    if (!plane.current) return
    const room = plane.current.getBoundingClientRect()
    apply.current?.(reframe(view.current, {width, height}, room, room, true))
  }

  function move(x: number, y: number) {
    apply.current?.({...view.current, x: view.current.x + x, y: view.current.y + y})
  }

  useLayoutEffect(() => {
    const stage = plane.current
    const scene = surface.current
    if (!stage || !scene || active === null) {
      view.current = initialView
      return
    }

    const target = { width, height }
    let room = stage.getBoundingClientRect()
    let animation = 0

    function paint() {
      animation = 0
      const {x, y, turns, zoom} = view.current
      const scale = fitScale(room, target, turns) * zoom
      scene!.style.transform = `translate3d(${x}px,${y}px,0) rotate(${turns * 90}deg) scale(${scale})`
      if (percent.current) percent.current.textContent = zoom === 1 ? 'Fit' : Math.round(zoom * 100) + '%'
    }
    function update(next: View) {
      view.current = constrain(next, room, target)
      if (!animation) animation = requestAnimationFrame(paint)
    }
    apply.current = update
    view.current = constrain(view.current, room, target)
    paint()

    const points = new Map<number, Point>()
    let start = center
    let moved = false

    const resize = new ResizeObserver(() => {
      const next = stage.getBoundingClientRect()
      if (next.width && next.height) {
        const adjusted = reframe(view.current, target, room, next)
        room = next
        update(adjusted)
      }
    })
    resize.observe(stage)

    const local = (event: MouseEvent) => ({
      x: event.clientX - room.left - room.width / 2,
      y: event.clientY - room.top - room.height / 2,
    })
    function down(event: PointerEvent) {
      if (event.button !== 0 || points.size >= 2 || (event.target as Element).closest('video,button')) return
      start = local(event)
      points.set(event.pointerId, start)
      moved = points.size > 1
      stage!.setPointerCapture(event.pointerId)
    }
    function drag(event: PointerEvent) {
      const previous = points.get(event.pointerId)
      if (!previous) return
      const point = local(event)
      if (!moved && distance(start, point) < 4) return
      moved = true
      const other = [...points.values()].find(position => position !== previous)
      const current = view.current
      if (other) {
        const zoom = current.zoom * distance(point, other) / distance(previous, other)
        update(magnify(current, zoom, midpoint(previous, other), midpoint(point, other)))
      } else {
        update({...current, x: current.x + point.x - previous.x, y: current.y + point.y - previous.y})
      }
      points.set(event.pointerId, point)
    }
    function end(event: PointerEvent) {
      if (!points.delete(event.pointerId)) return
      if (event.type === 'pointerup' && !moved && distance(local(event), start) < 4) {
        const current = view.current
        update(magnify(current, current.zoom > 1 ? 1 : 2, start))
      }
    }
    function wheel(event: WheelEvent) {
      event.preventDefault()
      const current = view.current
      if (!event.ctrlKey && current.zoom > 1 && (Math.abs(event.deltaY) < 45 || event.deltaX)) {
        update({...current, x: current.x - event.deltaX, y: current.y - event.deltaY})
      } else {
        const delta = event.deltaY * (event.deltaMode ? 16 : 1)
        update(magnify(current, current.zoom * Math.exp(-delta * (event.ctrlKey ? 0.012 : 0.003)), local(event)))
      }
    }

    stage.addEventListener('pointerdown', down)
    stage.addEventListener('pointermove', drag)
    stage.addEventListener('pointerup', end)
    stage.addEventListener('pointercancel', end)
    stage.addEventListener('lostpointercapture', end)
    stage.addEventListener('wheel', wheel, {passive: false})
    return () => {
      apply.current = null
      cancelAnimationFrame(animation)
      resize.disconnect()
      stage.removeEventListener('pointerdown', down)
      stage.removeEventListener('pointermove', drag)
      stage.removeEventListener('pointerup', end)
      stage.removeEventListener('pointercancel', end)
      stage.removeEventListener('lostpointercapture', end)
      stage.removeEventListener('wheel', wheel)
      scene.style.removeProperty('transform')
    }
  }, [active, width, height])

  return {plane, surface, percent, pan, setPan, rotate, zoom, move, fit: () => zoom(1 / maxZoom)}
}
