import type { DecisionStatus } from './statusData'
import { statusMeta } from './statusData'
import { Icon } from './Icon'

// 모르는 상태 (계약 밖 값) 는 깨지지 않고 중립 색으로 원문을 보인다.
export function StatusBadge({ status }: { status: DecisionStatus | (string & {}) }) {
  const meta = Object.hasOwn(statusMeta, status) ? statusMeta[status as DecisionStatus] : { label: `알 수 없는 상태 (${status})`, tone: 'neutral', icon: 'question' as const }
  return <span className={`ui-status ui-status--${meta.tone}`} title={status}><Icon name={meta.icon} width="15" height="15" /><span>{meta.label}</span></span>
}
