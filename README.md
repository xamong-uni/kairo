# Kairo

휴대폰에서 쓰는 Plan·Do·See 다이어리 웹앱(PWA). 홈 화면에 설치해 씁니다.

- 화면: `index.html` 한 파일. `platform.js`가 저장(Supabase), 말로 적기(크롬 음성 인식), 읽어 주기, 파일 받기를 맡습니다.
- 설정: `config.js`에 Supabase 프로젝트 주소와 공개(anon) 키. 비어 있으면 이 휴대폰에만 저장합니다.
- DB: `supabase/schema.sql`을 Supabase SQL Editor에서 한 번 실행합니다. 모든 기록은 `docs(user_id, col, id, data)` 한 표에 있고, 로그인한 본인만 읽고 씁니다.
- 배포: Cloudflare Pages(main 브랜치, 빌드 명령 없음, 출력 폴더 `/`). main에 올리면 저절로 다시 배포됩니다.
- 예전 Claude 아티팩트 판의 기록은 설정 → 「기록 가져오기 (JSON)」으로 옮깁니다.

## AI 비서 (말로 적기)
- 말하거나 적은 문장은 `/api/agent`(src/worker.js)를 거쳐 Claude(Messages API)로 갑니다. 다이어리를 고치는 도구는 휴대폰 화면(index.html의 tools)이 실행합니다.
- Cloudflare 대시보드 → kairo → Settings → Variables and Secrets에 **Secret**으로 넣습니다: `ANTHROPIC_API_KEY`, `ALLOWED_EMAILS`(AI를 쓸 수 있는 로그인 이메일, 쉼표로 구분). 키는 저장소나 채팅에 두지 않습니다.
- 모델은 기본 `claude-opus-5-6`(effort low). 바꾸려면 변수 `MODEL`, `EFFORT`.
- AI를 못 부르면(키 없음, 끊김) 문장 모양으로 PLAN·DO·SEE를 나누는 규칙으로 적습니다.
