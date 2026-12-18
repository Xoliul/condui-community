/* eslint-disable react-refresh/only-export-components */
import { useCallback, useMemo, useRef, useId } from 'react'
import { EyeOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useUIStore } from '@/stores/uiStore'
import { useProjectStore, type ProjectState } from '@/stores/projectStore'
import { useSettingsStore } from '@/stores/settingsStore'
import { runProjectCommand } from '@/stores/liveProjectCommandSession'
import { useThemeColors } from '@/lib/theme/hooks'
import CustomDropdown from '@/components/common/CustomDropdown'
import {
  MIN_SYMBOL_SCALE,
  MAX_SYMBOL_SCALE,
  DEFAULT_SYMBOL_SIZE_CM,
} from '@/constants/planConstants'
import { resolveSitplanSymbolScale } from '@/lib/plan/sitplanSymbolMetrics'
import type { PlanVisibilityState } from '@/types/ui'
import type { PlanWiringVisibility } from '@/types/schema'
import { resolvePlanWiringVisibility } from '@/lib/plan/planWiring'
import { selectProjectPlanWiringProjection } from '@/lib/projectV2/planWiring'
import { selectProjectElectricalPanels } from '@/lib/projectV2/electrical'
import { getPanelDisplayName } from '@/utils/panelNames'
import { clamp } from '@/lib/geometry'
import { openHiddenSituationPlanDialogForFloor } from '@/components/plan/openHiddenSituationPlanDialog'
import { isCableRoutesEnabled } from '@/lib/cableRouting/availability'
import { PlanWireStyleButtons } from '@/components/cableRouting/PlanWireStyleButtons'
import { planCategoryColor, planWireColors } from '@/lib/plan/planColors'
import { PLAN_WIRE_CATEGORIES } from '@/lib/cableRouting/planWireCategoryVisibility'
import { isVirtualPanel } from '@/lib/supplyTaps/virtualPanel'
import { VisibilityEyeButton, VisibilityTile } from '@/components/plan/SitplanVisibilityControls'
import { SYMBOL_CATEGORY_ICONS, WIRE_CATEGORY_ICONS } from '@/components/plan/sitplanVisibilityIcons'

import {
  getSymbolCategory,
  SITPLAN_CATEGORY_VISIBILITY_KEYS,
  type SitplanSymbolCategory,
} from '@/lib/plan/symbolCategories'
export { getSymbolCategory, type SitplanSymbolCategory } from '@/lib/plan/symbolCategories'
function EyeIcon({
  className,
  colors,
}: {
  className?: string
  colors: ReturnType<typeof useThemeColors>
}) {
  const fill = colors.gray700
  return (
    <svg
      className={className}
      xmlns="http://www.w3.org/2000/svg"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke={fill}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

const TELECOM_TILE_ICON = '/symbols/telecom/data_outlet_utp_icon.svg'

const defaultVisibility: PlanVisibilityState = {
  allVisible: true,
  groundPlansVisible: true,
  groundPlansOpacity: 100,
  labelsVisible: true,
  symbolsVisible: true,
  symbolSizeCm: DEFAULT_SYMBOL_SIZE_CM,
  socketsVisible: true,
  lightsVisible: true,
  switchesVisible: true,
  panelsVisible: true,
  fixedAppliancesVisible: true,
  dcVisible: true,
  energyConversionVisible: true,
  earthingVisible: true,
  otherVisible: true,
  telecomVisible: true,
}

export default function SitplanVisibilityPanel({
  readOnly = false,
  wireToolActive = false,
}: {
  readOnly?: boolean
  wireToolActive?: boolean
}) {
  const { t } = useTranslation()
  const pickerId = useId()
  const pickerGesture = useRef(0)
  const theme = useSettingsStore((state) => state.theme)
  const planVisibility = useUIStore((s) => s.planVisibility)
  const setPlanVisibility = useUIStore((s) => s.setPlanVisibility)
  const setHover = useUIStore((s) => s.setHover)
  const clearHover = useUIStore((s) => s.clearHover)
  const activeFloorId = useUIStore((s) => s.activeFloorId)
  const sitplanPanelFilterId = useUIStore((s) => s.sitplanPanelFilterId)
  const setSitplanPanelFilterId = useUIStore((s) => s.setSitplanPanelFilterId)
  const syncSitplanFilterWithPanelView = useUIStore((s) => s.syncSitplanFilterWithPanelView)
  const panelIsInLayout = useUIStore((s) =>
    s.viewportLayout.panels.some((p) => p.canvas === 'panel')
  )
  const getPlacementsByFloor = useProjectStore((s: ProjectState) => s.getPlacementsByFloor)
  const getEndpointById = useProjectStore((s: ProjectState) => s.getEndpointById)
  const getTrunkDeviceById = useProjectStore((s: ProjectState) => s.getTrunkDeviceById)
  const currentProject = useProjectStore((s: ProjectState) => s.currentProject)
  const getFloorById = useProjectStore((s: ProjectState) => s.getFloorById)
  const planWiring = useMemo(
    () => (currentProject ? selectProjectPlanWiringProjection(currentProject) : undefined),
    [currentProject]
  )
  const planWiringVisibility = useMemo(() => resolvePlanWiringVisibility(planWiring), [planWiring])
  const useWireToolVisibility = wireToolActive && isCableRoutesEnabled()
  const wiresVisible = useWireToolVisibility
    ? planWiringVisibility.wireToolWiresVisible !== false
    : planWiringVisibility.wiresVisible
  const setPlanWiringVisibility = useCallback(
    (updates: Partial<PlanWiringVisibility>) => {
      if (readOnly) return
      runProjectCommand('plan.setWiringVisibility', updates, {
        label: 'change plan wire visibility',
      })
    },
    [readOnly]
  )

  const colors = useThemeColors()
  const isDark = theme.mode === 'dark'

  // The store getters are stable and read state at call time, so key these memos on the
  // subscribed project to recompute after placement or floor edits.
  const placements = useMemo(() => {
    if (!activeFloorId || !currentProject) return []
    return getPlacementsByFloor(activeFloorId)
  }, [activeFloorId, currentProject, getPlacementsByFloor])
  const activeFloor = useMemo(
    () => (activeFloorId && currentProject ? getFloorById(activeFloorId) : undefined),
    [activeFloorId, currentProject, getFloorById]
  )
  const groundPlanOpacity = activeFloor?.planImageOpacity ?? planVisibility.groundPlansOpacity
  const symbolScale = clamp(resolveSitplanSymbolScale(activeFloor), MIN_SYMBOL_SCALE, MAX_SYMBOL_SCALE)

  /** Keep endpoint hover links and add the physical placements of other symbol owners. */
  const hoverByCategory = useMemo(() => {
    const map = new Map<SitplanSymbolCategory, { endpointIds: string[]; placementIds: string[] }>()
    const cats: SitplanSymbolCategory[] = [
      'sockets',
      'lights',
      'switches',
      'panels',
      'fixedAppliances',
      'dc',
      'energyConversion',
      'earthing',
      'other',
    ]
    cats.forEach((category) => map.set(category, { endpointIds: [], placementIds: [] }))
    placements.forEach((placement) => {
      const endpoint = placement.endpointId ? getEndpointById(placement.endpointId) : undefined
      const trunkDevice = placement.trunkDeviceId
        ? getTrunkDeviceById(placement.trunkDeviceId)?.device
        : undefined
      const symbol = placement.isEarthing
        ? 'earthing'
        : placement.junctionPanelLabel != null
          ? 'junction_panel'
          : placement.enclosureId != null
            ? 'panel_distribution'
            : (endpoint?.symbol ?? trunkDevice?.symbol)
      const category = symbol ? getSymbolCategory(symbol) : null
      if (!category) return
      const preview = map.get(category)!
      if (endpoint) preview.endpointIds.push(endpoint.id)
      else preview.placementIds.push(placement.id)
    })
    return map
  }, [placements, getEndpointById, getTrunkDeviceById])

  const handleHoverCategory = useCallback(
    (category: SitplanSymbolCategory | null) => {
      if (!category) {
        clearHover()
        return
      }
      const preview = hoverByCategory.get(category)
      setHover({
        type: 'endpoint',
        ids: [...new Set(preview?.endpointIds ?? [])],
        ...(preview?.placementIds.length ? { planPlacementIds: preview.placementIds } : {}),
      })
    },
    [hoverByCategory, setHover, clearHover]
  )

  const setAll = useCallback(
    (on: boolean) => {
      setPlanVisibility({
        allVisible: on,
        groundPlansVisible: on,
        labelsVisible: on,
        symbolsVisible: on,
        socketsVisible: on,
        lightsVisible: on,
        switchesVisible: on,
        panelsVisible: on,
        fixedAppliancesVisible: on,
        dcVisible: on,
        energyConversionVisible: on,
        earthingVisible: on,
        otherVisible: on,
        telecomVisible: on,
      })
      setPlanWiringVisibility(
        useWireToolVisibility
          ? { wireToolWiresVisible: on, wireToolCategoriesVisible: {} }
          : {
              wiresVisible: on,
              lightingVisible: on,
              socketsVisible: on,
              otherVisible: on,
              ...(isCableRoutesEnabled()
                ? { homeRunsVisible: on, branchFeedsVisible: on, supplyVisible: on }
                : {}),
            }
      )
    },
    [setPlanVisibility, setPlanWiringVisibility, useWireToolVisibility]
  )


  const symbolsDisabled = !planVisibility.symbolsVisible
  const wiresDisabled = !wiresVisible
  const colorCoded = planWiringVisibility.colorCoded === true
  // Reuse same labels as symbol library categories / symbol names
  const subSymbolKeys: { key: SitplanSymbolCategory; labelKey: string }[] = [
    { key: 'sockets', labelKey: 'symbols.categories.outlets' },
    { key: 'lights', labelKey: 'symbols.categories.lighting' },
    { key: 'switches', labelKey: 'symbols.categories.switches' },
    { key: 'panels', labelKey: 'symbols.panel_distribution' },
    { key: 'fixedAppliances', labelKey: 'symbols.categories.appliances' },
    { key: 'dc', labelKey: 'wireLegend.dc' },
    { key: 'energyConversion', labelKey: 'symbols.categories.energyConversion' },
    { key: 'earthing', labelKey: 'wireLegend.earthing' },
    { key: 'other', labelKey: 'wireLegend.other' },
  ]

  const wireColorByCategory = planWireColors(planWiringVisibility.symbolColors)
  const wireItems: {
    key: string
    label: string
    icon: string
    color: string
    checked: boolean
    onChange: (checked: boolean) => void
  }[] = useWireToolVisibility
    ? PLAN_WIRE_CATEGORIES.map((category) => ({
        key: category,
        label: t(`wireLegend.${category}`),
        icon: WIRE_CATEGORY_ICONS[category],
        color: wireColorByCategory[category],
        checked: planWiringVisibility.wireToolCategoriesVisible?.[category] !== false,
        onChange: (checked: boolean) =>
          setPlanWiringVisibility({
            wireToolCategoriesVisible: {
              ...planWiringVisibility.wireToolCategoriesVisible,
              [category]: checked,
            },
          }),
      }))
    : [
        {
          key: 'lightingVisible' as const,
          label: t('sitplanVisibility.wiresLighting'),
          icon: WIRE_CATEGORY_ICONS.lighting,
          color: wireColorByCategory.lighting,
        },
        {
          key: 'socketsVisible' as const,
          label: t('sitplanVisibility.wiresSockets'),
          icon: WIRE_CATEGORY_ICONS.sockets,
          color: wireColorByCategory.sockets,
        },
        {
          key: 'otherVisible' as const,
          label: t('sitplanVisibility.wiresOther'),
          icon: WIRE_CATEGORY_ICONS.other,
          color: wireColorByCategory.other,
        },
        ...(isCableRoutesEnabled()
          ? [
              {
                key: 'homeRunsVisible' as const,
                label: t('sitplanVisibility.wiresHomeRuns', 'From board'),
                icon: WIRE_CATEGORY_ICONS.feeders,
                color: wireColorByCategory.feeders,
              },
              {
                key: 'branchFeedsVisible' as const,
                label: t('sitplanVisibility.wiresBranchFeeds', 'Between branches'),
                icon: '/symbols/junction/junction_box.svg',
                color: wireColorByCategory.other,
              },
              {
                key: 'supplyVisible' as const,
                label: t('sitplanVisibility.wiresSupply', 'Supply and earthing'),
                icon: WIRE_CATEGORY_ICONS.supply,
                color: wireColorByCategory.supply,
              },
            ]
          : []),
      ].map((item) => ({
        key: item.key,
        label: item.label,
        icon: item.icon,
        color: item.color,
        checked:
          item.key === 'supplyVisible'
            ? planWiringVisibility.supplyVisible !== false
            : Boolean(planWiringVisibility[item.key]),
        onChange: (checked: boolean) => setPlanWiringVisibility({ [item.key]: checked }),
      }))

  const anythingHidden =
    !planVisibility.groundPlansVisible ||
    !planVisibility.labelsVisible ||
    !planVisibility.symbolsVisible ||
    !wiresVisible ||
    subSymbolKeys.some(({ key }) => planVisibility[SITPLAN_CATEGORY_VISIBILITY_KEYS[key]] === false) ||
    planVisibility.telecomVisible === false ||
    wireItems.some((item) => !item.checked)

  const bg = isDark ? 'bg-gray-800 border-gray-600' : 'bg-white border-gray-200'
  const text = isDark ? 'text-gray-200' : 'text-gray-800'
  const muted = isDark ? 'text-gray-400' : 'text-gray-500'
  const divider = 'border-t border-gray-200 dark:border-gray-700'

  const panels = useMemo(
    () => (currentProject ? selectProjectElectricalPanels(currentProject) : []),
    [currentProject]
  )

  const hiddenItemCount = useMemo(
    () => activeFloor?.hiddenSitplanPlacementIds?.length ?? 0,
    [activeFloor]
  )

  const flattenedPanels: Array<{ id: string; name: string }> = useMemo(() => {
    function flattenPanels(
      localPanels: typeof panels,
      prefix = ''
    ): Array<{ id: string; name: string }> {
      const out: Array<{ id: string; name: string }> = []
      for (const p of localPanels) {
        if (isVirtualPanel(p)) continue
        const display = getPanelDisplayName(p, currentProject)
        const name = prefix ? `${prefix} / ${display}` : display
        out.push({ id: p.id, name })
        if (p.subPanels?.length) out.push(...flattenPanels(p.subPanels, name))
      }
      return out
    }
    return flattenPanels(panels)
  }, [panels, currentProject])

  return (
    <div
      className={`flex w-[280px] max-w-full flex-col rounded-md border shadow-lg ${bg}`}
      role="region"
      aria-label={t('sitplanVisibility.title')}
    >
      <div className={`flex items-center gap-2 px-3 py-2 ${text}`}>
        <EyeIcon colors={colors} />
        <span className="flex-1 text-sm font-medium">{t('sitplanVisibility.title')}</span>
        {anythingHidden && (
          <button
            type="button"
            disabled={readOnly}
            onClick={() => setAll(true)}
            className="text-xs font-medium text-sky-700 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500 disabled:opacity-50 dark:text-sky-300"
          >
            {t('sitplanVisibility.showAll')}
          </button>
        )}
      </div>

      <div id="sitplan-visibility-content" className="space-y-3 px-3 pb-3">
        <button
          type="button"
          aria-label={t('sitplanVisibility.colors')}
          aria-pressed={colorCoded}
          disabled={readOnly}
          onClick={() => runProjectCommand('plan.setColors', { enabled: !colorCoded })}
          className={`flex h-8 w-full items-center justify-center gap-2 rounded-md border text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500 disabled:cursor-default disabled:opacity-50 ${
            colorCoded
              ? 'border-sky-400 bg-sky-100 text-sky-800 dark:border-sky-600 dark:bg-sky-900/50 dark:text-sky-100'
              : 'border-gray-300 text-gray-600 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700'
          }`}
        >
          <span className="flex gap-0.5" aria-hidden="true">
            {(['sockets', 'lights', 'fixedAppliances', 'energyConversion'] as const).map((key) => (
              <span
                key={key}
                className={`h-2 w-2 rounded-full ${colorCoded ? '' : 'bg-gray-400 dark:bg-gray-500'}`}
                style={
                  colorCoded
                    ? { backgroundColor: planCategoryColor(key, planWiringVisibility.symbolColors) }
                    : undefined
                }
              />
            ))}
          </span>
          {t('sitplanVisibility.colors')}
        </button>

        {/* Ground plan */}
        <div className={`flex items-center gap-2 pt-3 ${divider} ${text}`}>
          <span className="w-[84px] shrink-0 text-sm font-medium">
            {t('sitplanVisibility.groundPlans')}
          </span>
          <input
            type="range"
            min="0"
            max="100"
            value={groundPlanOpacity}
            aria-label={t('sitplanVisibility.opacity')}
            disabled={!planVisibility.groundPlansVisible}
            onChange={(e) => {
              const value = Number(e.target.value)
              setPlanVisibility({ groundPlansOpacity: value })
              if (!readOnly && activeFloorId) {
                runProjectCommand(
                  'plan.transformBackground',
                  { floorId: activeFloorId, opacity: value },
                  { historyGroup: `plan-background-opacity:${activeFloorId}` }
                )
              }
            }}
            className="h-1.5 min-w-0 flex-1 appearance-none rounded bg-gray-300 dark:bg-gray-600"
          />
          <span className={`w-8 shrink-0 text-right text-xs ${muted}`}>{groundPlanOpacity}%</span>
          <VisibilityEyeButton
            label={t('sitplanVisibility.groundPlans')}
            checked={planVisibility.groundPlansVisible}
            onChange={(checked) => setPlanVisibility({ groundPlansVisible: checked })}
          />
        </div>

        {/* Symbols and labels */}
        <div className={`pt-3 ${divider} ${text}`}>
          <div className="flex items-center gap-2">
            <span className="w-[84px] shrink-0 text-sm font-medium">
              {t('sitplanVisibility.symbols')}
            </span>
            <input
              type="range"
              min={MIN_SYMBOL_SCALE}
              max={MAX_SYMBOL_SCALE}
              step={0.05}
              value={symbolScale}
              onChange={(e) => {
                const value = Number(e.target.value)
                if (!readOnly && activeFloorId) {
                  runProjectCommand(
                    'plan.setSymbolSize',
                    { floorId: activeFloorId, scale: value },
                    {
                      label: 'change plan symbol size',
                      historyGroup: `plan-symbol-size:${activeFloorId}`,
                    }
                  )
                }
              }}
              className="h-1.5 min-w-0 flex-1 appearance-none rounded bg-gray-300 dark:bg-gray-600"
              aria-label={t('sitplanVisibility.symbolSize')}
              title={t('sitplanVisibility.symbolSize')}
              disabled={symbolsDisabled}
            />
            <span className={`w-8 shrink-0 text-right text-xs ${muted}`}>
              {Math.round(symbolScale * 100)}%
            </span>
            <VisibilityEyeButton
              label={t('sitplanVisibility.symbols')}
              checked={planVisibility.symbolsVisible}
              onChange={(checked) => setPlanVisibility({ symbolsVisible: checked })}
            />
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span className="flex-1 text-sm font-medium">{t('sitplanVisibility.labels')}</span>
            <VisibilityEyeButton
              label={t('sitplanVisibility.labels')}
              checked={planVisibility.labelsVisible}
              onChange={(checked) => setPlanVisibility({ labelsVisible: checked })}
            />
          </div>
          <div
            className="mt-2 grid grid-cols-5 gap-1.5"
            role="group"
            aria-label={t('sitplanVisibility.symbols')}
          >
            {subSymbolKeys.map(({ key, labelKey }) => {
              const color = colorCoded
                ? planCategoryColor(key, planWiringVisibility.symbolColors)
                : undefined
              return (
                <VisibilityTile
                  key={key}
                  label={t(labelKey)}
                  icon={SYMBOL_CATEGORY_ICONS[key]}
                  checked={planVisibility[SITPLAN_CATEGORY_VISIBILITY_KEYS[key]] !== false}
                  disabled={symbolsDisabled}
                  color={color}
                  pickerLabel={t('sitplanVisibility.symbolColor', { category: t(labelKey) })}
                  pickerDisabled={readOnly}
                  onChange={(checked) =>
                    setPlanVisibility({ [SITPLAN_CATEGORY_VISIBILITY_KEYS[key]]: checked })
                  }
                  onPickColor={(value) =>
                    runProjectCommand(
                      'plan.setColors',
                      { colors: { [key]: value } },
                      { historyGroup: `${pickerId}:${key}:${pickerGesture.current}` }
                    )
                  }
                  onPickerFocus={() => {
                    pickerGesture.current += 1
                  }}
                  onHover={(hovering) => handleHoverCategory(hovering ? key : null)}
                />
              )
            })}
            <VisibilityTile
              label={t('sitplanVisibility.telecom')}
              icon={TELECOM_TILE_ICON}
              checked={planVisibility.telecomVisible !== false}
              disabled={symbolsDisabled}
              color={colorCoded ? planCategoryColor('other', planWiringVisibility.symbolColors) : undefined}
              onChange={(checked) => setPlanVisibility({ telecomVisible: checked })}
            />
          </div>
        </div>

        {/* Wiring */}
        <div className={`pt-3 ${divider} ${text}`}>
          <div className="flex items-center gap-2">
            <span className="flex-1 text-sm font-medium">{t('sitplanVisibility.wires')}</span>
            <div className={wiresDisabled ? 'pointer-events-none opacity-50' : ''}>
              <PlanWireStyleButtons
                iconOnly
                value={planWiringVisibility.defaultStyle}
                disabled={readOnly || wiresDisabled}
                onChange={(style) => setPlanWiringVisibility({ defaultStyle: style })}
              />
            </div>
            <VisibilityEyeButton
              label={t('sitplanVisibility.wires')}
              checked={wiresVisible}
              disabled={readOnly}
              onChange={(checked) =>
                setPlanWiringVisibility(
                  useWireToolVisibility
                    ? { wireToolWiresVisible: checked }
                    : { wiresVisible: checked }
                )
              }
            />
          </div>
          <div
            className="mt-2 grid grid-cols-5 gap-1.5"
            role="group"
            aria-label={t('sitplanVisibility.wires')}
          >
            {wireItems.map((item) => (
              <VisibilityTile
                key={item.key}
                label={item.label}
                icon={item.icon}
                checked={item.checked}
                disabled={readOnly || wiresDisabled}
                color={colorCoded ? item.color : undefined}
                wire
                onChange={item.onChange}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Panel filter (previously in PlanCanvas top bar) */}
      <div className={`space-y-2 px-3 pb-3 pt-3 ${divider}`}>
        <div className="flex items-center justify-between">
          <span className={`text-xs font-medium ${text}`}>{t('panelFilter.title')}</span>
        </div>
        <CustomDropdown
          value={sitplanPanelFilterId ?? ''}
          onChange={(nextValue) => setSitplanPanelFilterId(nextValue || null)}
          options={[
            { value: '', label: t('panelFilter.allPanels') },
            ...flattenedPanels.map((p) => ({ value: p.id, label: p.name })),
          ]}
          className="w-full text-xs border border-gray-300 dark:border-gray-600 rounded px-2 py-1 bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
          placeholder={t('panelFilter.title')}
        />
        {panelIsInLayout && (
          <label className={`flex items-center gap-1.5 text-xs ${muted}`}>
            <input
              type="checkbox"
              checked={syncSitplanFilterWithPanelView}
              onChange={(e) =>
                useUIStore.getState().setSyncSitplanFilterWithPanelView(e.target.checked)
              }
              className="rounded"
            />
            {t('panelFilter.syncWithPanelView')}
          </label>
        )}
      </div>

      {hiddenItemCount > 0 && (
        <div className="px-3 pb-3">
          <button
            type="button"
            disabled={readOnly}
            onClick={() => {
              if (!activeFloorId) return
              openHiddenSituationPlanDialogForFloor(
                activeFloorId,
                t,
                t('hiddenItemsDialog.manageHidden', 'Manage hidden')
              )
            }}
            className="flex h-8 w-full items-center gap-2 rounded-md border border-sky-400 bg-sky-50 px-2.5 text-left text-xs font-medium text-sky-900 transition-colors hover:bg-sky-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500 disabled:cursor-default disabled:opacity-50 dark:border-sky-600 dark:bg-sky-900/40 dark:text-sky-100 dark:hover:bg-sky-900/60"
          >
            <EyeOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="flex-1">{t('hiddenItemsDialog.manageHidden', 'Manage hidden')}</span>
            <span className="rounded-full bg-sky-200 px-1.5 text-[11px] tabular-nums text-sky-900 dark:bg-sky-800 dark:text-sky-100">
              {hiddenItemCount}
            </span>
          </button>
        </div>
      )}
    </div>
  )
}

export { defaultVisibility }
