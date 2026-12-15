export const statusMeta = {
  PENDING_APPROVAL: { label: '승인 대기', tone: 'warning', icon: 'clock' },
  APPROVED: { label: '승인됨', tone: 'info', icon: 'check' },
  RUNNING: { label: '실행 중', tone: 'info', icon: 'rotate' },
  MANUAL_ACTION_REQUIRED: { label: '수동 조치 필요', tone: 'danger', icon: 'warning' },
  SUCCEEDED: { label: '성공', tone: 'success', icon: 'check' },
  ROLLED_BACK: { label: '롤백됨', tone: 'warning', icon: 'rotate' },
  ROLLBACK_FAILED: { label: '롤백 실패', tone: 'danger', icon: 'close' },
  ESCALATED: { label: '상향 대응', tone: 'warning', icon: 'up' },
  FAILED: { label: '실패', tone: 'danger', icon: 'close' },
  REJECTED: { label: '거절됨', tone: 'neutral', icon: 'minus' },
  EXPIRED: { label: '만료됨', tone: 'neutral', icon: 'clock' },
  NEEDS_REVIEW: { label: '검토 필요', tone: 'warning', icon: 'question' },
  AI_FAILED: { label: 'AI 판단 실패', tone: 'danger', icon: 'close' },
  NO_ACTION: { label: '조치 없음', tone: 'neutral', icon: 'minus' },
  DRY_RUN: { label: '모의 실행', tone: 'info', icon: 'diamond' },
  MANUAL_DONE: { label: '수동 조치 완료', tone: 'success', icon: 'check' },
} as const

export type DecisionStatus = keyof typeof statusMeta
