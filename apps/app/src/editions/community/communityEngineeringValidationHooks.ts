/** Community has no Engineering add-on: no extra validation issues, nothing to focus. */
export async function collectEngineeringValidationIssuesForEdition(
  _project: unknown,
  _t: unknown,
  _cloud: boolean
): Promise<never[]> {
  return []
}

export function focusEngineeringValidationIssue(_issue: unknown): boolean {
  return false
}
