import assert from 'node:assert/strict'
import test from 'node:test'
import staticMap from '../api/static-map.js'

const endpoint = 'https://local.test/api/static-map'
const coordinates = { lng: 127.1112, lat: 37.3948, level: 3 }
const authorization = 'KakaoAK example-test-key'
const headers = { Authorization: authorization, 'Content-Type': 'application/json' }
// A lossless, solid 256x256 PNG.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAQAAAAEAAQAAAAB0CZXLAAAAH0lEQVR4nO3BAQ0AAADCoPdPbQ43oAAAAAAAAAAAvg0hAAAB8Wch7gAAAABJRU5ErkJggg==', 'base64')

function post(body, requestHeaders = headers) {
  return new Request(endpoint, { method: 'POST', headers: requestHeaders, body: JSON.stringify(body) })
}

test('지정한 중심·축척의 카카오 PNG를 변형 없이 전달하고 키와 이미지를 캐싱하지 않는다', async (t) => {
  const upstream = t.mock.method(globalThis, 'fetch', async () => new Response(png, {
    headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public' },
  }))
  const response = await staticMap.fetch(post({ ...coordinates, size: '1x1', scale: 2, url: 'https://other.test' }))
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('Content-Type'), 'image/png')
  assert.equal(response.headers.get('Cache-Control'), 'no-store')
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*')
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), png)
  assert.equal(upstream.mock.callCount(), 1)
  const [input, init] = upstream.mock.calls[0].arguments
  const forwarded = new Request(input, init)
  const url = new URL(forwarded.url)
  assert.equal(forwarded.method, 'GET')
  assert.equal(url.origin + url.pathname, 'https://dapi.kakao.com/v2/maps/staticmap')
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    center: '127.1112,37.3948', lv: '3', size: '256x256', scale: '1', format: 'png', coord: 'WGS84', logo_pos: 'BOTTOM_RIGHT',
  })
  assert.equal(forwarded.headers.get('Authorization'), authorization)
  assert.equal(forwarded.redirect, 'error')
})

test('지도 사전 요청, 인증, 좌표, 줌 범위를 카카오 호출 전에 검증한다', async (t) => {
  const upstream = t.mock.method(globalThis, 'fetch', () => assert.fail('카카오 호출'))
  const preflight = await staticMap.fetch(new Request(endpoint, { method: 'OPTIONS' }))
  assert.equal(preflight.status, 204)
  assert.match(preflight.headers.get('Access-Control-Allow-Headers'), /Authorization/i)
  assert.match(preflight.headers.get('Access-Control-Allow-Methods'), /POST/)
  const cases = [
    [new Request(endpoint), 405],
    [post(coordinates, {}), 401],
    [post(coordinates, { ...headers, Authorization: 'Bearer xyz' }), 401],
    [post(coordinates, { ...headers, 'Content-Type': 'text/plain' }), 415],
    [new Request(endpoint, { method: 'POST', headers, body: '{' }), 400],
    ...[null, {}, { ...coordinates, lat: 91 }, { ...coordinates, lng: -181 }, { ...coordinates, lat: '37' },
      { ...coordinates, level: 0 }, { ...coordinates, level: 16 }, { ...coordinates, level: 1.5 },
      { ...coordinates, level: null }].map(body => [post(body), 400]),
  ]
  for (const [request, status] of cases) {
    const response = await staticMap.fetch(request)
    assert.equal(response.status, status)
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*')
  }
  assert.equal(upstream.mock.callCount(), 0)
})

test('카카오가 거절하면 숫자 코드만 전달하고 키가 포함될 수 있는 메시지는 제외한다', async (t) => {
  const upstream = t.mock.method(globalThis, 'fetch')
  for (const [status, code] of [[401, -401], [429, -10], [400, -10]]) {
    upstream.mock.mockImplementation(async () => Response.json({ code, message: authorization }, { status }))
    const response = await staticMap.fetch(post(coordinates))
    assert.equal(response.status, status)
    const body = await response.json()
    assert.equal(body.code, code)
    assert.ok(!JSON.stringify(body).includes('example-test-key'))
  }
  upstream.mock.mockImplementation(async () => new Response('private upstream body', { status: 503 }))
  const response = await staticMap.fetch(post(coordinates))
  assert.equal(response.status, 503)
  assert.doesNotMatch(await response.text(), /private upstream body/)
})

test('빈 이미지, PNG가 아닌 응답, 통신 실패와 시간 초과를 분리한다', async (t) => {
  const upstream = t.mock.method(globalThis, 'fetch')
  const wrongSize = Buffer.from(png)
  wrongSize.writeUInt32BE(128, 16)
  for (const [type, body] of [['application/json', '{}'], ['image/png', ''], ['image/png', 'not a PNG'], ['image/png', wrongSize]]) {
    upstream.mock.mockImplementation(async () => new Response(body, { headers: { 'Content-Type': type } }))
    assert.equal((await staticMap.fetch(post(coordinates))).status, 502)
  }
  upstream.mock.mockImplementation(async () => { throw new TypeError('connection failed') })
  assert.equal((await staticMap.fetch(post(coordinates))).status, 502)
  upstream.mock.mockImplementation(async () => { throw new DOMException('timeout', 'TimeoutError') })
  assert.equal((await staticMap.fetch(post(coordinates))).status, 504)
})
