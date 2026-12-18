import { useEffect, useState } from 'react'

export interface AddressColumns {
  /** Wired or linked; the first to go. */
  source: boolean
  circuit: boolean
  /** Name beside the connected symbols; without it the symbols keep it as tooltip. */
  loadName: boolean
  shortDirection: boolean
}

export function getAddressColumns(width: number): AddressColumns {
  return { source: width >= 860, circuit: width >= 740, loadName: width >= 620, shortDirection: width < 520 }
}

/** What the address list has room for, from the width of its pane. */
export function useAddressColumns(containerRef: React.RefObject<HTMLDivElement | null>): AddressColumns {
  const [columns, setColumns] = useState(() => getAddressColumns(Number.POSITIVE_INFINITY))
  useEffect(() => {
    const container = containerRef.current
    if (!container || typeof ResizeObserver === 'undefined') return
    const measure = () => {
      const next = getAddressColumns(container.clientWidth || Number.POSITIVE_INFINITY)
      setColumns((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(container)
    return () => observer.disconnect()
  }, [containerRef])
  return columns
}
