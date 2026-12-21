# Kairo

휴대폰에서 쓰는 Plan·Do·See 다이어리 웹앱(PWA). 홈 화면에 설치해 씁니다.

- 화면: `index.html` 한 파일. `platform.js`가 저장(Supabase), 말로 적기(크롬 음성 인식), 읽어 주기, 파일 받기를 맡습니다.
- 설정: `config.js`에 Supabase 프로젝트 주소와 공개(anon) 키. 비어 있으면 이 휴대폰에만 저장합니다.
- DB: `supabase/schema.sql`을 Supabase SQL Editor에서 한 번 실행합니다. 모든 기록은 `docs(user_id, col, id, data)` 한 표에 있고, 로그인한 본인만 읽고 씁니다.
- 배포: Cloudflare Pages(main 브랜치, 빌드 명령 없음, 출력 폴더 `/`). main에 올리면 저절로 다시 배포됩니다.
- 예전 Claude 아티팩트 판의 기록은 설정 → 「기록 가져오기 (JSON)」으로 옮깁니다.
