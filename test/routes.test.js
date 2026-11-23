import assert from 'node:assert/strict'
import test from 'node:test'
import routes from '../api/routes.js'

const endpoint = 'https://example.test/api/routes'
const coordinates = { start_x: 127.1112, start_y: 37.3948, end_x: 127.1263, end_y: 37.4199 }
const authorization = 'KakaoAK example-test-key'

function post(body, auth = authorization) {
  const headers = new Headers({ 'Content-Type': 'application/json' })
  if (auth) headers.set('Authorization', auth)
  return new Request(endpoint, { method: 'POST', headers, body: JSON.stringify(body) })
}

test('WebView 사전 요청은 키 없이 카카오 호출 전에 완료한다', async (t) => {
  const upstream = t.mock.method(globalThis, 'fetch', () => assert.fail('카카오 호출'))
  const response = await routes.fetch(new Request(endpoint, {
    method: 'OPTIONS',
    headers: {
      Origin: 'http://127.0.0.1:5173',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'authorization,content-type',
    },
  }))
  assert.equal(response.status, 204)
  assert.equal(response.headers.get('access-control-allow-origin'), '*')
  assert.match(response.headers.get('access-control-allow-methods'), /POST/)
  assert.match(response.headers.get('access-control-allow-headers'), /authorization/i)
  assert.match(response.headers.get('access-control-allow-headers'), /content-type/i)
  assert.equal(upstream.mock.callCount(), 0)
})

for (const [mode, routeMode, expectedMode] of [
  ['walk', undefined, 'SHORTEST'],
  ['walk', 'BROAD_FIRST', 'BROAD_FIRST'],
  ['walk', 'ACCESSIBLE', 'ACCESSIBLE'],
  ['bicycle', undefined, 'BIKE_ONLY'],
  ['bicycle', 'SHORTEST', 'SHORTEST'],
  ['bicycle', 'ACCESSIBLE', 'ACCESSIBLE'],
  ['publictraffic', undefined, null],
]) {
  test(`${mode} · ${routeMode ?? '기본 경로'} 요청을 카카오에 전달한다`, async (t) => {
    const payload = mode === 'publictraffic'
      ? { status: 'OK', routes: [{ properties: { totalTime: 1478, transfers: 2 } }] }
      : { status: 'OK', route: { legs: [{ steps: [] }] } }
    const upstream = t.mock.method(globalThis, 'fetch', async () => Response.json(payload))
    const response = await routes.fetch(post({ ...coordinates, mode, route_mode: routeMode }))

    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), payload)
    assert.equal(response.headers.get('access-control-allow-origin'), '*')
    assert.match(response.headers.get('cache-control'), /no-store/)
    assert.equal(upstream.mock.callCount(), 1)
    const [input, init] = upstream.mock.calls[0].arguments
    const request = new Request(input, init)
    const url = new URL(request.url)
    assert.equal(request.method, 'GET')
    assert.equal(url.origin, 'https://dapi.kakao.com')
    assert.equal(url.pathname, '/v2/routing/' + mode)
    assert.equal(url.searchParams.get('route_mode'), expectedMode)
    for (const [name, value] of Object.entries(coordinates)) {
      assert.equal(url.searchParams.get(name), String(value))
    }
    assert.equal(request.headers.get('Authorization'), authorization)
    assert.equal(request.redirect, 'error')
    assert.ok(!url.href.includes('example-test-key'))
  })
}

test('잘못된 메서드·키·본문·좌표·수단·경로 옵션은 카카오를 호출하지 않는다', async (t) => {
  const upstream = t.mock.method(globalThis, 'fetch', () => assert.fail('카카오 호출'))
  const body = { ...coordinates, mode: 'walk' }
  const cases = [
    [new Request(endpoint), 405],
    [post(body, ''), 401],
    [post(body, 'Bearer example-test-key'), 401],
    [post(body, 'KakaoAK'), 401],
    [new Request(endpoint, { method: 'POST', headers: { Authorization: authorization }, body: 'text' }), 415],
    [new Request(endpoint, { method: 'POST', headers: { Authorization: authorization, 'Content-Type': 'application/json' }, body: '{' }), 400],
    [post(null), 400],
    [post({ ...body, mode: 'https://example.test' }), 400],
    [post({ ...body, mode: 'constructor' }), 400],
    [post({ ...body, start_x: 181 }), 400],
    [post({ ...body, end_y: -91 }), 400],
    [post({ ...body, start_x: undefined }), 400],
    [post({ ...body, start_y: '37' }), 400],
    [post({ ...body, route_mode: 'BIKE_ONLY' }), 400],
    [post({ ...body, mode: 'publictraffic', route_mode: 'SHORTEST' }), 400],
  ]
  for (const [request, status] of cases) {
    const response = await routes.fetch(request)
    assert.equal(response.status, status)
    assert.equal(response.headers.get('access-control-allow-origin'), '*')
    if (status === 405) assert.match(response.headers.get('allow'), /POST/)
  }
  assert.equal(upstream.mock.callCount(), 0)
})

test('경로 없음과 쿼터 초과는 서로 구분하고 인증 오류의 키는 노출하지 않는다', async (t) => {
  const noResults = { status: 'NO_RESULTS', routes: [] }
  const upstream = t.mock.method(globalThis, 'fetch', async () => Response.json(noResults))
  const transit = () => post({ ...coordinates, mode: 'publictraffic' })
  const empty = await routes.fetch(transit())
  assert.equal(empty.status, 200)
  assert.deepEqual(await empty.json(), noResults)

  for (const [status, code] of [[400, -10], [401, -401], [429, -10]]) {
    upstream.mock.mockImplementation(async () => Response.json({ code, msg: authorization }, { status }))
    const response = await routes.fetch(transit())
    assert.equal(response.status, status)
    const error = await response.json()
    assert.equal(error.code, code)
    assert.ok(!JSON.stringify(error).includes('example-test-key'))
    assert.equal(response.headers.get('access-control-allow-origin'), '*')
  }
})

test('연결 실패·시간 초과·비정상 응답을 구분해 반환한다', async (t) => {
  const upstream = t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('fetch failed') })
  const walking = () => post({ ...coordinates, mode: 'walk' })
  assert.equal((await routes.fetch(walking())).status, 502)
  upstream.mock.mockImplementation(async () => { throw new DOMException('Timed out', 'TimeoutError') })
  assert.equal((await routes.fetch(walking())).status, 504)
  upstream.mock.mockImplementation(async () => new Response('<html>bad gateway</html>'))
  assert.equal((await routes.fetch(walking())).status, 502)
})
