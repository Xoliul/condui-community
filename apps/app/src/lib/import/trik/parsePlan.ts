import type { Installation, Panel, ProtectionDevice, ResidualCurrentType } from '@/types/schema'
import type {
  TrikFigure,
  TrikPlanNode,
  TrikVectorLine,
  TrikVectorRect,
} from '@/lib/import/trik/shared'
import {
  parseBooleanJaNee,
  parseNumber,
  parsePoint,
  TRIK_NOTA_DEFAULT_FONT_SIZE_PX,
  TRIK_ONE_WIRE_NOTA_FONT_SIZE_PX,
} from '@/lib/import/trik/shared'
import { parseTrikNetSystem, parseTrikStroomtype } from '@/lib/import/trik/trikSupplyVoltage'
import { findTrikSupplySpineStart, nextTrikSupplySpineElement } from '@/lib/import/trik/supplySpine'
import {
  classifyProtectionType,
  isTrikProtectionElement,
  parseBreakingCapacityKa,
  parsePolesConfig,
  parseResidualCurrentType,
  polesFromConfig,
} from '@/lib/import/trik/parse'
export type TrikPlanNodesByFloor = Map<string, Map<string, TrikPlanNode[]>>

export type TrikGrondplanPageImport = {
  trikPageId?: string
  pageTitle?: string
  pageElement: Element
  planNodes: Map<string, TrikPlanNode[]>
}

export function parseTrikPlanNodes(scope: Element): Map<string, TrikPlanNode[]> {
  const map = new Map<string, TrikPlanNode[]>()
  for (const node of Array.from(scope.querySelectorAll('GrondplanNodes > GrondplanNode'))) {
    const id = node.querySelector(':scope > NodeId')?.textContent?.trim()
    const position = node.querySelector(':scope > Position')
    const rotationText = node.querySelector(':scope > Rotation')?.textContent?.trim()
    const x = parseNumber(position?.getAttribute('X'))
    const y = parseNumber(position?.getAttribute('Y'))
    const rotationRad = parseNumber(rotationText) ?? 0
    if (!id || x == null || y == null) continue
    const list = map.get(id) ?? []
    list.push({ id, x, y, rotationRad })
    map.set(id, list)
  }
  return map
}

export function parseTrikGrondplanPages(doc: Document): TrikGrondplanPageImport[] {
  const pageElements = Array.from(doc.querySelectorAll('Grondplan > Pages > GrondplanPage'))
  if (pageElements.length === 0) {
    return [{
      pageElement: doc.documentElement,
      planNodes: parseTrikPlanNodes(doc.documentElement),
    }]
  }
  return pageElements.map((pageElement) => ({
    trikPageId: pageElement.getAttribute('Id')?.trim() || undefined,
    pageTitle: parseTrikGrondplanPageTitle(pageElement),
    pageElement,
    planNodes: parseTrikPlanNodes(pageElement),
  }))
}

export function parseTrikGrondplanPageTitle(pageElement: Element): string | undefined {
  const raw = (pageElement.getAttribute('Titel') ?? pageElement.getAttribute('Naam') ?? '').trim()
  return raw || undefined
}

export function formatTrikGrondplanFloorName(pageIndex: number): string {
  return `Pagina ${pageIndex + 1}`
}

export function collectTrikSitplanNoteTextsOnPage(
  planNodes: Map<string, TrikPlanNode[]>,
  pendingNotes: PendingTrikSitplanNote[],
): string[] {
  const texts: string[] = []
  const seen = new Set<string>()
  for (const note of pendingNotes) {
    if (!planNodes.has(note.nodeId)) continue
    const text = note.text.trim()
    if (!text) continue
    const key = text.toLocaleLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    texts.push(text)
  }
  return texts
}

/** When a page has exactly one placed sitplan label, treat it as the floor name (e.g. Zolder, Tuin). */
export function inferTrikFloorNameFromSitplanLabels(
  planNodes: Map<string, TrikPlanNode[]>,
  pendingNotes: PendingTrikSitplanNote[],
): string | undefined {
  const texts = collectTrikSitplanNoteTextsOnPage(planNodes, pendingNotes)
  if (texts.length !== 1) return undefined
  return texts[0]
}

export function resolveTrikGrondplanFloorName(
  page: TrikGrondplanPageImport,
  pageIndex: number,
  pendingSitplanNotes: PendingTrikSitplanNote[],
): string {
  if (page.pageTitle) return page.pageTitle
  const fromLabel = inferTrikFloorNameFromSitplanLabels(page.planNodes, pendingSitplanNotes)
  if (fromLabel) return fromLabel
  return formatTrikGrondplanFloorName(pageIndex)
}

export function mergePlanNodeMaps(byFloor: TrikPlanNodesByFloor): Map<string, TrikPlanNode[]> {
  const merged = new Map<string, TrikPlanNode[]>()
  for (const pageMap of byFloor.values()) {
    for (const [id, nodes] of pageMap) {
      merged.set(id, [...(merged.get(id) ?? []), ...nodes])
    }
  }
  return merged
}

type TrikSupplyDeviceFields = {
  label?: string
  protectionType?: ProtectionDevice['type']
  ratingA?: number
  sensitivityMa?: number
  residualCurrentType?: ResidualCurrentType
  polesConfig?: ProtectionDevice['polesConfig']
  poles?: number
  curve?: 'B' | 'C' | 'D'
  breakingCapacityKa?: number
}

export type TrikSupplyInfo = {
  trunkDevices: Array<TrikSupplyDeviceFields & { kind: 'protection' | 'energy_meter' }>
  protections: TrikSupplyDeviceFields[]
} & TrikSupplyCableFields & {
  /** The document's stated supply, when it has one Condui knows. */
  nominalVoltage?: Installation['nominalVoltage']
  /** The document's stated net system, when it is one Condui knows. */
  earthingSystem?: Panel['earthingSystem']
  /** Whether TRiK prints that net system on the diagram. */
  showEarthingSystem: boolean
  /** Cables between two consecutive supply devices; `fromDeviceIndex` is the upstream device in `trunkDevices`. */
  deviceCables: Array<TrikSupplyCableFields & { fromDeviceIndex: number }>
}

type TrikSupplyCableFields = {
  cableKind?: string
  cableSectionMm2?: number
  cableConductors?: number
  cableHasPe?: boolean
  cableNotes?: string
}

function readSupplyCable(leiding: Element | null | undefined): TrikSupplyCableFields {
  return {
    cableKind: leiding?.getAttribute('GeleiderType') ?? undefined,
    cableSectionMm2: parseNumber(leiding?.getAttribute('GeleiderDoorsnede')),
    cableConductors: parseNumber(leiding?.getAttribute('AantalGeleiders')),
    cableHasPe: parseBooleanJaNee(leiding?.getAttribute('Beschermingsgeleider')),
    cableNotes: leiding?.getAttribute('NaamKring') ?? undefined,
  }
}

export function collectSupplyInfo(doc: Document): TrikSupplyInfo {
  const { start: spineStart, cable: supplyLeiding } = findTrikSupplySpineStart(doc)
  const trunkDevices: TrikSupplyInfo['trunkDevices'] = []
  const protections: TrikSupplyInfo['protections'] = []
  const deviceCables: TrikSupplyInfo['deviceCables'] = []
  if (spineStart) {
    let cursor: Element | null = spineStart
    while (cursor) {
      const step = nextTrikSupplySpineElement(cursor)
      const nextChild: Element | undefined = step?.element
      if (!nextChild || nextChild.tagName === 'Verdeelbord') break
      if (step?.cable && trunkDevices.length > 0) {
        deviceCables.push({ fromDeviceIndex: trunkDevices.length - 1, ...readSupplyCable(step.cable) })
      }
      if (isTrikProtectionElement(nextChild)) {
        const nextProtection: Element = nextChild
        const curveRaw = nextProtection.getAttribute('Uitschakelcurve')
        const curve = (curveRaw === 'B' || curveRaw === 'C' || curveRaw === 'D' ? curveRaw : undefined) as
          | 'B'
          | 'C'
          | 'D'
          | undefined
        const protection = {
          label:
            nextProtection.getAttribute('VasteLetter')?.trim() ||
            nextProtection.getAttribute('NaamKring') ||
            undefined,
          protectionType: classifyProtectionType(nextProtection),
          ratingA: parseNumber(nextProtection.getAttribute('NominaleStroomsterkte')),
          sensitivityMa: parseNumber(nextProtection.getAttribute('VerliesStroomsterkte')),
          residualCurrentType: parseResidualCurrentType(
            nextProtection.getAttribute('VerliesstroomschakelaarType'),
          ),
          polesConfig: parsePolesConfig(nextProtection.getAttribute('AantalPolen')) ?? '2P',
          poles: polesFromConfig(parsePolesConfig(nextProtection.getAttribute('AantalPolen')) ?? '2P'),
          curve,
          breakingCapacityKa: parseBreakingCapacityKa(nextProtection.getAttribute('Kortsluitstroom')),
        }
        protections.push(protection)
        trunkDevices.push({ kind: 'protection', ...protection })
        cursor = nextProtection
        continue
      }
      if (nextChild.tagName === 'Teller') {
        const polesConfig = parsePolesConfig(nextChild.getAttribute('AantalPolen'))
        trunkDevices.push({
          kind: 'energy_meter',
          label: nextChild.getAttribute('NaamKring') ?? undefined,
          polesConfig,
          poles: polesFromConfig(polesConfig),
        })
        cursor = nextChild
        continue
      }
      break
    }
  }
  return {
    trunkDevices,
    protections,
    deviceCables,
    nominalVoltage: parseTrikStroomtype(doc.documentElement.getAttribute('Stroomtype')),
    earthingSystem: parseTrikNetSystem(doc.documentElement.getAttribute('NetSystem')),
    showEarthingSystem: doc.documentElement.getAttribute('PrintNetSystem') === 'true',
    ...readSupplyCable(supplyLeiding),
  }
}

export type TrikPlanPanel = {
  id: string
  name?: string
  number?: string
  vasteLetter?: string
}

export type TrikGroundInfo = {
  separatorLabel?: string
  earthLabel?: string
}

export type PendingTrikSitplanNote = {
  nodeId: string
  text: string
  fontSize: number
}

export function collectPlacedPlanPanels(doc: Document): TrikPlanPanel[] {
  const out: TrikPlanPanel[] = []
  for (const panel of Array.from(doc.querySelectorAll('VerdeelbordGrondplan'))) {
    const id = panel.getAttribute('Id')
    if (!id) continue
    out.push({
      id,
      name: panel.getAttribute('NaamKring') ?? undefined,
      number: panel.getAttribute('Nummer') ?? undefined,
      vasteLetter: panel.getAttribute('VasteLetter')?.trim() || undefined,
    })
  }
  return out
}

export function collectGroundInfo(doc: Document): TrikGroundInfo {
  const strip = doc.querySelector('Verdeelbord > Children > Aardingsstrip')
  const earth = strip?.querySelector(':scope > Children > Aarding')
  return {
    separatorLabel: strip?.getAttribute('NaamKring') ?? undefined,
    earthLabel: earth?.getAttribute('NaamKring') ?? undefined,
  }
}

export function parseFigures(scope: Element): TrikFigure[] {
  const out: TrikFigure[] = []
  for (const figure of Array.from(scope.querySelectorAll('GrondplanElementen > Figuur'))) {
    const width = parseNumber(figure.getAttribute('Breedte'))
    const height = parseNumber(figure.getAttribute('Hoogte'))
    const rotationDeg = parseNumber(figure.getAttribute('Hoek')) ?? 0
    const imageAsBase64 = figure.getAttribute('ImageAsBase64')?.trim()
    const center = parsePoint(figure.querySelector(':scope > Center'))
    if (!width || !height || !center || !imageAsBase64) continue
    out.push({ width, height, center, rotationDeg, imageAsBase64 })
  }
  return out
}

export function colorFromTrikInt(value: string | null | undefined): string | undefined {
  if (!value) return undefined
  const parsed = Number.parseInt(value.trim(), 10)
  if (!Number.isFinite(parsed)) return undefined
  const unsigned = parsed >>> 0
  const a = (unsigned >>> 24) & 0xff
  const r = (unsigned >>> 16) & 0xff
  const g = (unsigned >>> 8) & 0xff
  const b = unsigned & 0xff
  // If alpha is zero, treat as opaque RGB.
  if (a === 0) return `rgb(${r}, ${g}, ${b})`
  return `rgba(${r}, ${g}, ${b}, ${(a / 255).toFixed(3)})`
}

export function parseVectorLines(scope: Element): TrikVectorLine[] {
  const out: TrikVectorLine[] = []
  for (const line of Array.from(scope.querySelectorAll('GrondplanElementen > Lijn'))) {
    const p1 = parsePoint(line.querySelector(':scope > P1'))
    const p2 = parsePoint(line.querySelector(':scope > P2'))
    if (!p1 || !p2) continue
    const strokeWidth = Math.max(1, parseNumber(line.querySelector(':scope > Lijndikte')?.textContent) ?? 1)
    const color = colorFromTrikInt(line.querySelector(':scope > KleurAsInt')?.textContent)
    out.push({ p1, p2, strokeWidth, color })
  }
  return out
}

export function parseVectorRects(scope: Element): TrikVectorRect[] {
  const out: TrikVectorRect[] = []
  for (const rect of Array.from(scope.querySelectorAll('GrondplanElementen > Rechthoek'))) {
    const width = parseNumber(rect.getAttribute('Breedte'))
    const height = parseNumber(rect.getAttribute('Hoogte'))
    const center = parsePoint(rect.querySelector(':scope > Center'))
    if (!width || !height || !center) continue
    const rotationDeg = parseNumber(rect.getAttribute('Hoek')) ?? 0
    const strokeWidth = Math.max(1, parseNumber(rect.querySelector(':scope > Lijndikte')?.textContent) ?? 2)
    const color = colorFromTrikInt(rect.querySelector(':scope > KleurAsInt')?.textContent)
    const fillType = rect.getAttribute('VullingType')?.trim()
    out.push({ width, height, center, rotationDeg, strokeWidth, color, fillType })
  }
  return out
}



function hasTrikAncestor(element: Element, tagName: string): boolean {
  for (let cursor = element.parentElement; cursor; cursor = cursor.parentElement) {
    if (cursor.tagName === tagName) return true
  }
  return false
}

/**
 * Notes TRiK users attach to a device (spec lists next to a battery or inverter). Only those
 * TRiK also placed on a floor plan become plan notes; their text stays on the device as well.
 */
export function parseTrikPlacedDeviceNotes(doc: Document): PendingTrikSitplanNote[] {
  const notes: PendingTrikSitplanNote[] = []
  for (const note of Array.from(doc.getElementsByTagName('Nota'))) {
    // Device notes sit in a device's Children; StartNode-level notes are handled as plan labels.
    const owner = note.parentElement?.tagName === 'Children' ? note.parentElement.parentElement : null
    if (!owner || owner.tagName === 'StartNode' || !hasTrikAncestor(owner, 'RootNodes')) continue
    const nodeId = note.getAttribute('Id')?.trim() ?? ''
    const text = (note.getAttribute('Tekst') ?? '').replace(/\r\n?/g, '\n').trim()
    if (!nodeId || !text) continue
    const sizeRaw = parseNumber(note.getAttribute('TekstGrootte'))
    const fontSize = sizeRaw != null
      ? Math.max(8, Math.min(36, Math.round(sizeRaw * 3)))
      : TRIK_ONE_WIRE_NOTA_FONT_SIZE_PX
    notes.push({ nodeId, text, fontSize })
  }
  return notes
}

export function parseTrikSitplanNotes(doc: Document): PendingTrikSitplanNote[] {
  const notes: PendingTrikSitplanNote[] = []
  for (const note of Array.from(doc.querySelectorAll('RootNodes > StartNode > Children > Nota, Grondplan > Pages > GrondplanPage > Nota'))) {
    const nodeId = note.getAttribute('Id')?.trim() ?? ''
    const text = note.getAttribute('Tekst')?.trim() ?? ''
    if (!nodeId || !text) continue
    const sizeRaw = parseNumber(note.getAttribute('TekstGrootte'))
    const fontSize = sizeRaw != null
      ? Math.max(8, Math.min(36, Math.round(sizeRaw * 3)))
      : TRIK_NOTA_DEFAULT_FONT_SIZE_PX
    notes.push({ nodeId, text, fontSize })
  }
  return notes
}
