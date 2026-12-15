export interface Area {
  areaCode: number
  name: string
  sigungus: { sigunguCode: number; name: string }[]
}

export async function fetchAreas(): Promise<Area[]> {
  const res = await fetch('/api/v1/areas')
  if (!res.ok) throw new Error(`GET /api/v1/areas failed: ${res.status}`)
  return ((await res.json()) as { items: Area[] }).items
}
