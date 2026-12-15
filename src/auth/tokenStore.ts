// 토큰 보관 방식을 바꿀 때 이 모듈만 고치도록 모아 둔다.
// access 는 메모리에만, refresh 는 새로고침 뒤 로그인 유지를 위해 localStorage 에 둔다.
// shortcut: 두 탭이 동시에 refresh 하면 회전된 토큰을 재사용해 WAS 가 세션을 폐기할 수 있다,
// 다중 탭 사용이 문제되면 storage 이벤트나 BroadcastChannel 로 동기화한다.
const REFRESH_KEY = 'endlesstrip.refreshToken'

let accessToken: string | null = null
// clear() · invalidate() 마다 증가한다. 오래 걸린 작업이 clear 이후에 세션을 되살리지 않도록 시작 시점 값과 비교한다.
let epoch = 0
const listeners = new Set<() => void>()

export const tokenStore = {
  getAccess: () => accessToken,
  getEpoch: () => epoch,
  getRefresh: () => localStorage.getItem(REFRESH_KEY),
  set(tokens: { accessToken: string; refreshToken: string }) {
    accessToken = tokens.accessToken
    localStorage.setItem(REFRESH_KEY, tokens.refreshToken)
  },
  // 세션은 그대로 두고 진행 중인 복원 · refresh 응답만 무효로 만든다 (로그인 시작 시). 구독자는 부르지 않는다.
  invalidate() {
    epoch += 1
  },
  // refresh 는 남기고 access 만 버린다. 세션 삭제가 아니므로 구독자는 부르지 않는다.
  dropAccess() {
    accessToken = null
  },
  // 세션이 지워졌음을 구독자 (AuthProvider) 에게 알린다.
  clear() {
    accessToken = null
    epoch += 1
    localStorage.removeItem(REFRESH_KEY)
    listeners.forEach((l) => l())
  },
  subscribeClear(listener: () => void) {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  },
}
