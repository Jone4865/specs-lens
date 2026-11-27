# 시연 영상 대본: 코드 도시 (Code City)

- 길이: 2분 40초 안팎 (규정 3분 이내)
- 녹화: Lens Studio **Preview 1** 화면 녹화(Interactive, SPECS 27). 마우스 클릭 = 집기, WASD = 걷기, 오른쪽 드래그 = 둘러보기.
- 내레이션: 아래 영어 문장을 읽거나 자막으로 넣습니다. 괄호 안 한국어는 뜻입니다.
- 주의: 다른 회사 로고·웹페이지는 화면에 넣지 않습니다. 렌즈 화면과 Lens Studio, 내 저장소만 씁니다.
- 녹화 전 준비: Preview 1 새로 고침 → 카메라가 책상 쪽을 내려다보도록 오른쪽 드래그로 맞춰 둡니다. 받침판은 아직 놓지 않은 상태에서 시작합니다.

---

## 0:00–0:20 문제
**화면:** 노트북 에디터 화면 또는 `git diff --stat` 결과(파일 수십 개가 바뀐 목록)를 3초 보여 준 뒤 렌즈 미리보기로 넘어갑니다.

> "I'm a frontend developer. I hand backend and infra work to AI coding agents — and they change dozens of files at once. Reading the diff, I can't tell where things changed, or where I should look first."
> (프론트엔드 개발자인데, 에이전트가 파일을 수십 개씩 바꾸면 diff만 봐서는 어디가 바뀌었는지, 어디부터 봐야 할지 감이 안 온다.)

## 0:20–0:40 받침판 놓기
**화면:** 책상과 노트북이 보이고, 반투명 받침판이 시선을 따라 노트북 왼쪽에서 움직입니다. 클릭해서 내려놓으면 도시가 올라옵니다(소리 포함).

> "Code City puts the agent's pull request on my desk, right next to my laptop. I look at an empty spot, pinch once, and my repository rises as a small city."
> (빈자리를 보고 한 번 집으면 저장소가 작은 도시로 올라온다.)

## 0:40–1:05 도시 읽기
**화면:** 고개(마우스)를 조금 움직여 도시 전체를 보여 줍니다. "남은 공사 48"이 보이게 잡습니다.

> "Folders are districts, files are buildings. Only the files this change touched are under construction — and the more lines changed, the brighter they glow. Untouched files stay small and dim. My laptop screen is never covered."
> (폴더는 동네, 파일은 건물. 바뀐 파일만 공사 중이고 많이 바뀔수록 밝다. 안 바뀐 건 작고 흐리다. 노트북 화면은 가리지 않는다.)

## 1:05–1:30 카드와 확인
**화면:** 가장 밝은 건물을 클릭 → 카드가 펼쳐짐(파일 이름, +줄/-줄, 커밋 메시지). 노트북 쪽을 잠깐 봤다가 다시 도시로 돌아와 카드 아래 "확인하기"를 클릭 → 공사 표시가 사라지고 "남은 공사 47". (덤: 다른 건물을 열었다가 같은 건물을 한 번 더 클릭하면 카드가 접히는 것도 1초 보여 주기)

> "I pinch the brightest building and its card unfolds: file name, lines added and removed, and the commit message. I read that diff on my laptop, come back, and pinch Confirm — the scaffolding comes down and the counter drops. Pinch a building again and the card folds away. My hands stay on the keyboard the rest of the time."
> (가장 밝은 건물을 집으면 카드가 펼쳐지고, 노트북에서 diff를 읽은 뒤 "확인하기"를 집으면 공사 표시가 사라지고 숫자가 준다. 같은 건물을 다시 집으면 카드가 접힌다.)

## 1:30–1:55 확대
**화면:** 도시 뒤쪽 위에 뜬 폴더 탭 줄에서 "Assets"를 클릭(또는 Assets 동네 앞쪽의 밝은 띠) → Assets만 받침판 가득 커지고 "Assets/" 이름과 하위 폴더 탭(Scripts, LeafTests…)이 뜸 → 건물 하나 더 열어 보기 → "전체" 버튼으로 돌아오기.

> "Folder tabs float above the city. When a district is dense, I pinch its tab — or its front edge — to zoom in. One folder fills the plate, then 'All' takes me back."
> (도시 위에 폴더 탭이 떠 있다. 빽빽한 동네는 탭이나 앞쪽 띠를 집어 확대하고, '전체'로 돌아온다.)

## 1:55–2:20 마지막 한 방
**화면:** 다시 전체 도시. 천천히 한 바퀴 둘러봅니다. 화면 아래에 자막: "This city = the 48 files CLAD changed to build this lens (2a755fb → 89aea87)".

> "And here's the twist: this city is this lens's own repository. Every building under construction is a file that Snap's CLAD agents changed while building Code City. I'm reviewing the agent that built the tool — with the tool."
> (이 도시는 이 렌즈 자신의 저장소다. 공사 중인 건물은 CLAD가 이 렌즈를 만들며 바꾼 파일이다. 이 렌즈를 만든 에이전트를 이 렌즈로 리뷰한다.)

## 2:20–2:40 어떻게 만들었나
**화면:** Lens Studio의 LEAF 패널에서 시나리오 목록과 통과 결과를 3~4초 보여 줍니다. 이어서 `devpost/design-brief.md`를 1초.

> "I planned it with the plan-lens interview, built it with CLAD through the Lens Studio MCP, and every done criterion has a LEAF test that passes in the preview."
> (plan-lens로 기획하고, CLAD와 Lens Studio MCP로 만들고, 완료 기준마다 LEAF 테스트가 미리보기에서 통과한다.)

**끝 화면(2초):** "Code City — review your agent's changes on your desk."

---

## 녹화 팁
- 카드를 열 때는 건물 윗면(지붕)을 클릭하면 가장 잘 집힙니다.
- 동네 확대는 도시 뒤쪽 위의 폴더 탭을 클릭하는 게 가장 쉽습니다. 동네 앞쪽의 밝은 띠도 됩니다.
- 소리가 들어가게 녹화하면 도시가 올라올 때와 확인할 때 효과음이 납니다.
- 실제 손 느낌은 기기가 없어 확인하지 못했으므로, 영상에서는 "미리보기에서 시연"이라고 말하는 편이 정직합니다.
