// open redirect 방지: 같은 출처의 절대 경로 ("/x") 만 허용한다.
// "//host" · "/\host" 는 외부로 해석되고, 탭 · 개행 같은 제어문자는 브라우저가 지워서 "//host" 가 되므로 거부한다.
export function safeRedirect(param: string | null | undefined): string {
  if (!param || !/^\/(?![/\\])/.test(param)) return '/'
  if ([...param].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f)) return '/'
  try {
    return new URL(param, window.location.origin).origin === window.location.origin ? param : '/'
  } catch {
    return '/' // 파싱할 수 없는 값은 허용하지 않는다.
  }
}
