# Even Maps 경로 API

Even Hub 휴대폰 앱의 도보·대중교통·자전거 요청을 카카오로 전달하는 Vercel Function이다. 휴대폰이 보낸 REST API 키는 해당 요청의 인증 헤더에만 사용한다. 서버 환경변수와 DB는 필요 없다.

## 호출

배포한 Vercel HTTPS 주소를 Even Hub 앱의 `network.whitelist`에 등록한다. 앱에서 다음 요청을 보낸다.

```http
POST /api/routes
Authorization: KakaoAK <휴대폰에서 입력한 REST API 키>
Content-Type: application/json

{
  "mode": "walk",
  "start_x": 127.1112,
  "start_y": 37.3948,
  "end_x": 127.1263,
  "end_y": 37.4199,
  "route_mode": "SHORTEST"
}
```

`start_x`·`end_x`는 경도, `start_y`·`end_y`는 위도이며 모두 WGS84 좌표를 JSON 숫자로 전달한다. 한 번의 요청에서 한 수단의 경로를 조회한다.

| `mode` | `route_mode` 생략 시 | 지정할 수 있는 값 |
| --- | --- | --- |
| `walk` | `SHORTEST` | `SHORTEST`, `BROAD_FIRST`, `ACCESSIBLE` |
| `publictraffic` | 대중교통 후보 전체 | 필드를 생략 |
| `bicycle` | `BIKE_ONLY` | `BIKE_ONLY`, `SHORTEST`, `ACCESSIBLE` |

HTTP 200이면 카카오 응답의 `status`를 확인한다. `OK`일 때 도보·자전거는 `route`, 대중교통은 `routes`를 읽는다. `ROUTE_RESULT_NOT_FOUND` 또는 `NO_RESULTS`이면 조회된 경로가 없다. [카카오 경로 응답 명세](https://developers.kakao.com/docs/ko/kakaomap/rest-api)

입력 오류는 HTTP 400, 키 누락은 401, 카카오 연결 오류는 502, 10초 시간 초과는 504로 응답한다. 카카오의 HTTP 오류에서는 상태 코드와 응답에 포함된 숫자 `code`를 전달한다. 브라우저 사전 요청(`OPTIONS`)은 인증 없이 204로 응답한다.

## 실행

Node.js 24에서 `npm test`로 검증한다. Vercel CLI를 쓰는 경우 프로젝트 폴더에서 `vercel dev`를 실행한다. 호스팅 시 프로젝트 루트는 이 폴더이며, 프레임워크 설정은 `Other`를 사용한다. [Vercel Node.js 함수 가이드](https://vercel.com/docs/functions/runtimes/node-js)
# even-maps
