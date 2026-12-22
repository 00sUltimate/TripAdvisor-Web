import { Modal } from '../../ui/Modal'

// L3 · Agent 장애 시 수동 런북 (명세 1-10). Agent 는 L3 (PgBouncer PAUSE) 를 실행하지 않는다.
const STEPS = [
  'Bastion 으로 접속해 PgBouncer 관리 콘솔에 연결합니다.',
  'PAUSE 는 진행 중인 쿼리가 끝날 때까지 반환되지 않습니다. 실행 전 장기 트랜잭션을 확인하고, 60초 안에 반환되지 않으면 취소하고 RESUME 합니다.',
  '일시정지는 최대 5분 유지 후 RESUME 합니다.',
  '결정 상세에서 [조치 완료] 를 눌러 결정을 MANUAL_DONE 으로 닫습니다.',
  'Agent 장애 시: L1 은 워치독이, L2 는 Redis TTL 이 해제합니다. WAS 용량은 현재 값을 유지하고, 필요하면 ECS desiredCount 를 2~6 범위에서 직접 바꿉니다.',
]

export function RunbookModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal open title="DB 락다운 L3 런북" onClose={onClose} className="aiops-runbook-modal">
      <p className="aiops-runbook-lead">자동 실행 제한이 적용된 L3 수동 조치입니다. (PgBouncer PAUSE / RESUME)</p>
      <ol className="aiops-runbook">
        {STEPS.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </Modal>
  )
}
