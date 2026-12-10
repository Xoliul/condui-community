import type {
  ProjectAddress,
  ProjectCustomerContact,
  ProjectPartyContact,
  ProtectionDevice,
  ResidualCurrentType,
  TrunkDevice,
} from '@/types/schema'
import { generateId } from '@/utils/project'
import type {
  TrikBranchDevice,
  TrikCircuit,
  TrikCircuitTrunkDevice,
  TrikForkLeg,
  TrikFigure,
  TrikNode,
  TrikPanelBoard,
  TrikPlanNode,
  TrikSatelliteMark,
  TrikVectorLine,
  TrikVectorRect,
} from '@/lib/import/trik/shared'
import { findTrikSupplySpineStart, nextTrikSupplySpineElement } from '@/lib/import/trik/supplySpine'
import {
  parseJaNeeBoolean,
  parseNumber,
  parsePoint,
  parseBooleanJaNee,
  parseSwitchPoles,
  parseTrikFase,
  readElementText,
  TRIK_NOTA_DEFAULT_FONT_SIZE_PX,
  TRIK_ONE_WIRE_NOTA_FONT_SIZE_PX,
} from '@/lib/import/trik/shared'
import {
  buildAddressNote,
  combineEndpointNotes,
  getTraversalChildren,
  isVerdeelbordPanelRoot,
  isDubbeleAansteking,
  owningTrikBoard,
  trikElementId,
  isDubbeleWissel,
  isTrikDomoticaModuleConverter,
  mapCombiNodeToDomoticaNode,
  mapTrikElementToNode,
  parseConversionSymbol,
  resolveDubbeleWisselBranchStarts,
} from '@/lib/import/trik/parseNodes'
import { assignTrikAutomaticCircuitLetters, assignTrikDocumentCircuitLetters } from '@/lib/import/trik/trikCircuitLetters'
import { resolveTrikCircuitHead } from '@/lib/import/trik/trikCircuitHead'
import { planTrikRisers, trikStemOf } from '@/lib/import/trik/trikRisers'
import { isTrikHorizontalDomotica, trikDomoticaCombiOutputs, type TrikDomoticaLine } from '@/lib/import/trik/domoticaOutputs'
import { normalizeTrikPanelNameKey, trikNumberedPanelName } from '@/lib/import/trik/shared'
import { CIRCUIT_CONVERTER_MAX_CONNECTIONS } from '@/lib/layout/circuitConverterGeometry'
import {
  hasTrikEquipmentFacts,
  parseTrikEquipmentNota,
  toBatteryFacts,
  toConversionProps,
  toSolarPanelFacts,
  unmappedFactsText,
} from '@/lib/import/trik/equipmentNota'

export function parseSatelliteNotasFromElement(element: Element): Array<{ text: string; offsetX: number; offsetY: number }> {
  const satellites = element.querySelector(':scope > Satellites')
  if (!satellites) return []
  const out: Array<{ text: string; offsetX: number; offsetY: number }> = []
  for (const nota of satellites.querySelectorAll(':scope > Nota')) {
    const text = nota.getAttribute('Tekst')?.trim() ?? ''
    if (!text) continue
    const positionEl = nota.querySelector(':scope > Position')
    const offsetX = parseNumber(positionEl?.getAttribute('X')) ?? 0
    const offsetY = parseNumber(positionEl?.getAttribute('Y')) ?? 0
    out.push({ text, offsetX, offsetY })
  }
  return out
}

export function parseSatelliteMarksFromElement(element: Element): TrikSatelliteMark[] {
  const satellites = element.querySelector(':scope > Satellites')
  if (!satellites) return []
  const out: TrikSatelliteMark[] = []
  for (const mark of satellites.querySelectorAll(':scope > Mark')) {
    const markId = mark.getAttribute('Id')?.trim() ?? ''
    const buddyId = mark.getAttribute('BuddyId')?.trim() ?? ''
    if (!markId || !buddyId) continue
    const isMain = parseJaNeeBoolean(mark.getAttribute('IsMain')) ?? false
    const positionEl = mark.querySelector(':scope > Position')
    const offsetX = parseNumber(positionEl?.getAttribute('X')) ?? 0
    const offsetY = parseNumber(positionEl?.getAttribute('Y')) ?? 0
    out.push({ markId, buddyId, isMain, offsetX, offsetY })
  }
  return out
}

export function attachSatelliteNotasToNode(node: TrikNode, sourceElement: Element): void {
  const satelliteNotas = parseSatelliteNotasFromElement(sourceElement)
  if (satelliteNotas.length > 0) node.satelliteNotas = satelliteNotas
}

/** Offset (TRiK satellite units) placing a child Nota label beside its device symbol. */
const TRIK_CHILD_NOTA_OFFSET = { x: 8, y: -4, lineStep: 6 }

function collectChildNotaTexts(element: Element): string[] {
  return getTraversalChildren(element)
    .filter((child) => child.tagName === 'Nota')
    .map((nota) => nota.getAttribute('Tekst')?.trim() ?? '')
    .filter(Boolean)
}

/** TRiK `<Children><Nota>` under a device is a text label for that device, not a load. */
export function attachChildNotasToNode(node: TrikNode, sourceElement: Element): void {
  const texts = collectChildNotaTexts(sourceElement).flatMap((text) => {
    if (node.symbol !== 'solar_panel' && node.symbol !== 'battery') return [text]
    // Recognised equipment facts fill the device fields; the rest of the text stays on the
    // device itself (shown on its spec card) rather than as a loose note on the canvas.
    const facts = parseTrikEquipmentNota(text)
    if (!hasTrikEquipmentFacts(facts)) return [text]
    if (node.symbol === 'solar_panel') {
      node.solarPanelProps = { ...toSolarPanelFacts(facts), ...node.solarPanelProps }
    } else {
      node.batteryProps = { ...toBatteryFacts(facts), ...node.batteryProps }
    }
    const leftover = [...unmappedFactsText(facts, node.symbol), facts.remainingText].filter(
      (line): line is string => !!line,
    )
    if (leftover.length > 0) node.endpointNote = combineEndpointNotes(node.endpointNote, leftover.join('\n'))
    return []
  })
  if (texts.length === 0) return
  node.satelliteNotas = [
    ...(node.satelliteNotas ?? []),
    ...texts.map((text, index) => ({
      text,
      offsetX: TRIK_CHILD_NOTA_OFFSET.x,
      offsetY: TRIK_CHILD_NOTA_OFFSET.y + index * TRIK_CHILD_NOTA_OFFSET.lineStep,
    })),
  ]
}

/** A TRiK `Adres` on a module's wired output is its channel (`I1-I4`, `Q7`), not a plan address. */
function moveTrikAddressToControlChannel(node: TrikNode, element: Element): void {
  const channel = element.getAttribute('Adres')?.trim()
  if (!channel) return
  node.controlChannel = channel
  const addressNote = buildAddressNote(element)
  const remaining = (node.endpointNote ?? '')
    .split('\n')
    .filter((line) => line.trim() !== addressNote)
    .join('\n')
    .trim()
  node.endpointNote = remaining || undefined
}

function getTrikTrunkConverterSymbol(element: Element): TrikCircuitTrunkDevice['converterSymbol'] {
  const isConverter =
    element.tagName === 'Omvormer' ||
    (element.tagName === 'DomoticaModule' && isTrikDomoticaModuleConverter(element))
  if (!isConverter) return undefined
  return parseConversionSymbol(element) === 'inverter' ? 'inverter' : undefined
}

/**
 * Equipment facts for a trunk converter. TRiK users often annotate the cable feeding the
 * inverter rather than the inverter, so a note there counts only when it holds equipment facts.
 */
function collectTrikConverterFacts(
  converter: Element,
  feedingLeiding: Element,
): Pick<TrikCircuitTrunkDevice, 'notes' | 'conversionProps'> {
  const ownTexts = [
    ...parseSatelliteNotasFromElement(converter).map((nota) => nota.text),
    ...collectChildNotaTexts(converter),
  ]
  const leidingTexts = parseSatelliteNotasFromElement(feedingLeiding).map((nota) => nota.text)
  const notes: string[] = []
  let conversionProps: TrunkDevice['conversionProps']
  for (const text of [...ownTexts, ...leidingTexts]) {
    const facts = parseTrikEquipmentNota(text)
    if (!hasTrikEquipmentFacts(facts)) {
      if (ownTexts.includes(text)) notes.push(text)
      continue
    }
    conversionProps ??= toConversionProps(facts)
    notes.push(...unmappedFactsText(facts, 'inverter'))
    if (facts.remainingText) notes.push(facts.remainingText)
  }
  return {
    notes: notes.length > 0 ? notes.join('\n') : undefined,
    conversionProps,
  }
}

export function attachSatelliteMarksToNode(node: TrikNode, sourceElement: Element): void {
  const satelliteMarks = parseSatelliteMarksFromElement(sourceElement)
  if (satelliteMarks.length > 0) node.satelliteMarks = satelliteMarks
}



export function normalizeCountryCode(country: string | undefined): string | undefined {
  if (!country) return undefined
  const normalized = country.trim().toLowerCase()
  if (!normalized) return undefined
  if (normalized === 'belgië' || normalized === 'belgie' || normalized === 'belgium') return 'BE'
  if (normalized === 'nederland' || normalized === 'netherlands') return 'NL'
  if (normalized === 'frankrijk' || normalized === 'france') return 'FR'
  if (normalized === 'duitsland' || normalized === 'germany') return 'DE'
  if (country.length === 2) return country.toUpperCase()
  return country
}

export function parseTrikAddress(addressElement: Element | null | undefined): ProjectAddress | undefined {
  if (!addressElement) return undefined
  const street = readElementText(addressElement, 'Straat') ?? ''
  const number = readElementText(addressElement, 'Nummer')
  const postalCode = readElementText(addressElement, 'Postcode') ?? ''
  const city = readElementText(addressElement, 'Gemeente') ?? ''
  const country = normalizeCountryCode(readElementText(addressElement, 'Land')) ?? ''
  if (!street && !number && !postalCode && !city && !country) return undefined
  return {
    // The editor has one street line; keep the house number in it instead of a hidden field.
    street: [street.trim(), number?.trim()].filter(Boolean).join(' '),
    postalCode,
    city,
    country,
  }
}

export function parseTrikPartyContact(element: Element | null | undefined): ProjectPartyContact | undefined {
  if (!element) return undefined
  const name = readElementText(element, 'Naam') ?? ''
  const companyNumber = readElementText(element, 'Ondernemingsnummer')
  const email = readElementText(element, 'Email')
  const mobile = readElementText(element, 'Gsm')
  const phone = readElementText(element, 'Telefoon')
  const address = parseTrikAddress(element.querySelector(':scope > Adres'))
  if (!name && !companyNumber && !email && !mobile && !phone && !address) return undefined
  return {
    name,
    companyNumber,
    email,
    mobile,
    phone,
    address,
  }
}

export function parseTrikMetadata(doc: Document): {
  installer?: ProjectPartyContact & { logoDataUrl?: string | null }
  customer?: ProjectCustomerContact
  inspectionAgency?: ProjectPartyContact
  meterEanCode?: string
  installationAddress?: ProjectAddress
} {
  const installerElement = doc.querySelector('Document > Installateur')
  const installer = parseTrikPartyContact(installerElement)
  const installerLogoBase64 = readElementText(installerElement ?? null, 'LogoAsBase64')
  const installerWithLogo = installer
    ? {
      ...installer,
      logoDataUrl: installerLogoBase64 ? `data:image/png;base64,${installerLogoBase64}` : null,
    }
    : undefined

  const customerElement = doc.querySelector('Document > Klant')
  const customerBase = parseTrikPartyContact(customerElement)
  const customerAddress = parseTrikAddress(customerElement?.querySelector(':scope > Adres'))
  const siteAddress = parseTrikAddress(customerElement?.querySelector(':scope > Werfadres'))
  const meterEanCode = customerElement?.getAttribute('EAN')?.trim() || undefined
  const customer = customerBase
    ? {
      ...customerBase,
      meterEanCode,
      address: customerAddress ?? customerBase.address,
      siteAddress,
    }
    : undefined

  const inspectionAgencyElement = doc.querySelector('Document > Controleorganisme')
  const inspectionAgency = parseTrikPartyContact(inspectionAgencyElement)
  const installationAddress = siteAddress ?? customerAddress

  return {
    installer: installerWithLogo,
    customer,
    inspectionAgency,
    meterEanCode,
    installationAddress,
  }
}

export function parseBreakingCapacityKa(value: string | null | undefined): number | undefined {
  if (!value) return undefined
  const normalized = value.trim().toLowerCase().replace(',', '.')
  if (!normalized) return undefined
  const numeric = Number(normalized.replace(/[^0-9.+-]/g, ''))
  if (!Number.isFinite(numeric)) return undefined
  if (normalized.includes('ka')) return numeric
  if (normalized.includes('a')) return numeric / 1000
  return numeric >= 100 ? numeric / 1000 : numeric
}

export function parseResidualCurrentType(value: string | null | undefined): ResidualCurrentType | undefined {
  if (!value) return undefined
  const normalized = value.trim().toUpperCase()
  if (normalized.includes('TYPE A') || normalized === 'A') return 'A'
  if (normalized.includes('TYPE AC') || normalized === 'AC') return 'AC'
  if (normalized.includes('TYPE F') || normalized === 'F') return 'F'
  if (normalized.includes('TYPE B') || normalized === 'B') return 'B'
  return undefined
}

export function parsePolesConfig(value: string | null | undefined): ProtectionDevice['polesConfig'] | undefined {
  if (!value) return undefined
  const normalized = value.trim().toLowerCase()
  if (normalized.includes('enkel')) return '1P'
  if (normalized.includes('1+')) return '1P+N'
  if (normalized.includes('twee') || normalized.includes('dubbel') || normalized.includes('2')) return '2P'
  if (normalized.includes('drie') || normalized.includes('3')) return '3P'
  if (normalized.includes('vier') || normalized.includes('4')) return '4P'
  return undefined
}

export function polesFromConfig(config: ProtectionDevice['polesConfig'] | undefined): number | undefined {
  if (!config) return undefined
  if (config === '1P') return 1
  if (config === '1P+N' || config === '2P') return 2
  if (config === '3P') return 3
  if (config === '3P+N' || config === '4P') return 4
  return undefined
}

export function isTrikDraaischakelaarType(element: Element): boolean {
  if (element.tagName !== 'AutomatischeSchakelaar') return false
  return (element.getAttribute('Type') ?? '').trim().toLowerCase() === 'draaischakelaar'
}

export function parseTrikBreakerSwitchPoles(element: Element): 1 | 2 | 3 | 4 | undefined {
  const fromSwitchPoles = parseSwitchPoles(element)
  if (fromSwitchPoles) return fromSwitchPoles
  const fromPolesConfig = polesFromConfig(parsePolesConfig(element.getAttribute('AantalPolen')))
  if (fromPolesConfig === 1 || fromPolesConfig === 2 || fromPolesConfig === 3 || fromPolesConfig === 4) {
    return fromPolesConfig
  }
  return undefined
}

export function classifyProtectionType(breaker: Element): ProtectionDevice['type'] {
  if (breaker.tagName === 'Overspanningsbeveiliging') return 'SPD'
  if (isTrikDraaischakelaarType(breaker)) return 'ROTATING_SWITCH'
  if (breaker.tagName === 'Smeltveiligheid') return 'FUSE'
  const hasResidual = parseNumber(breaker.getAttribute('VerliesStroomsterkte')) != null
  const hasOvercurrent = parseNumber(breaker.getAttribute('NominaleStroomsterkte')) != null
  if (hasResidual && hasOvercurrent) return 'RCBO'
  if (hasResidual) return 'RCD'
  return 'MCB'
}

export function isTrikProtectionElement(element: Element): boolean {
  return (
    element.tagName === 'AutomatischeSchakelaar' ||
    element.tagName === 'Smeltveiligheid' ||
    element.tagName === 'Overspanningsbeveiliging'
  )
}



const TRIK_TRANSPARENT_BREAKER_WRAPPERS = new Set(['Verdeelbord', 'Teller'])

/**
 * Immediate protection children under a board/breaker, transparently descending through
 * wrappers TRiK inserts between bus and breakers (nested `Verdeelbord` sub-busbars and
 * `Teller` meters). Load paths (`Leiding`) stay opaque so in-circuit devices are not
 * promoted to nested protections.
 */
export function getNestedTrikBreakerChildren(parent: Element): Element[] {
  const childrenContainer = parent.querySelector(':scope > Children')
  if (!childrenContainer) return []
  const out: Element[] = []
  for (const child of Array.from(childrenContainer.children)) {
    if (isTrikProtectionElement(child)) out.push(child)
    else if (TRIK_TRANSPARENT_BREAKER_WRAPPERS.has(child.tagName) && !(child.tagName === 'Verdeelbord' && isVerdeelbordPanelRoot(child))) {
      out.push(...getNestedTrikBreakerChildren(child))
    }
  }
  return out
}

export { isVerdeelbordPanelRoot }

function collectNonEmptyNotaTexts(elements: Element[]): string[] {
  const texts: string[] = []
  for (const nota of elements) {
    const text = nota.getAttribute('Tekst')?.trim()
    if (text) texts.push(text)
  }
  return texts
}

function findAncestorPanelNotaText(board: Element): string | undefined {
  let ancestor: Element | null = board.parentElement
  while (ancestor) {
    if (ancestor.tagName === 'Nota') {
      const text = ancestor.getAttribute('Tekst')?.trim()
      if (text) return text
    }
    if (ancestor.tagName === 'StartNode' || ancestor.tagName === 'RootNodes') break
    ancestor = ancestor.parentElement
  }
  return undefined
}

function boardHasSupplyTellerAncestor(board: Element): boolean {
  let ancestor: Element | null = board.parentElement
  while (ancestor) {
    if (ancestor.tagName === 'Teller') return true
    // A board fed from another board's circuit is downstream of that board, not of the meter.
    if (ancestor.tagName === 'StartNode' || ancestor.tagName === 'RootNodes' || ancestor.tagName === 'Verdeelbord') break
    ancestor = ancestor.parentElement
  }
  return false
}

function collectOutboundPanelNotasFromLeiding(leiding: Element | null): string[] | undefined {
  if (!leiding) return undefined
  const texts = collectNonEmptyNotaTexts([
    ...Array.from(leiding.querySelectorAll(':scope > Children > Nota')),
    ...Array.from(leiding.querySelectorAll(':scope > Satellites > Nota')),
  ])
  return texts.length > 0 ? texts : undefined
}

function buildTrikCircuitFromBreaker(
  breaker: Element,
  circuitsOut: TrikCircuit[],
): string {
  const breakerId = trikElementId(breaker)
  const { walkRoot, cableLeiding: firstLeiding, trunkClamp } = resolveTrikCircuitHead(breaker)
  const riserPlan = walkRoot?.tagName === 'Leiding' ? planTrikRisers(walkRoot) : undefined
  const nodes: TrikNode[] = []
  const trunkDevices: TrikCircuitTrunkDevice[] = []
  const branchDevices: TrikBranchDevice[] = []
  const controls: Array<{ switchId: string; lightId: string }> = []
  let forkVariant: TrikCircuit['forkVariant']
  let riserCables: TrikCircuit['riserCables']
  // At most one converter per circuit sits on the trunk; its DC outputs are TRiK child leidingen.
  let trunkConverter: { element: Element; id: string } | undefined
  // A Leiding below a device with several children is a split of that cable. Pass 1 keeps each
  // extra child as a fork leg; pass 2 flattens them onto the run (the long-standing mapping).
  let keepForkLegs = true
  const forkLegs: TrikForkLeg[] = []
  const lastNodeIdByKey = new Map<string, string>()
  // Drawing order and stem of every branch key (legs and empty legs included); kept in pass 1 only.
  const branchOrder: string[] = []
  const stemByKey = new Map<string, number>()
  const legCountByAnchor = new Map<string, number>()
  const legAnchorByKey = new Map<string, string>()
  const noteBranchKey = (key: string, stem: number) => {
    if (!keepForkLegs || stemByKey.has(key)) return
    stemByKey.set(key, stem)
    branchOrder.push(key)
  }
  // A clamp ahead of the first Leiding is the first device on the shared trunk.
  const seedTrunkDevices = () => {
    if (trunkClamp) trunkDevices.push({ id: trunkClamp.id, kind: 'terminal_strip', ...(trunkClamp.terminalNumber ? { terminalNumber: trunkClamp.terminalNumber } : {}) })
  }

  if (walkRoot) {
    seedTrunkDevices()
    // A domotica control CombiNode is a module: its Children are its outputs, its cells the control itself.
    const domoticaCombis = new WeakSet<Element>()
    // TRiK copies keep the DomoticaSturing Id, so a repeated one falls back to the CombiNode's own Id.
    const combiIdByElement = new Map<Element, string>()
    const claimedCombiIds = new Set<string>()
    const domoticaLegCount = new Map<string, number>()
    const walk = (
      current: Element,
      branchKey: string,
      forceLinearBranch = false,
      activeDomoticaModuleId?: string,
      activeDomoticaOutputRootNodeId?: string,
      converterOutput?: TrikNode['converterDcConnection'],
      line?: TrikDomoticaLine,
    ): void => {
      const traversalChildren = domoticaCombis.has(current)
        ? trikDomoticaCombiOutputs(current)
        : getTraversalChildren(current)
      if (traversalChildren.length === 0) return
      const outputChildren = traversalChildren.filter((child) => child.tagName !== 'Nota')
      // In a Leiding on a module output TRiK draws its symbols along the cable (one line, as Condui
      // chains them) and a nested Leiding branching off it: that becomes a leg after the symbol before it.
      let lastSymbolId: string | undefined
      const splitHere = !forceLinearBranch && traversalChildren.length > 1
      // A Leiding split below a device (also through Leidingen without a device between) forks after that device.
      let anchorOwner: Element | null | undefined = current
      while (anchorOwner?.parentElement?.parentElement?.tagName === 'Leiding') anchorOwner = anchorOwner.parentElement.parentElement
      const anchorOwnerId = anchorOwner?.parentElement?.parentElement?.getAttribute('Id') ?? undefined
      const forkAnchorId = keepForkLegs && forceLinearBranch && !activeDomoticaModuleId && current.tagName === 'Leiding'
        && traversalChildren.filter((child) => child.tagName !== 'Nota').length > 1
        && anchorOwnerId !== undefined
        && anchorOwnerId === (lastNodeIdByKey.get(branchKey) ?? legAnchorByKey.get(branchKey))
        ? anchorOwnerId
        : undefined
      let runContinued = false
      const converterOutputChildren =
        trunkConverter?.element === current
          ? traversalChildren.filter((child) => child.tagName !== 'Nota')
          : undefined
      traversalChildren.forEach((child, index) => {
        const childConverterOutput =
          converterOutputChildren && trunkConverter
            ? {
                converterTrunkDeviceId: trunkConverter.id,
                connectionIndex: Math.max(
                  0,
                  Math.min(converterOutputChildren.indexOf(child), CIRCUIT_CONVERTER_MAX_CONNECTIONS - 1),
                ),
              }
            : converterOutput
        const isDirectDomoticaChild =
          !!activeDomoticaModuleId && (current.tagName === 'DomoticaModule' || domoticaCombis.has(current))
        const directOutputRootNodeId = isDirectDomoticaChild
          ? (child.getAttribute('Id')?.trim() || activeDomoticaOutputRootNodeId)
          : activeDomoticaOutputRootNodeId
        let childLine = line
        const legAnchor = lastSymbolId ?? line?.ownerNodeId
        // The cable straight on a module output: TRiK taps every child off it. Its last child carries the
        // line up to its end; every other child (a lamp, or a nested cable in series) taps the output wire.
        const cableChildren = line?.head?.cable === current ? outputChildren.filter((candidate) =>
          candidate.tagName !== 'Leiding' || getTraversalChildren(candidate).some((grandChild) => grandChild.tagName !== 'Nota')) : []
        if (cableChildren.length > 1 && cableChildren.includes(child)) {
          if (child !== cableChildren.at(-1) && activeDomoticaModuleId) {
            const leg = (domoticaLegCount.get(activeDomoticaModuleId) ?? 0) + 1
            domoticaLegCount.set(activeDomoticaModuleId, leg)
            childLine = { ...line, leg: { afterNodeId: activeDomoticaModuleId, leg }, ownerNodeId: activeDomoticaModuleId }
          }
        } else if (
          activeDomoticaModuleId && activeDomoticaOutputRootNodeId && !isDirectDomoticaChild &&
          current.tagName === 'Leiding' && child.tagName === 'Leiding' && legAnchor &&
          getTraversalChildren(child).some((grandChild) => grandChild.tagName !== 'Nota')
        ) {
          const leg = (domoticaLegCount.get(legAnchor) ?? 0) + 1
          domoticaLegCount.set(legAnchor, leg)
          childLine = { ...line, leg: { afterNodeId: legAnchor, leg }, ownerNodeId: legAnchor }
        }
        const pushNode = (node: TrikNode) => {
          if (node.domoticaParentNodeId === activeDomoticaModuleId) {
            // The output's head is the first symbol of its main run, never one on a leg.
            if (line?.head && !line.head.claimed && !childLine?.leg) {
              line.head.claimed = true
              node.domoticaDirectChild = true
              node.domoticaOutputIndex = line.head.outputIndex
            } else if (isDirectDomoticaChild) {
              node.domoticaOutputIndex = outputChildren.indexOf(child)
            }
            if (childLine?.leg && !node.domoticaDirectChild) node.domoticaFork = childLine.leg
          }
          // Output 0 is the converter's ordinary branch; only extra outputs need an explicit link.
          if (childConverterOutput && childConverterOutput.connectionIndex > 0) {
            node.converterDcConnection = childConverterOutput
          }
          nodes.push(node)
          if (node.branchKey) {
            lastNodeIdByKey.set(node.branchKey, node.id)
            noteBranchKey(node.branchKey, trikStemOf(child, riserPlan))
          }
        }
        let forkLegKey: string | undefined
        if (forkAnchorId && child.tagName !== 'Nota') {
          // The first child with content continues the run; every other child (an open Leiding too) is a leg.
          const isOpenLeiding = child.tagName === 'Leiding' && getTraversalChildren(child).every((grandChild) => grandChild.tagName === 'Nota')
          if (!isOpenLeiding && !runContinued) runContinued = true
          else {
            const legNumber = (legCountByAnchor.get(forkAnchorId) ?? 0) + 1
            legCountByAnchor.set(forkAnchorId, legNumber)
            forkLegKey = `${branchKey}~${forkAnchorId}.${legNumber}`
            forkLegs.push({ branchKey: forkLegKey, afterNodeId: forkAnchorId, ...(isOpenLeiding ? { empty: true } : {}) })
            legAnchorByKey.set(forkLegKey, forkAnchorId)
            noteBranchKey(forkLegKey, trikStemOf(current, riserPlan))
          }
        }
        const structuralKey = forkLegKey ?? (splitHere ? `${branchKey}.${index + 1}` : branchKey)
        const normalizedStructuralKey = (structuralKey.replace(/^\./, '') || '1')
        if (isDubbeleWissel(child)) {
          const splitBranchStarts = resolveDubbeleWisselBranchStarts(child)
          const baseKey = normalizedStructuralKey
          if (splitBranchStarts.length > 0) {
            splitBranchStarts.forEach((branchStart, branchIndex) => {
              const splitKey = `${baseKey}.${branchIndex + 1}`.replace(/^\./, '')
              const splitNodeId = `${child.getAttribute('Id') ?? generateId()}::split-${branchIndex + 1}`
              const splitNode: TrikNode = {
                id: splitNodeId,
                type: 'switch',
                symbol: 'switch_1p_twoway',
                branchKey: splitKey || '1',
                endpointNote: child.getAttribute('NaamKring')?.trim() || undefined,
                domoticaParentNodeId: activeDomoticaModuleId,
                domoticaDirectChild: isDirectDomoticaChild,
                domoticaOutputRootNodeId: directOutputRootNodeId,
              }
              if (branchIndex === 0) {
                attachSatelliteNotasToNode(splitNode, child)
                attachSatelliteMarksToNode(splitNode, child)
              }
              pushNode(splitNode)
              walk(branchStart, splitKey || '1', false, activeDomoticaModuleId, activeDomoticaOutputRootNodeId, childConverterOutput)
            })
            return
          }
        }
        if (isDubbeleAansteking(child)) {
          const branchStarts = resolveDubbeleWisselBranchStarts(child)
          if (branchStarts.length > 0) {
            const linearKey = normalizedStructuralKey
            const mappedNode = mapTrikElementToNode(child)
            if (mappedNode) {
              mappedNode.branchKey = linearKey
              mappedNode.domoticaParentNodeId = activeDomoticaModuleId
              mappedNode.domoticaDirectChild = isDirectDomoticaChild
              mappedNode.domoticaOutputRootNodeId = directOutputRootNodeId
              attachSatelliteNotasToNode(mappedNode, child)
              attachSatelliteMarksToNode(mappedNode, child)
              pushNode(mappedNode)
            }
            // A changeover switch has two outputs: the first continues the run; with forks kept every
            // further output is a leg after the switch (flattened onto the run in the second pass).
            const keepLegsAfter = keepForkLegs && !activeDomoticaModuleId && mappedNode ? mappedNode.id : undefined
            branchStarts.forEach((branchStart, startIndex) => {
              if (!keepLegsAfter || startIndex === 0) {
                walk(branchStart, linearKey, true, activeDomoticaModuleId, activeDomoticaOutputRootNodeId, childConverterOutput)
                return
              }
              const legKey = `${linearKey}~${keepLegsAfter}.${startIndex}`
              forkLegs.push({ branchKey: legKey, afterNodeId: keepLegsAfter })
              walk(branchStart, legKey, true, activeDomoticaModuleId, activeDomoticaOutputRootNodeId, childConverterOutput)
            })
            return
          }
        }
        if (child.tagName === 'CombiNode') {
          const combiNode = mapCombiNodeToDomoticaNode(child)
          if (combiNode) {
            let combiId = combiIdByElement.get(child)
            if (!combiId) {
              combiId = claimedCombiIds.has(combiNode.id) ? trikElementId(child) : combiNode.id
              claimedCombiIds.add(combiId)
              combiIdByElement.set(child, combiId)
            }
            combiNode.id = combiId
            combiNode.branchKey = normalizedStructuralKey
            combiNode.domoticaParentNodeId = activeDomoticaModuleId
            combiNode.domoticaDirectChild = isDirectDomoticaChild
            combiNode.domoticaOutputRootNodeId = directOutputRootNodeId
            attachSatelliteNotasToNode(combiNode, child)
            attachSatelliteMarksToNode(combiNode, child)
            combiNode.domoticaOutputCount = trikDomoticaCombiOutputs(child).filter((output) => output.tagName !== 'Nota').length
            if (isTrikHorizontalDomotica(current, outputChildren, walkRoot, activeDomoticaModuleId)) combiNode.domoticaHorizontal = true
            pushNode(combiNode)
            lastSymbolId = combiNode.id
            // What TRiK draws after the control (a relay, a module, a load) goes on its outputs.
            domoticaCombis.add(child)
            walk(child, normalizedStructuralKey, forceLinearBranch, combiNode.id, directOutputRootNodeId, childConverterOutput)
            return
          }
        }
        // Transformer ahead of further loads (typical: Transformator → Domotica) sits on the
        // circuit trunk, not as a trailing endpoint after the domotica module.
        if (
          child.tagName === 'Transformator' &&
          getTraversalChildren(child).length > 0
        ) {
          trunkDevices.push({
            id: child.getAttribute('Id') ?? generateId(),
            kind: 'transformer',
            label: child.getAttribute('NaamKring')?.trim() || undefined,
          })
          walk(
            child,
            normalizedStructuralKey,
            forceLinearBranch,
            activeDomoticaModuleId,
            directOutputRootNodeId,
            childConverterOutput,
          )
          return
        }
        // Mid-branch glass fuses protect downstream loads on the same branch.
        if (child.tagName === 'Smeltveiligheid') {
          branchDevices.push({
            id: child.getAttribute('Id') ?? generateId(),
            branchKey: normalizedStructuralKey,
            symbol: 'fuse',
            ratingA: parseNumber(child.getAttribute('NominaleStroomsterkte')),
            label: child.getAttribute('VasteLetter')?.trim() || child.getAttribute('NaamKring')?.trim() || undefined,
            notes: child.getAttribute('Type')?.trim() || undefined,
          })
          walk(
            child,
            normalizedStructuralKey,
            true,
            activeDomoticaModuleId,
            directOutputRootNodeId,
            childConverterOutput,
          )
          return
        }
        // An inverter alone at the head of the circuit is the circuit-trunk converter; each TRiK
        // output leiding becomes one of its DC connections (strings, battery, ...).
        if (
          !trunkConverter &&
          !activeDomoticaModuleId &&
          current === firstLeiding &&
          traversalChildren.length === 1
        ) {
          const converterSymbol = getTrikTrunkConverterSymbol(child)
          const outputs = getTraversalChildren(child).filter((output) => output.tagName !== 'Nota')
          if (converterSymbol && outputs.length > 0) {
            const converterId = child.getAttribute('Id') ?? generateId()
            trunkConverter = { element: child, id: converterId }
            trunkDevices.push({
              id: converterId,
              kind: 'converter',
              converterSymbol,
              dcConnectionCount: Math.min(outputs.length, CIRCUIT_CONVERTER_MAX_CONNECTIONS),
              label: child.getAttribute('NaamKring')?.trim() || undefined,
              ...collectTrikConverterFacts(child, current),
            })
            walk(child, normalizedStructuralKey, false, activeDomoticaModuleId, directOutputRootNodeId)
            return
          }
        }
        const mappedNode = mapTrikElementToNode(child)
        if (mappedNode) {
          mappedNode.branchKey = normalizedStructuralKey
          mappedNode.domoticaParentNodeId = activeDomoticaModuleId
          mappedNode.domoticaDirectChild = isDirectDomoticaChild
          mappedNode.domoticaOutputRootNodeId = directOutputRootNodeId
          if (isDirectDomoticaChild) moveTrikAddressToControlChannel(mappedNode, child)
          attachSatelliteNotasToNode(mappedNode, child)
          attachChildNotasToNode(mappedNode, child)
          attachSatelliteMarksToNode(mappedNode, child)
          if (child.tagName === 'DomoticaModule' && mappedNode.type === 'domotica') {
            mappedNode.domoticaOutputCount = getTraversalChildren(child).filter((output) => output.tagName !== 'Nota').length
            if (isTrikHorizontalDomotica(current, outputChildren, walkRoot, activeDomoticaModuleId)) mappedNode.domoticaHorizontal = true
          }
          pushNode(mappedNode)
          lastSymbolId = mappedNode.id
        }
        if (
          child.tagName === 'Schakelaar' ||
          child.tagName === 'Drukknop' ||
          child.tagName === 'Bewegingsdetector' ||
          child.tagName === 'Branddetector'
        ) {
          const childLight = child.querySelector(':scope > Children > Lichtpunt')
          const lightId = childLight?.getAttribute('Id')
          const switchId = child.getAttribute('Id')
          if (lightId && switchId) controls.push({ switchId, lightId })
        }
        const nextDomoticaModuleId =
          child.tagName === 'DomoticaModule' && mappedNode?.type === 'domotica'
            ? (child.getAttribute('Id')?.trim() || mappedNode.id || activeDomoticaModuleId)
            : activeDomoticaModuleId
        const nextDomoticaOutputRootNodeId = directOutputRootNodeId
        // Nested Leiding under a device (switch → leiding → socket + switch/light) is series
        // topology on one branch. Only Leiding-under-Leiding fans out into parallel taps.
        const nextForceLinear =
          forceLinearBranch ||
          (child.tagName === 'Leiding' && current.tagName !== 'Leiding')
        // A Leiding straight on a module is one output: its first symbol is the output's head.
        const nextLine: TrikDomoticaLine | undefined =
          nextDomoticaModuleId !== activeDomoticaModuleId
            ? undefined
            : isDirectDomoticaChild && !mappedNode && child.tagName === 'Leiding'
              ? { head: { claimed: false, outputIndex: outputChildren.indexOf(child), cable: child } }
              : mappedNode ? { ...childLine, ownerNodeId: mappedNode.id } : childLine
        walk(
          child,
          normalizedStructuralKey,
          nextForceLinear,
          nextDomoticaModuleId,
          nextDomoticaOutputRootNodeId,
          childConverterOutput,
          nextLine,
        )
      })
    }
    walk(walkRoot, '')
    const legKeys = new Set(forkLegs.map((leg) => leg.branchKey))
    const usedStems = [...new Set(branchOrder.map((key) => stemByKey.get(key) ?? 0))].sort((a, b) => a - b)
    if (forkLegs.length > 0 || usedStems.some((stem) => stem > 0)) {
      // Stems are compacted to 0..k in case a riser's rows produced no symbols.
      const rank = new Map(usedStems.map((stem, index) => [stem, index]))
      const stems: Record<string, number> = {}
      for (const key of branchOrder) {
        const stem = rank.get(stemByKey.get(key) ?? 0) ?? 0
        if (stem > 0 && !legKeys.has(key)) stems[key] = stem
      }
      forkVariant = {
        nodes: nodes.slice(),
        forkLegs: forkLegs.slice(),
        branchOrder: [...branchOrder].sort((a, b) => (rank.get(stemByKey.get(a) ?? 0) ?? 0) - (rank.get(stemByKey.get(b) ?? 0) ?? 0)),
        stems,
      }
      for (const [stem, cable] of riserPlan?.cableByStem ?? []) {
        const compact = rank.get(stem)
        if (compact && usedStems.includes(stem)) (riserCables ??= {})[compact] = cable
      }
      nodes.length = 0
      trunkDevices.length = 0
      branchDevices.length = 0
      controls.length = 0
      trunkConverter = undefined
      keepForkLegs = false
      domoticaLegCount.clear()
      seedTrunkDevices()
      walk(walkRoot, '')
    }
  }

  const protectionType = classifyProtectionType(breaker)
  const parsedPolesConfig = parsePolesConfig(breaker.getAttribute('AantalPolen'))
  const circuitRecord: TrikCircuit = {
    id: breakerId,
    name: breaker.getAttribute('NaamKring') ?? undefined,
    fixedLetter: breaker.getAttribute('VasteLetter') ?? undefined,
    fase: parseTrikFase(breaker.getAttribute('Fase')),
    protectionType,
    ratingA: parseNumber(breaker.getAttribute('NominaleStroomsterkte')),
    breakingCapacityKa: parseBreakingCapacityKa(breaker.getAttribute('Kortsluitstroom')),
    sensitivityMa: parseNumber(breaker.getAttribute('VerliesStroomsterkte')),
    residualCurrentType: parseResidualCurrentType(
      breaker.getAttribute('VerliesstroomschakelaarType'),
    ),
    polesConfig:
      protectionType === 'ROTATING_SWITCH' || protectionType === 'SPD'
        ? parsedPolesConfig
        : (parsedPolesConfig ?? '2P'),
    poles:
      protectionType === 'ROTATING_SWITCH' || protectionType === 'SPD'
        ? polesFromConfig(parsedPolesConfig)
        : polesFromConfig(parsedPolesConfig ?? '2P'),
    curve: breaker.getAttribute('Uitschakelcurve') ?? undefined,
    cableKind: firstLeiding?.getAttribute('GeleiderType') ?? undefined,
    cableSectionMm2: parseNumber(firstLeiding?.getAttribute('GeleiderDoorsnede')),
    cableConductors: parseNumber(firstLeiding?.getAttribute('AantalGeleiders')),
    cableHasPe: parseBooleanJaNee(firstLeiding?.getAttribute('Beschermingsgeleider')),
    inTube: parseBooleanJaNee(firstLeiding?.getAttribute('InBuis')),
    nodes,
    switchControls: controls,
    childCircuitIds: [],
    trunkDevices: trunkDevices.length > 0 ? trunkDevices : undefined,
    branchDevices: branchDevices.length > 0 ? branchDevices : undefined,
    outboundPanelNotas: collectOutboundPanelNotasFromLeiding(firstLeiding ?? null),
    ...(forkVariant ? { forkVariant } : {}),
    ...(riserCables ? { riserCables } : {}),
  }
  circuitsOut.push(circuitRecord)

  const childCircuitIds = getNestedTrikBreakerChildren(breaker).map((child) =>
    buildTrikCircuitFromBreaker(child, circuitsOut),
  )
  circuitRecord.childCircuitIds = childCircuitIds

  return breakerId
}

function buildTrikCircuitRecordOnly(breaker: Element): TrikCircuit {
  const firstLeiding =
    breaker.parentElement?.tagName === 'Children' &&
    breaker.parentElement.parentElement?.tagName === 'Leiding'
      ? breaker.parentElement.parentElement
      : breaker.querySelector(':scope > Children > Leiding')
  // Prefer the leiding that feeds this breaker (parent leiding above a board feeder AS).
  let feedLeiding: Element | null = null
  let cursor: Element | null = breaker.parentElement
  while (cursor) {
    if (cursor.tagName === 'Leiding') {
      feedLeiding = cursor
      break
    }
    if (cursor.tagName === 'StartNode' || cursor.tagName === 'Verdeelbord') break
    cursor = cursor.parentElement
  }
  const leiding = feedLeiding ?? firstLeiding
  const protectionType = classifyProtectionType(breaker)
  const parsedPolesConfig = parsePolesConfig(breaker.getAttribute('AantalPolen'))
  return {
    id: trikElementId(breaker),
    name: breaker.getAttribute('NaamKring') ?? undefined,
    fixedLetter: breaker.getAttribute('VasteLetter') ?? undefined,
    fase: parseTrikFase(breaker.getAttribute('Fase')),
    protectionType,
    ratingA: parseNumber(breaker.getAttribute('NominaleStroomsterkte')),
    breakingCapacityKa: parseBreakingCapacityKa(breaker.getAttribute('Kortsluitstroom')),
    sensitivityMa: parseNumber(breaker.getAttribute('VerliesStroomsterkte')),
    residualCurrentType: parseResidualCurrentType(
      breaker.getAttribute('VerliesstroomschakelaarType'),
    ),
    polesConfig:
      protectionType === 'ROTATING_SWITCH' || protectionType === 'SPD'
        ? parsedPolesConfig
        : (parsedPolesConfig ?? '2P'),
    poles:
      protectionType === 'ROTATING_SWITCH' || protectionType === 'SPD'
        ? polesFromConfig(parsedPolesConfig)
        : polesFromConfig(parsedPolesConfig ?? '2P'),
    curve: breaker.getAttribute('Uitschakelcurve') ?? undefined,
    cableKind: leiding?.getAttribute('GeleiderType') ?? undefined,
    cableSectionMm2: parseNumber(leiding?.getAttribute('GeleiderDoorsnede')),
    cableConductors: parseNumber(leiding?.getAttribute('AantalGeleiders')),
    cableHasPe: parseBooleanJaNee(leiding?.getAttribute('Beschermingsgeleider')),
    inTube: parseBooleanJaNee(leiding?.getAttribute('InBuis')),
    nodes: [],
    switchControls: [],
    childCircuitIds: [],
  }
}

function findIncomingFeederElementAboveBoard(board: Element): Element | undefined {
  let ancestor: Element | null = board.parentElement
  while (ancestor) {
    if (isTrikProtectionElement(ancestor)) return ancestor
    if (ancestor.tagName === 'StartNode' || ancestor.tagName === 'RootNodes') break
    ancestor = ancestor.parentElement
  }
  return undefined
}

function findIncomingFeederAboveBoard(board: Element): TrikCircuit | undefined {
  const feeder = findIncomingFeederElementAboveBoard(board)
  return feeder ? buildTrikCircuitRecordOnly(feeder) : undefined
}

/** True when `element` is one of the supply devices that collectSupplyInfo already imports. */
function isOnTrikSupplySpine(element: Element): boolean {
  let cursor: Element | null = findTrikSupplySpineStart(element.ownerDocument).start
  while (cursor) {
    const next: Element | undefined = nextTrikSupplySpineElement(cursor)?.element
    if (!next || next.tagName === 'Verdeelbord') return false
    if (next === element) return true
    cursor = next
  }
  return false
}

function trikCircuitTrunkFromBreaker(breaker: Element): TrikCircuitTrunkDevice {
  const curveRaw = breaker.getAttribute('Uitschakelcurve')
  const curve = (curveRaw === 'B' || curveRaw === 'C' || curveRaw === 'D' ? curveRaw : undefined) as
    | 'B'
    | 'C'
    | 'D'
    | undefined
  const polesConfig = parsePolesConfig(breaker.getAttribute('AantalPolen')) ?? '2P'
  return {
    id: breaker.getAttribute('Id') ?? generateId(),
    kind: 'protection',
    label: breaker.getAttribute('VasteLetter')?.trim() || breaker.getAttribute('NaamKring')?.trim() || undefined,
    protectionType: classifyProtectionType(breaker),
    ratingA: parseNumber(breaker.getAttribute('NominaleStroomsterkte')),
    sensitivityMa: parseNumber(breaker.getAttribute('VerliesStroomsterkte')),
    residualCurrentType: parseResidualCurrentType(
      breaker.getAttribute('VerliesstroomschakelaarType'),
    ),
    polesConfig,
    poles: polesFromConfig(polesConfig),
    curve,
    breakingCapacityKa: parseBreakingCapacityKa(breaker.getAttribute('Kortsluitstroom')),
  }
}

function collectUnwrappedMeterSupplyDevices(isolator: Element): TrikCircuitTrunkDevice[] {
  const devices: TrikCircuitTrunkDevice[] = [trikCircuitTrunkFromBreaker(isolator)]
  const teller = isolator.querySelector(':scope > Children > Teller')
  if (teller) {
    const polesConfig = parsePolesConfig(teller.getAttribute('AantalPolen'))
    devices.push({
      id: teller.getAttribute('Id') ?? generateId(),
      kind: 'energy_meter',
      label: teller.getAttribute('NaamKring')?.trim() || undefined,
      polesConfig,
      poles: polesFromConfig(polesConfig),
    })
  }
  return devices
}

/**
 * Root breakers for a board. A lone unnamed isolator whose only role is to host
 * `Teller → Verdeelbord → …` is treated as transparent so the real circuits land
 * at panel root (common multipanel TRiK pattern). The isolator/teller become
 * panel-local supply devices instead.
 */
export function getBoardRootBreakers(board: Element): {
  breakers: Element[]
  unwrappedSupplyDevices: TrikCircuitTrunkDevice[]
} {
  const roots = getNestedTrikBreakerChildren(board)
  if (roots.length !== 1) return { breakers: roots, unwrappedSupplyDevices: [] }
  const only = roots[0]!
  const hasDirectLeiding = !!only.querySelector(':scope > Children > Leiding')
  const hasTeller = !!only.querySelector(':scope > Children > Teller')
  if (hasDirectLeiding || !hasTeller) return { breakers: roots, unwrappedSupplyDevices: [] }
  if (only.getAttribute('VasteLetter')?.trim() || only.getAttribute('NaamKring')?.trim()) {
    return { breakers: roots, unwrappedSupplyDevices: [] }
  }
  const nested = getNestedTrikBreakerChildren(only)
  if (nested.length === 0) return { breakers: roots, unwrappedSupplyDevices: [] }
  return {
    breakers: nested,
    unwrappedSupplyDevices: collectUnwrappedMeterSupplyDevices(only),
  }
}

export function collectTrikCircuitsFromBoard(board: Element): TrikCircuit[] {
  const circuits: TrikCircuit[] = []
  for (const breaker of getBoardRootBreakers(board).breakers) {
    buildTrikCircuitFromBreaker(breaker, circuits)
  }
  return circuits
}

export function collectTrikCircuits(doc: Document): TrikCircuit[] {
  return Array.from(doc.querySelectorAll('Verdeelbord'))
    .filter(isVerdeelbordPanelRoot)
    .flatMap((board) => collectTrikCircuitsFromBoard(board))
}

/** A board `NaamKring` such as `L1+N` or `L1,L2,L3+N` names its phases, not the board. */
export function isTrikPhaseDescriptor(value: string): boolean {
  return /^\s*L[1-3](\s*[,/]\s*L[1-3])*\s*(\+\s*N)?\s*$/i.test(value)
}

/**
 * The board number an unnumbered board's circuits share (`2A`, `2B`, `2AA` → `2`): files with
 * one board per file often letter by hand instead of setting the board's `Nummer`.
 */
function inferTrikBoardNumber(circuits: TrikCircuit[]): string | undefined {
  const numbers = new Set<string>()
  let lettered = 0
  for (const circuit of circuits) {
    const letter = circuit.fixedLetter?.trim()
    if (!letter) continue
    const match = /^(\d+)[./]?[A-Z]+$/i.exec(letter)
    if (!match) return undefined
    numbers.add(match[1]!)
    lettered += 1
  }
  return lettered >= 2 && numbers.size === 1 ? [...numbers][0] : undefined
}

/** The circuit of `parentBoard` that `board` is drawn behind. */
function parentCircuitIdOf(parentBoard: Element, board: Element): string | undefined {
  const breaker = getBoardRootBreakers(parentBoard).breakers.find((candidate) => candidate.contains(board))
  return breaker ? trikElementId(breaker) : undefined
}

export function collectTrikPanelBoards(doc: Document): TrikPanelBoard[] {
  const rootBoards = Array.from(doc.querySelectorAll('Verdeelbord')).filter(isVerdeelbordPanelRoot)
  const boards = rootBoards.map((board) => {
    const vasteLetter = board.getAttribute('VasteLetter')?.trim() || undefined
    const rawNaamKring = board.getAttribute('NaamKring')?.trim() || undefined
    const naamKring = rawNaamKring && !isTrikPhaseDescriptor(rawNaamKring) ? rawNaamKring : undefined
    const ownNumber = board.getAttribute('Nummer')?.trim() || undefined
    const trikBoardId = trikElementId(board)
    const parentBoard = owningTrikBoard(board)
    const { breakers, unwrappedSupplyDevices } = getBoardRootBreakers(board)
    const circuits: TrikCircuit[] = []
    for (const breaker of breakers) {
      buildTrikCircuitFromBreaker(breaker, circuits)
    }
    if (ownNumber) assignTrikAutomaticCircuitLetters(circuits, ownNumber)
    const inferredNumber = ownNumber ? undefined : inferTrikBoardNumber(circuits)
    // A lone board lettered `1A`, `1B` stays the project's main panel under its usual name.
    const boardNumber = ownNumber ?? (inferredNumber && (rootBoards.length > 1 || inferredNumber !== '1') ? inferredNumber : undefined)
    const explicitName = vasteLetter || naamKring || (boardNumber ? trikNumberedPanelName(boardNumber) : undefined)
    const incomingFeeder = findIncomingFeederAboveBoard(board)
    const incomingFeederElement = findIncomingFeederElementAboveBoard(board)
    const localSupplyDevices: TrikCircuitTrunkDevice[] = [...unwrappedSupplyDevices]
    if (
      incomingFeeder &&
      // A feeder circuit of another board stays that board's circuit.
      !parentBoard &&
      !boardHasSupplyTellerAncestor(board) &&
      // A breaker on the supply line is already a supply device; do not repeat it on the panel.
      !(incomingFeederElement && isOnTrikSupplySpine(incomingFeederElement))
    ) {
      // Subpanel incoming AS (often 40A 30mA) belongs on the child PANEL wire.
      localSupplyDevices.unshift({
        id: incomingFeeder.id,
        kind: 'protection',
        label: incomingFeeder.fixedLetter || incomingFeeder.name,
        protectionType: incomingFeeder.protectionType,
        ratingA: incomingFeeder.ratingA,
        sensitivityMa: incomingFeeder.sensitivityMa,
        residualCurrentType: incomingFeeder.residualCurrentType,
        polesConfig: incomingFeeder.polesConfig,
        poles: incomingFeeder.poles,
        curve:
          incomingFeeder.curve === 'B' || incomingFeeder.curve === 'C' || incomingFeeder.curve === 'D'
            ? incomingFeeder.curve
            : undefined,
        breakingCapacityKa: incomingFeeder.breakingCapacityKa,
      })
    }
    return {
      trikBoardId,
      name: explicitName ?? '',
      explicitName,
      vasteLetter,
      boardNumber,
      parentBoardId: parentBoard ? trikElementId(parentBoard) : undefined,
      parentCircuitId: parentBoard ? parentCircuitIdOf(parentBoard, board) : undefined,
      onSupplySpine: boardHasSupplyTellerAncestor(board),
      inboundPanelNota: findAncestorPanelNotaText(board),
      circuits,
      incomingFeeder,
      localSupplyDevices: localSupplyDevices.length > 0 ? localSupplyDevices : undefined,
    }
  })
  assignTrikDocumentCircuitLetters(doc, boards.flatMap((board) => board.circuits))
  // Unnamed boards are named after the circuit feeding them from another board, or take the
  // next free `Panel N`; never a name another board already uses.
  const used = new Set(boards.map((board) => normalizeTrikPanelNameKey(board.name)).filter(Boolean))
  let next = 1
  for (const board of boards) {
    if (board.name) continue
    const feederLetter = board.parentBoardId ? board.incomingFeeder?.fixedLetter?.trim() : undefined
    const feederName = feederLetter ? trikNumberedPanelName(feederLetter) : undefined
    if (feederName && !used.has(normalizeTrikPanelNameKey(feederName))) {
      board.name = feederName
      used.add(normalizeTrikPanelNameKey(feederName))
      continue
    }
    while (used.has(normalizeTrikPanelNameKey(trikNumberedPanelName(String(next))))) next += 1
    board.name = trikNumberedPanelName(String(next))
    used.add(normalizeTrikPanelNameKey(board.name))
  }
  return boards
}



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
