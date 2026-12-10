import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronRight, Download, Search, Target } from 'lucide-react'
import CustomDropdown from '@/components/common/CustomDropdown'
import { DebouncedTextInput } from '@/components/forms'
import { ExportToggle } from '@/components/documents/ExportToggle'
import { downloadText, useSidePaddingThatYields } from '@/components/cableRouting/scheduleTableLayout'
import {
  addressTableCsv,
  buildAddressTable,
  formatChannelList,
  groupAddressTable,
  type AddressTableDevice,
  type AddressTableFilter,
  type AddressTableRow,
} from '@/lib/controlLink/addressTable'
import { describeAddressTableDevice, getAddressTablePdfLabels } from '@/lib/controlLink/addressTablePdf'
import { formatGroups, normalizeChannel, normalizeGroups, parseGroupsInput } from '@/lib/controlLink/controlAddress'
import { setControlButtonAddress } from '@/lib/controlLink/buttonAddressing'
import { updateEndpointProperties } from '@/handlers/properties/editProperties'
import { controlAddressesDocument } from '@/lib/documents/projectDocuments'
import { getProjectElectricalPanels } from '@/lib/projectV2/electrical'
import { findEndpointById } from '@/lib/eendraad/projectElectricalDomain'
import { getSymbolById, getSymbolIconPath } from '@/lib/symbols'
import { isKeyboardTypingTarget } from '@/lib/ui/keyboardTypingTarget'
import { walkPanels } from '@/lib/panel/panelTree'
import { useDialogStore } from '@/stores/dialogStore'
import { useProjectStore } from '@/stores/projectStore'
import { useUIStore } from '@/stores/uiStore'
import { CONTROL_SYSTEMS, type ControlSystem, type Endpoint } from '@/types/schema'

/** View and filters of the address table, kept for the session and shared with its properties. */
type AddressTableView = 'devices' | 'groups'
type AddressTableSort = 'module' | 'channel' | 'group' | 'connected' | 'circuit'
interface AddressTableViewState {
  view: AddressTableView
  filter: AddressTableFilter
}
let viewState: AddressTableViewState = { view: 'devices', filter: {} }
const viewListeners = new Set<() => void>()

function setViewState(patch: Partial<AddressTableViewState>) {
  viewState = { ...viewState, ...patch }
  viewListeners.forEach((listener) => listener())
}

function useViewState(): AddressTableViewState {
  return useSyncExternalStore(
    (listener) => {
      viewListeners.add(listener)
      return () => viewListeners.delete(listener)
    },
    () => viewState
  )
}

const DIRECTION_CLASS = {
  output: 'bg-sky-100 text-sky-800 dark:bg-sky-900/60 dark:text-sky-100',
  input: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-200',
} as const
const ISSUE_CLASS = 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-100'

function Badge({ className, label, title }: { className: string; label: string; title?: string }) {
  return (
    <span title={title} className={`rounded-full px-2 py-0.5 text-xs whitespace-nowrap ${className}`}>
      {label}
    </span>
  )
}

function LoadCell({ endpoint, label }: { endpoint: Endpoint | undefined; label: string }) {
  const meta = endpoint?.symbol ? getSymbolById(endpoint.symbol) : undefined
  return (
    <span className="flex min-w-0 items-center gap-2" title={label}>
      {meta ? (
        <img src={getSymbolIconPath(meta)} alt="" className="h-5 w-5 shrink-0 object-contain dark:invert" draggable={false} />
      ) : (
        <span className="h-5 w-5 shrink-0" />
      )}
      <span className="truncate font-medium text-gray-800 dark:text-gray-100">{label}</span>
    </span>
  )
}

const cellInputClass =
  'w-full min-w-0 rounded border border-transparent bg-transparent px-1 py-0.5 text-sm text-gray-800 hover:border-gray-300 focus:border-sky-500 focus:bg-white focus:outline-none dark:text-gray-100 dark:hover:border-gray-600 dark:focus:bg-gray-800'

function useAddressTableModel() {
  const { t } = useTranslation()
  const project = useProjectStore((s) => s.currentProject)
  const projectName = useProjectStore((s) => s.currentProject?.project.name ?? '')
  const { view, filter } = useViewState()
  const panels = useMemo(() => (project ? getProjectElectricalPanels(project) : []), [project])
  const devices = useMemo(() => buildAddressTable(panels, filter), [panels, filter])
  const labels = useMemo(() => getAddressTablePdfLabels(t), [t])

  const exportCsv = () => {
    const csv = addressTableCsv(devices, {
      headers: [
        t('controlAddresses.module', 'Module'),
        t('endpoints.domotica.system', 'System'),
        t('endpoints.domotica.deviceAddress', 'Device address'),
        labels.direction,
        labels.channel,
        labels.groups,
        labels.load,
        labels.circuit,
        t('cableSchedule.board', 'Board'),
      ],
      direction: labels.directionLabel,
      system: labels.system,
      relay: labels.relay,
    })
    downloadText(csv, `${projectName || labels.title} - ${labels.title}.csv`)
  }

  return { panels, devices, view, filter, labels, exportCsv }
}

/** "Export CSV", shown in the Documents top bar next to the title (like the cable schedule). */
export function ControlAddressTableActions() {
  const { t } = useTranslation()
  const { exportCsv } = useAddressTableModel()
  return (
    <button
      type="button"
      className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-100 dark:border-gray-500 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-gray-600"
      onClick={exportCsv}
    >
      <Download className="h-4 w-4" />
      {t('cableSchedule.exportCsv', 'Export CSV')}
    </button>
  )
}

/**
 * Domotica address table: every module grouped by board, with its outputs and inputs, groups,
 * free channels and warnings. Channels and groups are editable in place; selecting a row
 * selects the endpoint everywhere. Mirrors the cable schedule's layout and interaction.
 */
export function ControlAddressTable() {
  const { t } = useTranslation()
  const { panels, devices, view, labels } = useAddressTableModel()
  const selection = useUIStore((s) => s.selection)
  const setSelection = useUIStore((s) => s.setSelection)
  const dialogOpen = useDialogStore((state) => Boolean(state.dialog))
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set())
  const [collapsedPanels, setCollapsedPanels] = useState<ReadonlySet<string>>(() => new Set())
  const [collapsedButtons, setCollapsedButtons] = useState<ReadonlySet<string>>(() => new Set())
  const toggle = (key: string) =>
    setCollapsed((current) => {
      const next = new Set(current)
      if (!next.delete(key)) next.add(key)
      return next
    })
  const togglePanel = (key: string) =>
    setCollapsedPanels((current) => {
      const next = new Set(current)
      if (!next.delete(key)) next.add(key)
      return next
    })
  const toggleButtonGroup = (key: string) =>
    setCollapsedButtons((current) => {
      const next = new Set(current)
      if (!next.delete(key)) next.add(key)
      return next
    })
  const selectedIds = selection.type === 'endpoint' ? selection.ids : []
  const [activeConnectionId, setActiveConnectionId] = useState<string>()
  const [query, setQuery] = useState('')
  const [sortBy, setSortBy] = useState<AddressTableSort>('module')
  const [focusRequest, setFocusRequest] = useState<{ connectionId?: string; deviceId: string }>()
  const focusSelectedRef = useRef<() => boolean>(() => false)
  const select = (endpointId: string, connectionId?: string) => {
    setActiveConnectionId(connectionId)
    setSelection({ type: 'endpoint', ids: [endpointId] })
  }

  const endpointOf = (endpointId: string): Endpoint | undefined => {
    for (const panel of panels) {
      const found = findEndpointById(panel, endpointId)
      if (found) return found.endpoint
    }
    return undefined
  }

  const updateAddressing = (row: AddressTableRow, patch: { channel?: string; groups?: string[] }) => {
    const endpoint = endpointOf(row.endpointId)
    if (!endpoint) return
    if (row.source === 'linked' && endpoint.controlLink) {
      updateEndpointProperties(row.endpointId, { controlLink: row.buttonIndex == null
        ? { ...endpoint.controlLink, ...patch }
        : setControlButtonAddress(endpoint.controlLink, row.buttonIndex, patch) })
    } else if (endpoint.domoticaChildProps) {
      updateEndpointProperties(row.endpointId, { domoticaChildProps: row.buttonIndex == null
        ? { ...endpoint.domoticaChildProps, ...patch }
        : setControlButtonAddress(endpoint.domoticaChildProps, row.buttonIndex, patch) })
    }
  }

  // Boards in tree order, modules by label within each board.
  const boardOrder = useMemo(() => {
    const order = new Map<string, number>()
    let index = 0
    for (const panel of walkPanels(panels)) order.set(panel.id, index++)
    return order
  }, [panels])
  const orderedDevices = useMemo(
    () =>
      [...devices].sort(
        (left, right) =>
          (boardOrder.get(left.panelId ?? '') ?? Infinity) - (boardOrder.get(right.panelId ?? '') ?? Infinity)
      ),
    [devices, boardOrder]
  )

  const searchText = query.trim().toLocaleLowerCase()
  const containsSearch = (...values: Array<string | undefined>) =>
    !searchText || values.some((value) => value?.toLocaleLowerCase().includes(searchText))
  const rowMatchesSearch = (row: AddressTableRow) =>
    containsSearch(row.load, row.channel, row.groups.join(' '), row.circuit, row.busName, row.deviceAddress, labels.sourceLabel(row.source))
  const rowSortValue = (row: AddressTableRow & { deviceLabel?: string }) => {
    if (sortBy === 'channel') return row.channel ?? ''
    if (sortBy === 'group') return row.groups.join(' ')
    if (sortBy === 'connected') return row.load
    if (sortBy === 'circuit') return row.circuit
    return row.deviceLabel ?? row.deviceId
  }
  const compareText = (left: string, right: string) =>
    left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' })
  const searchedDevices = orderedDevices.flatMap((device) => {
    const matchesDevice = containsSearch(
      device.label,
      device.system,
      device.outputSystem,
      device.deviceAddress,
      device.line,
      device.panelName,
    )
    const rows = matchesDevice || !searchText ? device.rows : device.rows.filter(rowMatchesSearch)
    if (searchText && !matchesDevice && rows.length === 0) return []
    const sortedRows = sortBy === 'module'
      ? rows
      : [...rows].sort((left, right) => compareText(rowSortValue(left), rowSortValue(right)))
    return [{ ...device, rows: sortedRows }]
  })
  const groups = view === 'groups' ? groupAddressTable(searchedDevices) : []
  if (sortBy !== 'group') {
    for (const group of groups) group.rows.sort((left, right) => compareText(rowSortValue(left), rowSortValue(right)))
    groups.sort((left, right) => {
      const byEntry = compareText(
        left.rows[0] ? rowSortValue(left.rows[0]) : '',
        right.rows[0] ? rowSortValue(right.rows[0]) : '',
      )
      return byEntry || compareText(left.group, right.group)
    })
  }

  const visibleRows =
    view === 'devices'
      ? searchedDevices.flatMap((device) => (collapsed.has(device.deviceId) ? [] : device.rows))
      : groups.flatMap((entry) => entry.rows)
  const activeRow = visibleRows.find((row) => row.connectionId === activeConnectionId && selectedIds.includes(row.endpointId))
  const isRowSelected = (row: AddressTableRow) => selectedIds.includes(row.endpointId) &&
    (!activeRow || activeRow.endpointId !== row.endpointId || row.connectionId === activeRow.connectionId)
  const listRef = useRef<HTMLDivElement>(null)
  const tableRef = useRef<HTMLTableElement>(null)
  const sidePaddingPx = useSidePaddingThatYields(listRef, tableRef, devices.length > 0)
  const pointerInsideRef = useRef(false)
  const stepRef = useRef<(delta: number) => boolean>(() => false)
  useLayoutEffect(() => {
    focusSelectedRef.current = () => {
      let focusDevices = devices
      let selectedRows = focusDevices.flatMap((device) => device.rows
        .filter((row) => selectedIds.includes(row.endpointId))
        .map((row) => ({ device, row })))
      let selectedDevice = focusDevices.find((device) => selectedIds.includes(device.deviceId))
      if (selectedRows.length === 0 && !selectedDevice) {
        focusDevices = buildAddressTable(panels)
        selectedRows = focusDevices.flatMap((device) => device.rows
          .filter((row) => selectedIds.includes(row.endpointId))
          .map((row) => ({ device, row })))
        selectedDevice = focusDevices.find((device) => selectedIds.includes(device.deviceId))
        if (selectedRows.length > 0 || selectedDevice) setViewState({ view: 'devices', filter: {} })
      }
      const active = selectedRows.find(({ row }) => row.connectionId === activeConnectionId)
      const target = active ?? selectedRows[0]
      if (target) {
        setViewState({ view: 'devices' })
        setQuery('')
        setCollapsed((current) => {
          if (!current.has(target.device.deviceId)) return current
          const next = new Set(current)
          next.delete(target.device.deviceId)
          return next
        })
        const panelKey = target.device.panelId ?? (target.device.panelName || target.device.deviceId)
        setCollapsedPanels((current) => {
          if (!current.has(panelKey)) return current
          const next = new Set(current)
          next.delete(panelKey)
          return next
        })
        setCollapsedButtons((current) => {
          if (!current.has(target.row.endpointId)) return current
          const next = new Set(current)
          next.delete(target.row.endpointId)
          return next
        })
        setFocusRequest({ connectionId: target.row.connectionId, deviceId: target.device.deviceId })
        return true
      }
      if (!selectedDevice) return false
      setViewState({ view: 'devices' })
      setQuery('')
      setCollapsed((current) => {
        if (!current.has(selectedDevice.deviceId)) return current
        const next = new Set(current)
        next.delete(selectedDevice.deviceId)
        return next
      })
      const panelKey = selectedDevice.panelId ?? (selectedDevice.panelName || selectedDevice.deviceId)
      setCollapsedPanels((current) => {
        if (!current.has(panelKey)) return current
        const next = new Set(current)
        next.delete(panelKey)
        return next
      })
      setFocusRequest({ deviceId: selectedDevice.deviceId })
      return true
    }
  })
  useLayoutEffect(() => {
    if (!focusRequest) return
    const target = focusRequest.connectionId
      ? listRef.current?.querySelector(`[data-connection="${CSS.escape(focusRequest.connectionId)}"]`)
      : listRef.current?.querySelector(`[data-module="${CSS.escape(focusRequest.deviceId)}"]`)
    target?.scrollIntoView({ block: 'center' })
  }, [focusRequest, searchedDevices, view, query, collapsed, collapsedPanels, collapsedButtons])
  useLayoutEffect(() => {
    stepRef.current = (delta) => {
      let index = visibleRows.findIndex((row) => row.connectionId === activeConnectionId && selectedIds.includes(row.endpointId))
      if (index < 0) index = visibleRows.findIndex((row) => selectedIds.includes(row.endpointId))
      if (index < 0) return false
      const row = visibleRows[index + delta]
      if (!row) return true
      select(row.endpointId, row.connectionId)
      listRef.current
        ?.querySelector(`[data-connection="${CSS.escape(row.connectionId)}"]`)
        ?.scrollIntoView({ block: 'nearest' })
      return true
    }
  })
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 'f' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && pointerInsideRef.current) {
        if (isKeyboardTypingTarget(event.target) || dialogOpen) return
        if (!focusSelectedRef.current()) return
        event.preventDefault()
        return
      }
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
      if (event.ctrlKey || event.metaKey || event.altKey || !pointerInsideRef.current) return
      if (isKeyboardTypingTarget(event.target) || dialogOpen) return
      if (!stepRef.current(event.key === 'ArrowDown' ? 1 : -1)) return
      // Capture phase: the app-wide arrow shortcuts must not also nudge anything.
      event.preventDefault()
      event.stopPropagation()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [dialogOpen])

  const rowClass = (selected: boolean) =>
    `cursor-pointer rounded outline-2 -outline-offset-2 outline-yellow-400 ${
      selected ? 'bg-yellow-50 outline dark:bg-yellow-900/20' : 'hover:outline-dashed'
    }`
  const issueBadge = (
    <Badge className={ISSUE_CLASS} label={t('controlAddresses.check', 'Check')} />
  )

  const addressingCells = (row: AddressTableRow) => (
    <>
      <td className="w-24 px-2 py-1" onClick={(event) => event.stopPropagation()}>
        <DebouncedTextInput
          type="text"
          aria-label={labels.channel}
          className={`${cellInputClass} tabular-nums font-medium ${row.hasIssue ? '!text-amber-600 dark:!text-amber-400' : ''}`}
          value={row.channel ?? ''}
          resetKey={row.connectionId}
          onCommit={(value) => updateAddressing(row, { channel: normalizeChannel(value) })}
        />
      </td>
      <td className="px-2 py-1.5">
        <Badge className={DIRECTION_CLASS[row.direction]} label={labels.directionLabel(row.direction)} />
      </td>
      <td className="w-44 px-2 py-1" onClick={(event) => event.stopPropagation()}>
        <DebouncedTextInput
          type="text"
          aria-label={labels.groups}
          className={cellInputClass}
          value={formatGroups(row.groups)}
          resetKey={row.connectionId}
          onCommit={(value) => {
            const groups = row.busKey && row.system !== 'knx' && row.system !== 'dali'
              ? normalizeGroups(value.split(/[,;\n]+/)) : parseGroupsInput(value)
            if (formatGroups(groups) !== formatGroups(row.groups)) updateAddressing(row, { groups })
          }}
        />
      </td>
    </>
  )

  const headers =
    view === 'devices'
      ? [t('controlAddresses.module', 'Module'), labels.channel, labels.direction, labels.groups, labels.load, labels.circuit, labels.source]
      : [labels.groups, t('controlAddresses.module', 'Module'), labels.channel, labels.direction, labels.load, labels.circuit, labels.source]

  let previousBoard: string | undefined
  return (
    <div
      ref={listRef}
      className="h-full overflow-auto pb-6"
      style={{ paddingInline: sidePaddingPx }}
      data-testid="control-address-table"
      data-documents-scroll="true"
      data-app-scroll="true"
      onMouseEnter={() => {
        pointerInsideRef.current = true
      }}
      onMouseLeave={() => {
        pointerInsideRef.current = false
      }}
    >
      <div className="sticky top-0 z-20 flex gap-2 bg-white p-2 dark:bg-gray-900">
        <label className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500" />
          <input
            type="search"
            aria-label={t('controlAddresses.search', 'Find addresses')}
            placeholder={t('controlAddresses.search', 'Find addresses')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="w-full rounded-md border border-gray-300 bg-white py-1.5 pl-8 pr-2 text-sm text-gray-800 placeholder:text-gray-500 focus:border-sky-500 focus:outline-none dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
          />
        </label>
        <select
          aria-label={t('controlAddresses.sortBy', 'Sort by')}
          value={sortBy}
          onChange={(event) => setSortBy(event.target.value as AddressTableSort)}
          className="max-w-40 rounded-md border border-gray-300 bg-white px-2 text-sm text-gray-800 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
        >
          <option value="module">{t('controlAddresses.module', 'Module')}</option>
          <option value="channel">{labels.channel}</option>
          <option value="group">{labels.groups}</option>
          <option value="connected">{labels.load}</option>
          <option value="circuit">{labels.circuit}</option>
        </select>
        <button
          type="button"
          aria-label={t('controlAddresses.focusSelected', 'Focus selected')}
          title={t('controlAddresses.focusSelected', 'Focus selected')}
          disabled={selectedIds.length === 0}
          onClick={() => focusSelectedRef.current()}
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-gray-300 bg-white px-2 text-sm text-gray-700 hover:bg-gray-100 disabled:opacity-40 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
        >
          <Target className="h-4 w-4" />
          <kbd className="rounded border border-gray-300 px-1 text-[10px] dark:border-gray-600">F</kbd>
        </button>
      </div>
      {searchedDevices.length === 0 || (view === 'groups' && groups.length === 0) ? (
        <p className="py-10 text-center text-sm text-gray-500 dark:text-gray-400">
          {searchText
            ? t('controlAddresses.noResults', 'No matches found.')
            : view === 'groups'
            ? t('controlAddresses.emptyGroups', 'No groups assigned yet.')
            : t('controlAddresses.empty', 'No modules match the filters.')}
        </p>
      ) : (
        <table ref={tableRef} className="w-full border-separate border-spacing-y-0.5 text-sm">
          <thead className="sticky top-0 z-10 bg-white text-xs text-gray-500 dark:bg-gray-900 dark:text-gray-400">
            <tr>
              {headers.map((header) => (
                <th key={header} className="px-2 py-2 text-left font-medium whitespace-nowrap">
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {view === 'devices' &&
              searchedDevices.map((device) => {
                const boardName = device.panelName ?? ''
                const boardHeader = boardName !== previousBoard
                previousBoard = boardName
                const panelKey = device.panelId ?? (boardName || device.deviceId)
                const panelOpen = !collapsedPanels.has(panelKey)
                const open = !collapsed.has(device.deviceId)
                const holdsSelection =
                  !open && device.rows.some((row) => selectedIds.includes(row.endpointId))
                const toggleLabel = open
                  ? t('controlAddresses.collapseModule', 'Collapse module')
                  : t('controlAddresses.expandModule', 'Expand module')
                const toggleButton = (
                  <button
                    type="button"
                    aria-label={toggleLabel}
                    aria-expanded={open}
                    title={toggleLabel}
                    className="-ml-1 shrink-0 rounded p-0.5 text-gray-500 hover:bg-gray-200 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-100"
                    onClick={(event) => {
                      event.stopPropagation()
                      toggle(device.deviceId)
                    }}
                  >
                    <ChevronRight className={`h-4 w-4 transition-transform ${open ? 'rotate-90' : ''}`} />
                  </button>
                )
                const details = describeAddressTableDevice(
                  { ...device, label: '', panelName: undefined },
                  labels.system,
                  labels.relay
                )
                const displayRows: Array<{ rows: AddressTableRow[]; nestedButtons: boolean }> = []
                const buttonGroups = new Map<string, AddressTableRow[]>()
                for (const row of device.rows) {
                  if (row.buttonIndex == null) {
                    displayRows.push({ rows: [row], nestedButtons: false })
                    continue
                  }
                  const rows = buttonGroups.get(row.endpointId)
                  if (rows) rows.push(row)
                  else {
                    const first = [row]
                    buttonGroups.set(row.endpointId, first)
                    displayRows.push({ rows: first, nestedButtons: false })
                  }
                }
                for (const group of displayRows) {
                  if (group.rows.length > 1) {
                    group.rows.sort((left, right) => (left.buttonIndex ?? 0) - (right.buttonIndex ?? 0))
                    group.nestedButtons = true
                  }
                }
                return (
                  <Fragment key={device.deviceId}>
                    {boardHeader && boardName && (
                      <tr>
                        <td
                          colSpan={7}
                          className="pb-1 pt-4 text-xs font-semibold uppercase tracking-wide text-gray-600 dark:text-gray-300"
                        >
                          <button
                            type="button"
                            aria-expanded={panelOpen}
                            aria-label={panelOpen
                              ? t('controlAddresses.collapsePanel', 'Collapse panel')
                              : t('controlAddresses.expandPanel', 'Expand panel')}
                            className="inline-flex items-center gap-1 rounded hover:text-gray-900 dark:hover:text-white"
                            onClick={() => togglePanel(panelKey)}
                          >
                            <ChevronRight className={`h-3.5 w-3.5 transition-transform ${panelOpen ? 'rotate-90' : ''}`} />
                            {boardName}
                          </button>
                        </td>
                      </tr>
                    )}
                    {panelOpen && <>
                    {(!open || device.rows.length === 0) && (
                      <tr
                        data-module={device.deviceId}
                        className={`cursor-pointer rounded bg-gray-50 outline-2 -outline-offset-2 outline-yellow-400 dark:bg-gray-800/60 ${
                          holdsSelection || selectedIds.includes(device.deviceId) ? 'outline' : 'hover:outline-dashed'
                        }`}
                        onClick={() => (device.rows.length > 0 ? toggle(device.deviceId) : select(device.deviceId))}
                      >
                        <td className="px-2 py-1.5 font-medium whitespace-nowrap text-gray-800 dark:text-gray-100">
                          <span className="flex items-center gap-1">
                            {device.rows.length > 0 && toggleButton}
                            {device.label}
                          </span>
                        </td>
                        <td colSpan={5} className="px-2 py-1.5 text-gray-500 dark:text-gray-400">
                          {details}
                          {device.freeChannels.length > 0 &&
                            ` · ${labels.free}: ${formatChannelList(device.freeChannels)}`}
                        </td>
                        <td className="px-2 py-1.5">{device.hasIssue && issueBadge}</td>
                      </tr>
                    )}
                    {open &&
                      displayRows.map((group, groupIndex) => {
                        if (group.nestedButtons) {
                          const first = group.rows[0]!
                          const endpoint = endpointOf(first.endpointId)
                          return (
                            <Fragment key={`buttons:${first.endpointId}`}>
                              <tr
                                data-endpoint={first.endpointId}
                                data-connection={first.connectionId}
                                data-module={groupIndex === 0 ? device.deviceId : undefined}
                                aria-selected={isRowSelected(first)}
                                className="bg-gray-50 outline-2 -outline-offset-2 outline-yellow-400 dark:bg-gray-800/60"
                                onClick={() => select(first.endpointId, first.connectionId)}
                              >
                                <td className="px-2 py-1.5 font-medium whitespace-nowrap text-gray-800 dark:text-gray-100">
                                  {groupIndex === 0 ? (
                                    <span className="flex items-center gap-1">
                                      {toggleButton}
                                      {device.label}
                                      {details && <span className="ml-1 font-normal text-gray-500 dark:text-gray-400">{details}</span>}
                                    </span>
                                  ) : null}
                                </td>
                                <td colSpan={6} className="px-2 py-1.5">
                                  <span className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      aria-expanded={!collapsedButtons.has(first.endpointId)}
                                      aria-label={collapsedButtons.has(first.endpointId)
                                        ? t('controlAddresses.expandPushbutton', 'Expand pushbutton')
                                        : t('controlAddresses.collapsePushbutton', 'Collapse pushbutton')}
                                      className="-ml-1 shrink-0 rounded p-0.5 text-gray-500 hover:bg-gray-200 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-100"
                                      onClick={(event) => {
                                        event.stopPropagation()
                                        toggleButtonGroup(first.endpointId)
                                      }}
                                    >
                                      <ChevronRight className={`h-4 w-4 transition-transform ${collapsedButtons.has(first.endpointId) ? '' : 'rotate-90'}`} />
                                    </button>
                                    <LoadCell
                                      endpoint={endpoint}
                                      label={[endpoint?.label, first.busName, first.deviceAddress].filter(Boolean).join(' · ') || first.load}
                                    />
                                  </span>
                                </td>
                              </tr>
                              {!collapsedButtons.has(first.endpointId) && group.rows.map((row) => (
                                <tr
                                  key={row.connectionId}
                                  data-endpoint={row.endpointId}
                                  data-connection={row.connectionId}
                                  aria-selected={isRowSelected(row)}
                                  className={rowClass(isRowSelected(row))}
                                  onClick={() => select(row.endpointId, row.connectionId)}
                                >
                                  <td className="py-1.5 pl-7 pr-2 text-xs text-gray-500 dark:text-gray-400">
                                    {t('endpoints.controlLink.buttonNumber', 'Button {{number}}', { number: (row.buttonIndex ?? 0) + 1 })}
                                  </td>
                                  {addressingCells(row)}
                                  <td className="px-2 py-1.5" />
                                  <td className="px-2 py-1.5 whitespace-nowrap text-gray-700 dark:text-gray-200">{row.circuit}</td>
                                  <td className="px-2 py-1.5 whitespace-nowrap">
                                    <span className="text-gray-500 dark:text-gray-400">{labels.sourceLabel(row.source)}</span>
                                    {row.hasIssue && <span className="ml-2">{issueBadge}</span>}
                                  </td>
                                </tr>
                              ))}
                            </Fragment>
                          )
                        }
                        const row = group.rows[0]!
                        return (
                          <tr
                            key={row.connectionId}
                            data-endpoint={row.endpointId}
                            data-connection={row.connectionId}
                            data-module={groupIndex === 0 ? device.deviceId : undefined}
                            aria-selected={isRowSelected(row)}
                            className={rowClass(isRowSelected(row))}
                            onClick={() => select(row.endpointId, row.connectionId)}
                          >
                            <td className={`py-1.5 pr-2 font-medium whitespace-nowrap text-gray-800 dark:text-gray-100 ${groupIndex === 0 ? 'pl-2' : 'pl-7'}`}>
                              {groupIndex === 0 ? (
                                <span className="flex items-center gap-1">
                                  {toggleButton}<span>{device.label}</span>
                                  {details && <span className="ml-1 font-normal text-gray-500 dark:text-gray-400">{details}</span>}
                                </span>
                              ) : device.label}
                            </td>
                            {addressingCells(row)}
                            <td className="max-w-[16rem] px-2 py-1.5">
                              <LoadCell endpoint={endpointOf(row.endpointId)} label={row.load} />
                            </td>
                            <td className="px-2 py-1.5 whitespace-nowrap text-gray-700 dark:text-gray-200">{row.circuit}</td>
                            <td className="px-2 py-1.5 whitespace-nowrap">
                              <span className="text-gray-500 dark:text-gray-400">{labels.sourceLabel(row.source)}</span>
                              {row.hasIssue && <span className="ml-2">{issueBadge}</span>}
                            </td>
                          </tr>
                        )
                      })}
                    {open && device.rows.length > 0 && device.freeChannels.length > 0 && (
                      <tr>
                        <td className="py-1 pl-7 pr-2 text-xs text-gray-500 dark:text-gray-400">{labels.free}</td>
                        <td colSpan={6} className="px-2 py-1 text-xs tabular-nums text-gray-500 dark:text-gray-400">
                          {formatChannelList(device.freeChannels)}
                        </td>
                      </tr>
                    )}
                    </>}
                  </Fragment>
                )
              })}
            {view === 'groups' &&
              groups.map((entry) =>
                entry.rows.map((row, index) => (
                  <tr
                    key={`${entry.group}:${row.connectionId}`}
                    data-endpoint={row.endpointId}
                    data-connection={row.connectionId}
                    aria-selected={isRowSelected(row)}
                    className={rowClass(isRowSelected(row))}
                    onClick={() => select(row.endpointId, row.connectionId)}
                  >
                    <td
                      className={`px-2 py-1.5 font-medium whitespace-nowrap tabular-nums ${
                        index === 0 ? 'text-gray-800 dark:text-gray-100' : 'text-transparent'
                      }`}
                    >
                      {entry.group}
                    </td>
                    <td className="px-2 py-1.5 whitespace-nowrap text-gray-700 dark:text-gray-200">{row.deviceLabel}</td>
                    <td className="px-2 py-1.5 font-medium tabular-nums text-gray-800 dark:text-gray-100">
                      {row.channel ?? '–'}
                    </td>
                    <td className="px-2 py-1.5">
                      <Badge className={DIRECTION_CLASS[row.direction]} label={labels.directionLabel(row.direction)} />
                    </td>
                    <td className="max-w-[16rem] px-2 py-1.5">
                      <LoadCell endpoint={endpointOf(row.endpointId)} label={row.load} />
                    </td>
                    <td className="px-2 py-1.5 whitespace-nowrap text-gray-700 dark:text-gray-200">{row.circuit}</td>
                    <td className="px-2 py-1.5 whitespace-nowrap">
                      <span className="text-gray-500 dark:text-gray-400">{labels.sourceLabel(row.source)}</span>
                      {row.hasIssue && <span className="ml-2">{issueBadge}</span>}
                    </td>
                  </tr>
                ))
              )}
          </tbody>
        </table>
      )}
    </div>
  )
}

const sectionTitleClassName = 'text-sm font-semibold text-gray-900 dark:text-white'

/** Properties of the address table: export choice, view, and filters (like the cable schedule). */
export function ControlAddressTableProperties() {
  const { t } = useTranslation()
  const assets = useProjectStore((s) => s.currentProject?.assets)
  const { panels, labels } = useAddressTableModel()
  const { view, filter } = useViewState()
  const document = controlAddressesDocument(labels.title, assets)
  const allDevices = useMemo(() => buildAddressTable(panels), [panels])
  const boards = useMemo(() => {
    const withModules = new Set(allDevices.map((device: AddressTableDevice) => device.panelId))
    return [...walkPanels(panels)].filter((panel) => withModules.has(panel.id))
  }, [allDevices, panels])
  const hasRelays = allDevices.some((device) => device.kind === 'relay')
  const views: Array<{ value: AddressTableView; label: string }> = [
    { value: 'devices', label: t('controlAddresses.viewModules', 'Modules') },
    { value: 'groups', label: labels.groups },
  ]

  return (
    <div className="space-y-5" data-testid="control-address-table-properties">
      <ExportToggle document={document} className="w-full justify-center" />

      <div className="space-y-2 border-t border-gray-200 pt-4 dark:border-gray-700">
        <h4 className={sectionTitleClassName}>{t('controlAddresses.view', 'View')}</h4>
        <div className="grid grid-cols-2 gap-1 rounded-md bg-gray-100 p-1 dark:bg-gray-800">
          {views.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={view === option.value}
              onClick={() => setViewState({ view: option.value })}
              className={`rounded px-2 py-1 text-sm ${
                view === option.value
                  ? 'bg-white font-medium text-gray-900 shadow-sm dark:bg-gray-700 dark:text-white'
                  : 'text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2 border-t border-gray-200 pt-4 dark:border-gray-700">
        <h4 className={sectionTitleClassName}>{t('controlAddresses.filters', 'Filters')}</h4>
        <CustomDropdown
          ariaLabel={t('endpoints.domotica.system', 'System')}
          value={filter.system ?? ''}
          onChange={(value) =>
            setViewState({ filter: { ...filter, system: (value || undefined) as ControlSystem | undefined } })
          }
          options={[
            { value: '', label: t('controlAddresses.allSystems', 'All systems') },
            ...CONTROL_SYSTEMS.map((system) => ({ value: system, label: labels.system(system) })),
          ]}
        />
        {boards.length > 1 && (
          <CustomDropdown
            ariaLabel={t('cableSchedule.board', 'Board')}
            value={filter.panelId ?? ''}
            onChange={(value) => setViewState({ filter: { ...filter, panelId: value || undefined } })}
            options={[
              { value: '', label: t('controlAddresses.allBoards', 'All boards') },
              ...boards.map((panel) => ({ value: panel.id, label: panel.name })),
            ]}
          />
        )}
        <label className="flex items-center gap-2 pt-1 text-sm text-gray-700 dark:text-gray-300">
          <input
            type="checkbox"
            checked={filter.issuesOnly === true}
            onChange={(event) =>
              setViewState({ filter: { ...filter, issuesOnly: event.target.checked || undefined } })
            }
            className="rounded border-gray-400"
          />
          {t('controlAddresses.issuesOnly', 'Only modules to check')}
        </label>
        {hasRelays && (
          <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
            <input
              type="checkbox"
              checked={filter.hideRelays === true}
              onChange={(event) =>
                setViewState({ filter: { ...filter, hideRelays: event.target.checked || undefined } })
              }
              className="rounded border-gray-400"
            />
            {t('controlAddresses.hideRelays', 'Hide relays')}
          </label>
        )}
      </div>
    </div>
  )
}
