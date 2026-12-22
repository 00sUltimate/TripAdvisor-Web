// 지도를 좁히면 relayout만으로는 기존 마커가 화면 밖에 남을 수 있다.
export function fitMapViewport(
  container: HTMLElement,
  map: kakao.maps.Map,
  points: kakao.maps.LatLng[],
  bounds?: kakao.maps.LatLngBounds,
) {
  const fit = () => {
    // 점 하나에 setBounds를 하면 최대 확대가 되므로 중심만 옮긴다.
    if (points.length === 1) map.setCenter(points[0])
    else if (points.length > 1 && bounds) map.setBounds(bounds)
  }
  fit()
  if (typeof ResizeObserver === 'undefined') return
  let width = container.clientWidth
  const observer = new ResizeObserver(() => {
    map.relayout()
    // 모바일 주소창처럼 높이만 바뀌는 경우에는 사용자가 움직인 위치를 유지한다.
    if (width !== container.clientWidth) {
      width = container.clientWidth
      fit()
    }
  })
  observer.observe(container)
  return () => observer.disconnect()
}
