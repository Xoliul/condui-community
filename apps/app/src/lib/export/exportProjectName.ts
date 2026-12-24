import i18n from '@/lib/i18n/domainI18n'

/**
 * The project format requires a name. An unnamed project is still the user's own data, so its export
 * carries the localised untitled name instead of being refused. The caller's project is not changed.
 */
export function withExportProjectName<T extends { project?: { name?: string } }>(project: T): T {
  if (!project.project || project.project.name?.trim()) return project
  return { ...project, project: { ...project.project, name: i18n.t('home.cloudSwap.unnamedProject') } }
}
