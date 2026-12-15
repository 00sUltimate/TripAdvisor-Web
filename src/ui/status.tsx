import type { DecisionStatus } from './statusData'
import { statusMeta } from './statusData'
import { Icon } from './Icon'

export function StatusBadge({ status }: { status: DecisionStatus }) {
  const meta = statusMeta[status]
  return <span className={`ui-status ui-status--${meta.tone}`} title={status}><Icon name={meta.icon} width="15" height="15" /><span>{meta.label}</span></span>
}
