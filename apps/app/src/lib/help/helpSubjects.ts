/** Narrows a topic by what is actually there: the selected element or its symbol. */
import type { HelpTopicId } from './helpTopics'

const SUPPLY_SYMBOLS = new Set(['inverter', 'battery', 'solar_panel', 'generator', 'changeover_switch', 'kwh_meter', 'mains'])

/** A more specific topic for a catalogue symbol, when it has one. */
export function topicForSymbol(symbolId: string): HelpTopicId | null {
  if (SUPPLY_SYMBOLS.has(symbolId)) return 'supplyDevice'
  if (symbolId.startsWith('domotica')) return 'domotica'
  if (['mcb', 'rcd', 'rcbo', 'fuse'].includes(symbolId)) return 'protection'
  return null
}

const SELECTION_TOPICS: Record<string, HelpTopicId> = {
  endpoint: 'point',
  placement: 'point',
  protection: 'protection',
  trunkDevice: 'wireDevice',
  panel: 'board',
  panelModule: 'board',
  supplyPanel: 'board',
  wire: 'cables',
  supply: 'supplyAssembly',
  ground: 'installationDetails',
  wall: 'wallProperties',
  wallPoint: 'wallProperties',
  door: 'wallProperties',
  window: 'wallProperties',
  stair: 'wallProperties',
  stairPoint: 'wallProperties',
  note: 'properties',
  frame: 'properties',
  document: 'documents',
}

/** What the properties panel is showing, as a help topic. */
export function topicForSelection(selectionType: string | null | undefined): HelpTopicId {
  return (selectionType ? SELECTION_TOPICS[selectionType] : undefined) ?? 'properties'
}
