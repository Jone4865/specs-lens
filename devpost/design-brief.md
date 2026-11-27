---
status: approved
---

# Design brief: 코드 도시

<!-- Filled in by plan-lens from the learner's interview. Use the learner's words. Mark any value they didn't choose as (default). -->

> 꼭 지킬 원칙 두 가지
> 1. 처음에는 도시 전체가 한눈에 보인다.
> 2. 무엇을 하든 노트북 화면을 가리지 않는다.

## The one spatial moment (핵심 장면)
AI 코딩 에이전트가 내 해커톤 저장소에서 파일 수십 개를 한 번에 바꾸고 PR을 올렸다. 노트북 화면은 diff와 에디터로 꽉 차 있다. 노트북 왼쪽 빈 책상 위에는 내 저장소가 작은 도시로 서 있고, **이번에 바뀐 건물에만 공사 중 표시**가 붙어 있다. 많이 바뀐 건물일수록 더 밝게 빛난다. 나는 도시에서 다음에 볼 공사 중 건물을 집어 바뀐 줄 수와 커밋 메시지를 보고, 노트북에서 그 파일의 diff를 읽은 다음, 다시 도시로 돌아와 확인 표시를 한다. 확인한 건물은 공사 표시가 사라져서 남은 게 몇 개인지 한눈에 보인다.

목적: "에이전트가 무엇을 어디서 바꿨고, 내가 먼저 확인해야 할 곳이 어디인지" 알아내는 것.

## Why it belongs on glasses (왜 안경이어야 하나)
- Uses: draws in the world(도시가 노트북 옆 책상 위에 서 있다), leaves your body free(손은 키보드 위에 두고, 도시를 다른 각도로 볼 때는 손 대신 고개를 기울이거나 몸을 살짝 옮긴다)
- 노트북 버전보다 나은 점: 노트북 화면은 이미 diff와 에디터로 꽉 차 있다. 같은 도시를 노트북 속 3D 뷰로 띄우면 화면을 나눠 쓰거나 탭을 계속 바꿔야 하고, 도시를 돌려 보려면 키보드에서 손을 떼 트랙패드를 써야 한다. 그러다 보면 어느 파일까지 봤는지 흐름이 끊긴다. 안경에서는 도시가 화면을 빼앗지 않고 화면 옆에 서 있다.
- 기존 코드 도시 연구(AR/VR)와 다른 점: 처음 보는 코드베이스 탐색이 아니라, **AI 에이전트가 올린 PR 하나를 리뷰하는 도구**다.

## Product or overlay (제품인가, 덧입히기인가)
- Type: product. 가상 도시 자체가 경험이다.
- What the real version would sense: 카메라로 알아보는 것은 없다. 공개 GitHub 저장소에서 PR 하나(기준 브랜치와 에이전트 브랜치의 차이)의 파일 목록과 변경 정보를 받아온다. 실제 책상과 노트북의 위치는 알아보지 않고, 사용자가 받침판을 직접 놓는다.
- Stand-in for the preview:
  - **가상 책상과 가상 노트북**: 미리보기 방에는 진짜 책상과 노트북이 없으므로, 실제 크기의 가상 책상과 노트북을 대역으로 둔다. 받침판은 이 책상 면에 붙는다.
  - **미리 넣어 둔 저장소 스냅샷**: 네트워크가 흔들려도 도시가 뜨도록, 같은 범위의 데이터를 렌즈 안에 파일로 넣어 두고 이것을 기본 데이터로 쓴다.

### 데이터
- "이번에 바뀐 것" = 에이전트에게 일을 맡기기 직전 커밋과 에이전트가 일을 끝내고 올린 커밋 사이의 차이. 에이전트는 보통 브랜치에서 작업하고 PR을 올리므로, 그 PR 하나가 범위다.
- 시연용 데이터: **이 렌즈 자신의 저장소**. CLAD가 이 렌즈를 만들면서 바꾼 커밋 범위를 도시로 세운다("이 렌즈를 만든 에이전트가 무엇을 바꿨는지 이 렌즈로 리뷰한다"). 렌즈 저장소는 공개로 올린다.
- 예비 데이터: 이미 공개된 해커톤 저장소 **Slab or Skip**의 에이전트 작업 구간.
- 순서: 이 렌즈 저장소의 변경 범위는 CLAD 빌드가 끝나야 생긴다. 빌드 중에는 예비 데이터로 도시를 세우고, 빌드가 끝나면 이 렌즈의 데이터로 바꾼다. (default)
- 실제로 받아오기: 공개 저장소에서 인증 없이 받아온다. 렌즈는 스냅샷으로 바로 도시를 세우고, 뒤에서 실제 데이터를 받아오는 데 성공하면 그것으로 바꾸고, 실패하면 아무 표시 없이 스냅샷을 유지한다. (default) 비공개 저장소와 개인 토큰은 쓰지 않는다.
- 스냅샷 모양: 저장소 이름, 기준 커밋, 에이전트 커밋, PR 제목, 그리고 파일마다 경로·크기·변경 여부·추가 줄 수·삭제 줄 수·마지막 커밋 메시지 한 줄. 렌즈 안에 TypeScript 데이터 모듈 같은 형태로 넣는다. (default)
- 스냅샷 만들기: 노트북에서 git으로 범위를 뽑아 스냅샷 파일을 만드는 작은 스크립트를 렌즈 밖에 둔다. (default)
- 렌즈 화면에는 외부 서비스의 로고나 상표를 쓰지 않는다. (default)

## Where things live (어디에 무엇이 있나)
- 주 작업 중 시선: 정면 노트북과 그 왼쪽 책상 위 도시를 오간다. 둘 다 책상 위, 눈높이보다 아래, 약 50~60cm 거리.
- **가상 책상(대역)**: 실제 크기 약 140 × 70cm. 시작할 때 사용자 정면에 놓이고, 상판은 눈높이보다 약 45cm 아래, 앞 가장자리는 사용자에게서 약 30cm. (default)
- **가상 노트북(대역)**: 책상 가운데 사용자 정면. 실제 크기 약 31 × 22cm 본체에 화면이 세워져 있다. 화면은 밝은 회색 면이다(디스플레이가 검은색을 투명하게 그리므로 어둡게 두지 않는다). (default)
- **도시 받침판**: 반투명 판. 책상 면에 붙어 노트북 왼쪽 빈자리에 놓인다. 파일이 적으면 손바닥 두세 개 크기(약 20~25cm). 파일이 많으면 건물이 너무 작아지지 않도록 커지지만, 한눈에 들어오도록 한 변 최대 약 35cm까지만 커지고, 노트북 자리까지 덮지는 않는다. (최대 크기 default)
- **건물(파일)**: 폴더마다 동네, 파일마다 건물 하나. 이번에 바뀐 건물은 크고 또렷하며, 바닥이 최소 약 3cm라 손끝으로 집기 편하다(3cm default). 안 바뀐 건물은 작고 흐릿하다. 건물 높이는 파일 크기에 비례해 약 1~12cm. (높이 기준과 범위 default)
- **공사 중 표시**: 바뀐 건물 위에 밝은 주황·노랑 계열의 비계나 줄무늬 띠가 붙는다. 많이 바뀐(추가+삭제 줄 수가 많은) 건물일수록 더 밝게 빛난다. (모양과 색 default)
- **동네(폴더) 바닥 판**: 동네마다 건물 아래 바닥 판이 있다. 이 판을 집으면 확대된다.
- **정보 카드**: 집은 건물 바로 위(지붕에서 약 4cm 위)에 뜨는 작은 카드. 약 12 × 6cm, 사용자 쪽을 향한다. 파일 이름, 추가·삭제 줄 수(+42 / -7처럼, 이진 파일은 "이진 파일"), 마지막 커밋 메시지 한 줄이 나오고, 맨 아래에 카드 폭만 한 **"확인하기" 버튼**이 있다. 노트북 화면을 가리지 않게 도시 위에만 뜬다. (크기와 높이 default)
- **"남은 공사" 숫자**: 받침판 앞쪽 가장자리, 사용자 쪽에서 읽히게. (위치 default)
- **"전체" 버튼**: 받침판에서 노트북 반대쪽 모서리. 크기 약 4cm 이상. (크기 default)
- **폴더 이름 표시**: 확대된 동안 받침판 뒤쪽 가장자리 위에 작게 뜬다. (위치 default)
- **폴더 탭 줄**: 받침판 뒤쪽 가장자리 위, 가장 높은 건물보다 높은 곳(약 13cm)에 지금 단계에서 확대할 수 있는 폴더 이름 탭이 한 줄로 뜬다. 건물에 가리지 않는다. (빌드 중 추가, default)

## Hands and input (손과 입력)
- 받침판 놓기: 렌즈를 켜면 반투명 받침판이 시선을 따라 책상 위를 미끄러지듯 움직인다. 노트북 왼쪽 빈자리에서 한 번 집으면(pinch) 그 자리에 내려앉고 도시가 올라온다.
- 받침판 옮기기: 놓은 뒤에도 받침판 가장자리를 잡고 끌면(grab, drag) 책상 면을 따라 조금씩 옮길 수 있다.
- 건물 고르기: 공사 중 건물을 집으면(pinch) 그 위에 카드가 펼쳐진다. 같은 건물을 한 번 더 집거나 카드를 집으면 카드가 접힌다. 다른 건물을 집으면 카드가 그쪽으로 옮겨 간다. 안 바뀐 건물은 집어도 반응하지 않는다.
- 확인 표시: 다 읽고 펼쳐진 카드 안의 **"확인하기"**를 집으면(pinch) 확인한 것으로 표시되어 그 건물의 공사 표시가 사라지고 "남은 공사" 숫자가 하나 줄어들며, 카드가 접힌다.
- 확대: 동네 바닥 판(앞쪽의 밝은 띠)이나 폴더 탭을 한 손으로 집으면 그 동네만 받침판 전체 크기로 커진다. 하위 폴더가 있으면 한 번에 한 단계씩 들어간다. (단계 방식 default) 받침판 모서리의 "전체" 버튼을 집으면 다시 도시 전체로 돌아온다.
- 손은 거의 키보드 위에 있고, 건물을 고를 때만 한 번 집는다. 도시를 다른 각도로 볼 때는 손 대신 고개를 기울이거나 몸을 살짝 옮긴다.
- Targets are big and highlight when aimed at.
- Voice: 없음.

## When things show (언제 보이고 언제 사라지나)
- 받침판 미리보기: 렌즈를 켜면 보이고 시선을 따라 움직인다. 집어서 놓으면 그 자리에 고정되고 도시가 올라온다.
- 공사 중 표시: 바뀐 파일에 붙어 있다가, 확인 표시를 하면 사라진다.
- 정보 카드: 공사 중 건물을 집으면 펼쳐진다. 같은 건물을 다시 집거나 카드를 집으면 접힌다. 다른 건물을 집으면 그쪽으로 옮겨 가고, "확인하기"를 집으면 확인 처리와 함께 접힌다. 이미 확인한 건물을 다시 집으면 "확인하기" 대신 "확인함" 표시가 붙은 카드가 펼쳐진다.
- "남은 공사" 숫자: 도시가 선 뒤 항상 보인다. 0이 되면 "리뷰 완료"로 바뀐다. (0일 때 문구 default)
- 폴더 이름과 "전체" 버튼: 확대된 동안에만 보인다. (버튼이 확대 중에만 보이는 것 default)
- If something needs attention out of view: 없음. 노트북을 보는 동안 도시는 시야 밖에 있지만, 돌아오면 그대로 있다.

## Done criteria (완료 기준)
Each one can be checked in Lens Studio's preview.
1. 렌즈를 켜면 반투명 받침판이 시선을 따라 가상 책상 위를 움직이고, 노트북 왼쪽에서 집으면 그 자리에 내려앉으면서 도시가 올라온다. 이때 노트북 화면은 가려지지 않는다.
2. 도시는 미리 넣어 둔 저장소 데이터대로 선다. 폴더마다 동네, 파일마다 건물이 하나씩 있고, 이번에 바뀐 파일만 공사 중 표시와 함께 크고 또렷하게 보인다. 많이 바뀐 건물일수록 더 밝다. 안 바뀐 건물은 작고 흐릿하며, 집어도 반응하지 않는다.
3. 공사 중 건물을 집으면 그 위에 카드가 펼쳐지고 파일 이름, 추가·삭제 줄 수, 커밋 메시지 한 줄이 보인다. 같은 건물을 한 번 더 집으면 카드가 접힌다. 다른 건물을 집으면 카드가 그쪽으로 옮겨 간다.
4. 펼쳐진 카드 안의 "확인하기"를 집으면 그 건물의 공사 표시가 사라지고, 받침판에 보이는 "남은 공사" 숫자가 하나 줄어든다.
5. 동네 바닥 판을 집으면 그 폴더만 받침판 크기로 커지고 폴더 이름이 뜬다. "전체" 버튼을 집으면 원래 도시로 돌아온다.

> 변경 기록 (2026-11-28, 사용자 결정): 미리보기에서 써 본 뒤, "카드를 한 번 더 집으면 확인" 방식을 "건물을 다시 집으면 접기 + 카드 안 '확인하기' 버튼으로 확인"으로 바꿨다. 완료 기준 3·4를 이에 맞춰 고쳤다.

## Out of scope (이번 버전에서 하지 않는 것)
- 실제 책상과 노트북을 알아보기. 미리보기에서는 가상 책상과 노트북으로 대신하고, 실제 안경에서는 사용자가 받침판을 직접 놓는다.
- 두 손을 벌리거나 오므리는 확대 동작. 한 손 동작과 "전체" 버튼으로 대신한다.
- 렌즈에서 노트북의 diff를 열거나 노트북을 조작하는 것. diff는 사용자가 노트북에서 직접 연다.
- 렌즈 안에서 코드 본문 보여 주기.
- 비공개 저장소, 개인 토큰, 로그인.
- AI로 변경 내용 요약하기.
- 확인 표시를 다음 실행까지 기억하기. 렌즈를 다시 켜면 처음 상태로 돌아간다.
- 여러 PR 비교, 커밋 시간 흐름 보기.

## Risks and open questions (위험과 열린 질문)
- **작은 목표**: 실제 손으로 3cm 건물을 집는 느낌은 미리보기로 확인할 수 없다(feel unproven). 바뀐 건물만 반응하고 크게 보이게 해서 줄였다.
- **큰 저장소**: 파일이 많으면 한 변 35cm 받침판 안에서 안 바뀐 건물은 아주 작아진다. 바뀐 파일이 많이 몰리면 동네 확대가 필요하다.
- **데이터 순서**: 이 렌즈 저장소의 변경 범위는 빌드가 끝나야 생긴다. 빌드 전에 지금 프로젝트 상태를 기준 커밋으로 남겨 둬야 그 범위를 뽑을 수 있다(현재 이 폴더는 아직 git 저장소가 아니다).
- **예비 데이터 정보 필요**: Slab or Skip 저장소 주소와 에이전트 작업 구간(PR 번호나 두 커밋)이 빌드 전에 필요하다.
- **실제로 받아오기**: 미리보기에서 인터넷 요청은 Device Type Override를 SPECS 27로 둘 때만 되고, JSON 텍스트만 받을 수 있다. 인증 없는 GitHub 요청은 시간당 60번까지다. 시연은 스냅샷에 기대고, 실제로 받아오기는 덤이다.
- **3D 모델**: Lens Studio에 로그인하지 않아서 AI 3D 생성을 쓸 수 없다. 건물, 공사 표시, 책상, 노트북은 모두 코드(MeshBuilder나 기본 도형)로 만든다.
- **반투명 받침판**: 디스플레이는 어두운 색을 투명하게 그린다. 반투명 받침판이 실제 안경에서 너무 흐릴 수 있다(feel unproven).
- **새로움**: 코드 도시는 연구에 이미 있는 개념이다. 이 렌즈만의 각도는 "AI 에이전트가 올린 PR 하나를 리뷰한다"이다.

## Build notes for CLAD
- Build for SPECS so it runs and can be demonstrated in Lens Studio's preview. No SPECS device is available.
- Use Spectacles Interaction Kit (SIK) and UI Kit for all interactions, so they work with the mouse in Interactive Preview and with LEAF.
- Build any stand-in exactly as described above, and keep it obvious in the scene.
- Use real-world scale in centimeters. Keep content inside the user's view during the main task.
- The display is additive: black renders as transparent. Don't rely on black or very dark content to be seen; keep text light and readable from where the user stands.
- Get the basic flow working first, then add detail.
- Write LEAF scenarios for each done criterion, run them in preview, and report which pass. Say which criteria have no test.
- Don't record, identify, or follow people.

## After the build: judge it
This part is for you, after CLAD finishes.

1. **Does it work?** Ask your agent which LEAF tests passed and which done criteria have no test.
2. **Walk around it.** Open the preview in Interactive Preview. Use WASD to move, Q and E to go down and up, and right-drag (or hold Shift) to look around. Clicking acts as a pinch. Stand where a user would and look at the task.
3. **Ask the three questions.**
   - Does it use what I'm looking at?
   - Does it put something in my space, where it belongs?
   - Does it free my hands or let me keep my eyes up?
   - Would it be just as good on a phone? If so, what would make it need the glasses?
4. **Check comfort.**
   - Everything I need is in view while I do the task. Nothing sits at the edges, behind me, or stuck to my face.
   - Every control is within reach of someone standing there.
   - Text reads easily from where I stand. No dark UI disappearing.
   - Things show when needed and get out of the way.
5. **Label what you know.** Write "logic proven" next to anything the tests and preview show working, and "feel unproven" next to anything only real glasses could tell you (comfort over time, real hand tracking, real recognition).
6. **Fix with design notes, not code.** Tell your agent what to change in design terms, for example: "Move the step card 15 cm lower and next to the pan. Make the Next button twice as big. Re-run the tests." If a fix takes under a minute, like nudging a panel, do it yourself in the scene.
7. **Submit.** Record a video under 3 minutes of your Lens in the preview, public on YouTube. Make your repo public with your Lens Studio project and this `devpost/` folder. Details are on the hackathon site: https://learn-specs.devpost.com/resources
