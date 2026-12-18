import { useLayoutEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronRight, Plus, X } from 'lucide-react'
import { DebouncedTextInput } from '@/components/forms'
import { editProperties } from '@/handlers/properties/editProperties'
import { useDialogStore } from '@/stores/dialogStore'
import type { AddressTableDevice } from '@/lib/controlLink/addressTable'
import { addressKey, systemUsesGroups } from '@/lib/controlLink/controlAddress'
import type { ControlGroupNames } from '@/lib/controlLink/controlGroupNames'
import {
  addressingEdits,
  groupTakesMembers,
  nextGroupAddress,
  planGroupRenumber,
  resolveGroupSegment,
} from '@/lib/controlLink/controlGroupChanges'
import {
  buildControlGroupTree,
  filterControlGroupTree,
  getRowGroupSystem,
  type ControlGroupMember,
  type ControlGroupNode,
} from '@/lib/controlLink/controlGroupTree'
import type { ControlSystem, Endpoint } from '@/types/schema'

/** Keeps a dragged connection apart from the files the documents panel accepts. */
const DRAG_TYPE = 'application/x-condui-control-group'
const NUMERIC_ADDRESS = /^\d+(\/\d+){0,2}$/
const ICON_BUTTON = 'shrink-0 rounded p-0.5'
const END_SLOT = 'flex w-6 shrink-0 justify-center'
const DELETE_BUTTON = `${ICON_BUTTON} text-red-600 hover:bg-red-100 dark:text-red-400 dark:hover:bg-red-900/40`
const ADD_BUTTON = `${ICON_BUTTON} text-gray-500 hover:bg-gray-200 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-600 dark:hover:text-white`

/** The last level of an address, typed in place; the levels above are fixed by where the group is. */
function GroupRenameInput({ address, system, hasChildren, label, onDone }: {
  address: string
  system: ControlSystem
  hasChildren: boolean
  label: string
  onDone: (to: string | undefined) => void
}) {
  const slash = system === 'knx' && NUMERIC_ADDRESS.test(address) ? address.lastIndexOf('/') : -1
  const [value, setValue] = useState(address.slice(slash + 1))
  const to = resolveGroupSegment(system, address, value, hasChildren)
  // Enter or Escape ends the edit; the blur of the input leaving must not apply it a second time.
  const finished = useRef(false)
  const finish = (result: string | undefined) => {
    if (finished.current) return
    finished.current = true
    onDone(result)
  }
  return (
    <span className="flex w-20 shrink-0 items-center px-1 text-sm font-medium tabular-nums text-gray-500 dark:text-gray-400">
      {address.slice(0, slash + 1)}
      <input
        type="text"
        // eslint-disable-next-line jsx-a11y/no-autofocus -- the user just asked to type here
        autoFocus
        aria-label={label}
        aria-invalid={to == null}
        autoComplete="off"
        value={value}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => finish(to)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== 'Escape') return
          // Otherwise the same key press would also answer the merge question this may open.
          event.preventDefault()
          event.stopPropagation()
          if (event.key === 'Escape') finish(undefined)
          else if (to != null) finish(to)
        }}
        className={`w-full min-w-0 rounded border bg-white px-0.5 text-gray-900 focus:outline-none dark:bg-gray-900 dark:text-white ${to == null ? 'border-red-500' : 'border-sky-500'}`}
      />
    </span>
  )
}

export interface ControlGroupTreeProps {
  devices: AddressTableDevice[]
  /** Unfiltered: a change to a group reaches every connection, also the ones filtered out. */
  allDevices: AddressTableDevice[]
  endpointOf: (id: string) => Endpoint | undefined
  canEdit: boolean
  names: ControlGroupNames | undefined
  matches: (text: Array<string | undefined>) => boolean
  systemLabel: (system: ControlSystem) => string
  renderLoad: (row: ControlGroupMember) => ReactNode
  isSelected: (row: ControlGroupMember) => boolean
  onSelect: (row: ControlGroupMember) => void
  /** A group was added: a search would hide it. */
  onAdd: () => void
}

/** The address list by group: KNX as main / middle / group, other systems as a flat list. */
export function ControlGroupTree(props: ControlGroupTreeProps) {
  const { t } = useTranslation()
  const { devices, allDevices, canEdit, names, matches, systemLabel } = props
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set())
  const [activeKey, setActiveKey] = useState<string>()
  const [renaming, setRenaming] = useState<string>()
  const [dragged, setDragged] = useState<{ row: ControlGroupMember; system: ControlSystem; address: string }>()
  const [dropKey, setDropKey] = useState<string>()
  const openDialog = useDialogStore((state) => state.openDialog)

  // Every group of the project, whatever the filters show.
  const everything = useMemo(() => {
    const index = new Map<string, ControlGroupNode>()
    const addresses = new Map<ControlSystem, string[]>()
    const walk = (system: ControlSystem, node: ControlGroupNode) => {
      index.set(`${system}:${addressKey(node.address)}`, node)
      addresses.set(system, [...(addresses.get(system) ?? []), node.address])
      node.children.forEach((child) => walk(system, child))
    }
    for (const { system, nodes } of buildControlGroupTree(allDevices, names)) nodes.forEach((node) => walk(system, node))
    return { index, addresses }
  }, [allDevices, names])
  const addressesOf = (system: ControlSystem) => everything.addresses.get(system) ?? []

  const setName = (system: ControlSystem, address: string, name: string | null) =>
    editProperties({ actions: [{ kind: 'controlGroupName', system, address, name }] })

  /** Writes a connection's groups; a group it leaves empty stays in the list. */
  const regroup = (row: ControlGroupMember, system: ControlSystem, groups: string[]) => {
    const kept = new Set(groups.map(addressKey))
    const emptied = row.groups.filter((group) => !kept.has(addressKey(group)) &&
      names?.[system]?.[group] == null &&
      everything.index.get(`${system}:${addressKey(group)}`)?.members.every((member) => member.connectionId === row.connectionId))
    const edits = addressingEdits([{ row, patch: { groups } }], props.endpointOf)
    editProperties({
      edits,
      actions: emptied.map((address) => ({ kind: 'controlGroupName' as const, system, address, name: '' })),
    })
  }
  const without = (groups: string[], address: string) => groups.filter((group) => addressKey(group) !== addressKey(address))

  // Removing only takes the address off the connection, but it is one small click: ask first.
  const confirmRemove = (row: ControlGroupMember, system: ControlSystem, address: string) => openDialog({
    type: 'confirm',
    variant: 'danger',
    title: t('controlAddresses.removeFromGroup', 'Remove from group {{address}}', { address }),
    message: t('controlAddresses.removeFromGroupMessage', '{{connection}} no longer belongs to group {{address}}. The device itself stays in your project.', {
      connection: [row.deviceLabel, row.outputName ?? row.load].filter(Boolean).join(' · '),
      address,
    }),
    confirmLabel: t('controlAddresses.removeConfirm', 'Remove'),
    onConfirm: () => regroup(row, system, without(row.groups, address)),
  })

  const deleteGroup = (system: ControlSystem, node: ControlGroupNode) => {
    if (!node.name) {
      setName(system, node.address, null)
      return
    }
    openDialog({
      type: 'confirm',
      variant: 'danger',
      title: t('controlAddresses.deleteGroup', 'Delete group {{address}}', { address: node.address }),
      message: t('controlAddresses.deleteGroupMessage', 'Its name “{{name}}” is removed with it.', { name: node.name }),
      confirmLabel: t('controlAddresses.removeConfirm', 'Remove'),
      onConfirm: () => setName(system, node.address, null),
    })
  }

  const addGroup = (system: ControlSystem, parent?: string) => {
    const address = nextGroupAddress(addressesOf(system), system, parent)
    if (!address) return
    // Open every level above it, then select it and bring it into view.
    const parts = address.split('/')
    setClosed((current) => {
      const next = new Set(current)
      parts.slice(1).forEach((_, index) => next.delete(`${system}:${addressKey(parts.slice(0, index + 1).join('/'))}`))
      return next
    })
    const key = `${system}:${addressKey(address)}`
    setName(system, address, '')
    setActiveKey(key)
    added.current = key
    props.onAdd()
  }

  const rootRef = useRef<HTMLDivElement>(null)
  const added = useRef<string | undefined>(undefined)
  useLayoutEffect(() => {
    if (!added.current) return
    const row = rootRef.current?.querySelector(`[data-group="${CSS.escape(added.current)}"]`)
    if (!row) return
    row.scrollIntoView({ block: 'center' })
    added.current = undefined
  })

  const renumber = (system: ControlSystem, from: string, to: string) => {
    const apply = () => editProperties({ actions: [{ kind: 'controlGroupRenumber', system, from, to }] })
    const { conflicts } = planGroupRenumber(allDevices, names, system, from, to)
    if (conflicts.length === 0) {
      apply()
      return
    }
    openDialog({
      type: 'confirm',
      variant: 'warning',
      title: t('controlAddresses.mergeTitle', 'Merge groups?'),
      message: t('controlAddresses.mergeMessage', 'The names are merged too:\n{{names}}', {
        names: conflicts.map((conflict) => `${conflict.address}: ${conflict.name}`).join('\n'),
      }),
      confirmLabel: t('controlAddresses.mergeConfirm', 'Merge'),
      onConfirm: apply,
    })
  }

  const systems = useMemo(() => buildControlGroupTree(devices, names), [devices, names])
  const shown = systems
    .map((entry) => ({ ...entry, nodes: filterControlGroupTree(entry.nodes, matches) }))
    .filter((entry) => entry.nodes.length > 0)
  // A system without any group yet still needs its heading, to add the first one.
  if (canEdit) {
    for (const device of devices) {
      const system = device.system
      if (system && systemUsesGroups(system) && !systems.some((entry) => entry.system === system) &&
        !shown.some((entry) => entry.system === system)) shown.push({ system, nodes: [] })
    }
  }
  const toggle = (key: string) => setClosed((current) => {
    const next = new Set(current)
    if (!next.delete(key)) next.add(key)
    return next
  })

  if (shown.length === 0) {
    return <p className="py-10 text-center text-sm text-gray-500 dark:text-gray-400">{t('controlAddresses.emptyGroups', 'No groups assigned yet.')}</p>
  }

  const renderNode = (system: ControlSystem, node: ControlGroupNode, depth: number): ReactNode => {
    const key = `${system}:${addressKey(node.address)}`
    const expandable = node.children.length > 0 || node.members.length > 0
    const open = !closed.has(key)
    const full = everything.index.get(key) ?? node
    const takesMembers = groupTakesMembers(system, full, addressesOf(system))
    const parts = node.address.split('/').length
    const canAddChild = canEdit && system === 'knx' && NUMERIC_ADDRESS.test(node.address) && full.members.length === 0 &&
      (parts === 1 || (parts === 2 && (full.children.length > 0 || addressesOf(system).some((address) => address.split('/').length === 3))))
    const canDelete = canEdit && full.members.length === 0 && full.children.length === 0 && names?.[system]?.[node.address] != null
    const dropHandlers = {
      onDragOver: (event: DragEvent) => {
        if (!dragged || dragged.system !== system || !takesMembers || dragged.address === node.address) return
        event.preventDefault()
        event.stopPropagation()
        event.dataTransfer.dropEffect = 'move'
        setDropKey(key)
      },
      onDragLeave: (event: DragEvent) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropKey(undefined)
      },
      onDrop: (event: DragEvent) => {
        if (!dragged || dragged.system !== system || !takesMembers) return
        event.preventDefault()
        event.stopPropagation()
        const rest = without(dragged.row.groups, dragged.address)
        regroup(dragged.row, system, [...without(rest, node.address), node.address])
        setDragged(undefined)
        setDropKey(undefined)
      },
    }
    const deleteButton = (
      <button
        type="button"
        aria-label={t('controlAddresses.deleteGroup', 'Delete group {{address}}', { address: node.address })}
        title={t('controlAddresses.deleteGroup', 'Delete group {{address}}', { address: node.address })}
        className={DELETE_BUTTON}
        onClick={() => deleteGroup(system, full)}
      >
        <X className="h-3.5 w-3.5" />
      </button>
    )
    const dropClass = dropKey === key ? 'outline-dashed outline-2 -outline-offset-2 outline-sky-500' : ''
    const candidates = devices.flatMap((device) => device.rows
      .filter((row) => !row.busKey && getRowGroupSystem(row, device) === system &&
        !row.groups.some((group) => addressKey(group) === addressKey(node.address)))
      .map((row) => ({ ...row, deviceLabel: device.label })))
    // Until it has a description of its own, an unnamed group hints at what it switches.
    const switched = [...new Set(node.members.flatMap((row) => (row.direction === 'output' && row.outputName ? [row.outputName] : [])))]
    return (
      <li key={key}>
        <div {...dropHandlers} data-group={key} className={`flex items-center gap-2 rounded py-0.5 pr-2 hover:bg-gray-100 dark:hover:bg-gray-700/70 ${activeKey === key ? 'bg-sky-50 dark:bg-sky-900/30' : ''} ${dropClass}`} style={{ paddingLeft: depth * 16 }}>
          <button
            type="button"
            aria-expanded={expandable ? open : undefined}
            aria-label={node.address}
            disabled={!expandable}
            onClick={() => toggle(key)}
            className="shrink-0 rounded p-0.5 text-gray-500 disabled:opacity-0"
          >
            <ChevronRight className={`h-4 w-4 transition-transform ${open ? 'rotate-90' : ''}`} />
          </button>
          {renaming === key ? (
            <GroupRenameInput
              address={node.address}
              system={system}
              hasChildren={full.children.length > 0}
              label={t('controlAddresses.renameGroup', 'Number of group {{address}}', { address: node.address })}
              onDone={(to) => {
                setRenaming(undefined)
                if (to != null && to !== node.address) renumber(system, node.address, to)
              }}
            />
          ) : <button
            type="button"
            aria-pressed={activeKey === key}
            title={canEdit ? t('controlAddresses.renameHint', 'Double-click to change the number') : node.address}
            onClick={(event) => {
              if (event.detail <= 1) setActiveKey(activeKey === key ? undefined : key)
            }}
            onDoubleClick={() => {
              if (!canEdit) return
              setActiveKey(undefined)
              setRenaming(key)
            }}
            className={`w-20 shrink-0 truncate rounded px-1 text-left text-sm font-medium tabular-nums ${activeKey === key
              ? 'bg-sky-100 text-sky-900 dark:bg-sky-900/60 dark:text-sky-100'
              : 'text-gray-800 hover:bg-gray-100 dark:text-gray-100 dark:hover:bg-gray-800'}`}
          >
            {node.address}
          </button>}
          <DebouncedTextInput
            type="text"
            aria-label={t('controlAddresses.groupDescription', 'Description of {{address}}', { address: node.address })}
            placeholder={switched.join(', ') || t('controlAddresses.addDescription', 'Add a description')}
            // Browsers and password managers must not offer the user's own name here.
            autoComplete="off"
            data-1p-ignore
            data-lpignore="true"
            readOnly={!canEdit}
            value={node.name}
            resetKey={key}
            onCommit={(name) => setName(system, node.address, name)}
            className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-sm text-gray-800 placeholder:text-gray-400 hover:border-gray-300 focus:border-sky-500 focus:outline-none dark:text-gray-100 dark:hover:border-gray-600"
          />
          {canAddChild && canDelete && deleteButton}
          {/* One column for the count, the plus and the cross, so they line up down the list. */}
          <span className={END_SLOT}>
            {node.members.length > 0 ? (
              <span
                className="text-xs tabular-nums text-gray-500 dark:text-gray-400"
                title={t('controlAddresses.connectionCount', 'Connections in this group: {{count}}', { count: node.members.length })}
              >
                {node.members.length}
              </span>
            ) : canAddChild ? (
              <button
                type="button"
                aria-label={t('controlAddresses.addGroupIn', 'Add a group in {{address}}', { address: node.address })}
                title={t('controlAddresses.addGroupIn', 'Add a group in {{address}}', { address: node.address })}
                className={ADD_BUTTON}
                onClick={() => addGroup(system, node.address)}
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            ) : canDelete ? deleteButton : null}
          </span>
        </div>
        {open && node.members.length > 0 && (
          <ul {...dropHandlers} className={`rounded ${dropClass}`} style={{ paddingLeft: depth * 16 + 28 }}>
            {node.members.map((row) => (
              <li
                key={row.connectionId}
                data-endpoint={row.endpointId}
                data-connection={row.connectionId}
                draggable={canEdit}
                onDragStart={(event) => {
                  event.dataTransfer.setData(DRAG_TYPE, row.connectionId)
                  event.dataTransfer.effectAllowed = 'move'
                  setDragged({ row, system, address: node.address })
                }}
                onDragEnd={() => {
                  setDragged(undefined)
                  setDropKey(undefined)
                }}
                className={`${canEdit ? 'cursor-grab' : ''} flex items-center gap-3 rounded px-2 py-1 text-sm ${props.isSelected(row) ? 'bg-sky-50 dark:bg-sky-900/30' : 'hover:bg-gray-100 dark:hover:bg-gray-700/70'}`}
              >
                <button
                  type="button"
                  aria-current={props.isSelected(row) || undefined}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  onClick={() => props.onSelect(row)}
                >
                  <span className="min-w-0 max-w-[16rem] flex-1">{props.renderLoad(row)}</span>
                  <span className="shrink-0 tabular-nums text-gray-500 dark:text-gray-400">
                    {[row.deviceLabel, row.channel].filter(Boolean).join(' · ')}
                  </span>
                </button>
                {canEdit && <span className={END_SLOT}><button
                  type="button"
                  aria-label={t('controlAddresses.removeFromGroup', 'Remove from group {{address}}', { address: node.address })}
                  title={t('controlAddresses.removeFromGroup', 'Remove from group {{address}}', { address: node.address })}
                  className={DELETE_BUTTON}
                  onClick={() => confirmRemove(row, system, node.address)}
                >
                  <X className="h-3.5 w-3.5" />
                </button></span>}
              </li>
            ))}
          </ul>
        )}
        {/* Only an address that is a group itself takes members: a main or middle group just holds others. */}
        {canEdit && activeKey === key && takesMembers && candidates.length > 0 && (
          <div style={{ paddingLeft: depth * 16 + 36 }}>
            <select
              aria-label={t('controlAddresses.addToGroup', 'Add to this group')}
              value=""
              onChange={(event) => {
                const row = candidates.find((candidate) => candidate.connectionId === event.target.value)
                if (row) regroup(row, system, [...row.groups, node.address])
              }}
              className="max-w-full rounded border border-transparent bg-transparent py-0.5 text-xs text-sky-700 hover:border-gray-300 dark:bg-gray-900 dark:text-sky-300"
            >
              <option value="">{t('controlAddresses.addToGroup', 'Add to this group')}</option>
              {candidates.map((row) => (
                <option key={row.connectionId} value={row.connectionId}>
                  {[row.deviceLabel, row.channel, row.outputName ?? row.load].filter(Boolean).join(' · ')}
                </option>
              ))}
            </select>
          </div>
        )}
        {open && node.children.length > 0 && <ul>{node.children.map((child) => renderNode(system, child, depth + 1))}</ul>}
      </li>
    )
  }

  return (
    <div ref={rootRef} className="max-w-xl space-y-4 px-2" data-testid="control-group-tree">
      {shown.map(({ system, nodes }) => (
        <section key={system}>
          <div className="flex items-center gap-1 py-1">
            <h4 className="text-xs font-semibold text-gray-500 dark:text-gray-400">{systemLabel(system)}</h4>
            {canEdit && (
              <button
                type="button"
                aria-label={t('controlAddresses.addGroup', 'Add a group')}
                title={t('controlAddresses.addGroup', 'Add a group')}
                className={ADD_BUTTON}
                onClick={() => addGroup(system)}
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <ul>{nodes.map((node) => renderNode(system, node, 0))}</ul>
        </section>
      ))}
    </div>
  )
}
