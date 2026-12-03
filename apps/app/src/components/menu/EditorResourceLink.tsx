import type { MouseEventHandler, ReactNode } from 'react'

interface EditorResourceLinkProps {
  href: string
  disabled: boolean
  disabledTitle: string
  className: string
  disabledClassName: string
  onClick: MouseEventHandler<HTMLAnchorElement>
  children: ReactNode
}

/** Online resources keep native new-tab navigation; offline entries have no navigation target. */
export function EditorResourceLink({
  href,
  disabled,
  disabledTitle,
  className,
  disabledClassName,
  onClick,
  children,
}: EditorResourceLinkProps) {
  if (disabled) {
    return (
      <button
        type="button"
        role="menuitem"
        disabled
        aria-disabled="true"
        title={disabledTitle}
        className={disabledClassName}
      >
        {children}
      </button>
    )
  }
  return (
    <a
      role="menuitem"
      href={href}
      target="_blank"
      rel="noreferrer"
      aria-disabled="false"
      className={className}
      onClick={onClick}
    >
      {children}
    </a>
  )
}
