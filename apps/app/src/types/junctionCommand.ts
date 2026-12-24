/** Structural command intents used by the hosted junction adapter and the shared strict schema. */
export type JunctionCoreRef = { wireAnchor: string; coreId: string; end: 'source' | 'load' }
export type JunctionLevelRef = { role: 'any' | 'n' | 'pe' | 'shield'; ordinal: number }
export type JunctionClampRef = {
  blockId: string
  level: JunctionLevelRef
  side: 'field' | 'board'
  clamp: number
}
export type JunctionDevicePortRef = {
  kind: 'protection' | 'trunk_device' | 'endpoint'
  id: string
  port: string
  pole: string
}
export type JunctionEntryRef = { side: 'top' | 'right' | 'bottom' | 'left'; index: number }
export const JUNCTION_CORE_ROLES = ['ctrl', 'Lsw', 'N', 'L1', 'L2', 'L3', 'spare'] as const
/** What a core of a control cable is used for; `ctrl` leaves it open. */
export type JunctionCoreRole = (typeof JUNCTION_CORE_ROLES)[number]
/** Ports a box connector can have. */
export const CONNECTOR_SIZES = [2, 3, 4, 5] as const
export type ConnectorSize = (typeof CONNECTOR_SIZES)[number]
export type JunctionCoreOutput = { moduleId: string; outputIndex: number }
/** Refusal codes of a jumper that would join what must stay apart: `join:different-circuits`. */
export const JOIN_REFUSAL_PREFIX = 'join:'
export type JunctionEditAction =
  | {
      kind: 'placeCore'
      core: JunctionCoreRef
      at: { kind: 'clamp'; clamp: JunctionClampRef } | { kind: 'connector'; connectorId: string }
    }
  | { kind: 'removeCore'; core: JunctionCoreRef }
  | { kind: 'setCoreRole'; core: JunctionCoreRef; role: JunctionCoreRole; output?: JunctionCoreOutput }
  | { kind: 'setBoardWire'; clamp: JunctionClampRef; device: JunctionDevicePortRef | null }
  | { kind: 'moveBoxEntry'; wireAnchor: string; entry: JunctionEntryRef }
  | { kind: 'setBoxEntryCount'; side: JunctionEntryRef['side']; count: number }
  | { kind: 'addConnector' }
  | { kind: 'removeConnector'; connectorId: string }
  | { kind: 'resizeConnector'; connectorId: string; ports: ConnectorSize }
  | { kind: 'addBlock'; shapeId: string; position?: number }
  | { kind: 'removeBlocks'; blockIds: string[] }
  | { kind: 'moveBlocks'; blockIds: string[]; beforeId: string | null }
  | { kind: 'addJumper'; blockIds: string[]; level: JunctionLevelRef }
  | { kind: 'addWireJumper'; from: JunctionClampRef; to: JunctionClampRef }
  | { kind: 'moveJumper'; commoningId: string; blockIds: string[]; level: JunctionLevelRef }
  | { kind: 'moveWireJumper'; commoningId: string; from: JunctionClampRef; to: JunctionClampRef }
  | { kind: 'removeCommoning'; commoningId: string }
  | { kind: 'setGroupBreak'; blockId: string; enabled: boolean }
  | { kind: 'setBlockShape'; blockIds: string[]; shapeId: string }
  | { kind: 'moveConnections'; blockIds: string[]; toBlockId: string }
  | { kind: 'placeCable'; wireAnchor: string; end: 'source' | 'load'; startBlockId: string }
  | { kind: 'connectCable'; wireAnchor: string; end: 'source' | 'load'; entry?: JunctionEntryRef }
  | { kind: 'autoFill' }
  | { kind: 'reset' }
  | { kind: 'markChecked' }
  | {
      kind: 'setDescription'
      title?: string | null
      location?: string | null
      notes?: string | null
    }
