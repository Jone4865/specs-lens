# Code City — review your AI agent's changes as a city on your desk

> **한국어 요약** — AI 코딩 에이전트가 올린 PR 하나를 노트북 옆 책상 위 작은 도시로 세우는 SPECS 렌즈입니다. 폴더는 동네, 파일은 건물이고, 이번에 바뀐 파일만 공사 중으로 빛납니다. 건물을 집어 카드로 내용을 보고, 노트북에서 diff를 읽고, "확인하기"로 하나씩 지워 나갑니다. 기본 데이터는 이 렌즈를 만든 CLAD 에이전트의 작업 범위입니다. Learn AR with SPECS(Devpost) 2회차 출품작이며, Lens Studio 미리보기에서 만들고 시험했습니다.

Built for **Learn AR with SPECS** (Devpost, round 2). Planned with the `plan-lens` interview, built with Snap's **CLAD** agents through the **Lens Studio MCP**, and verified with **LEAF** tests in Lens Studio's preview.

- Demo video: https://youtu.be/LSgC_0DMqDs (recorded from the Lens Studio Preview panel; narration is synthesized)
- Design brief: [`devpost/design-brief.md`](devpost/design-brief.md)
- Devpost story draft: [`devpost/devpost-story.md`](devpost/devpost-story.md)

![The city beside the laptop](devpost/captures/06-own-repo-city.jpg)

## What it does

An AI agent changes dozens of files at once; the diff tells you *what* changed, not *where* it lives or *what to look at first*. Code City puts one pull request on the empty part of your desk, **left of your laptop and never over its screen**:

- **Folders are districts, files are buildings.** Only the files this change touched are under construction; the more lines changed, the brighter the scaffolding. Untouched files stay small and dim and ignore pinches.
- **Pinch a building** → a card unfolds above it with the file name, lines added/removed (or "이진 파일" for binary files) and the commit message. Pinch the building again (or the card) → it folds.
- **확인하기 (Confirm)** inside the card → the scaffolding comes down and **남은 공사** (remaining) drops by one; at zero it reads **리뷰 완료** (review complete).
- **Zoom** → pinch a folder tab floating above the plate, or a district's bright front strip; the folder fills the plate. **전체** (All) goes back.
- **Placing** → a translucent plate follows your gaze over the desk; one pinch drops it and the city rises.

The default city is **this repository's own build**: the 48 files CLAD changed while building the lens (`2a755fb → 89aea87`). You review the agent that built the tool, with the tool.

| Card with Confirm and folder tabs | Zoomed into `Assets/` |
|---|---|
| ![](devpost/captures/09-card-confirm-and-tabs.jpg) | ![](devpost/captures/07-own-repo-zoom-assets.jpg) |

## Try it

1. Open `specs-lens.esproj` in **Lens Studio 5.25** or newer (SPECS project).
2. When Lens Studio asks to load the **LEAF Plugin**, choose *Trust and Load* (only needed for the tests).
3. In the Preview panel use **Interactive** input with the **SPECS 27** device.
4. Controls: **W A S D** move, **Q / E** down / up, **right-drag** look around, **click** = pinch. Look down-left at the desk: the plate follows your gaze; click to drop it.

No Specs device is needed; everything here was built and checked in the preview.

## Data

| Snapshot id | Range | Files / changed |
|---|---|---|
| `specs-lens-build` (default) | this repo `2a755fb → 89aea87` | 65 / 48 |
| `slab-or-skip` | `Jone4865/slab-or-skip` `b70a637 → 28d36d0` | 42 / 6 |

- Switch with **CodeCity → CodeCityMain → `snapshotId`** in the Inspector.
- Snapshots are TypeScript data modules in `Assets/Scripts/CodeCity/Data/`, generated from git by [`tools/make-snapshot.mjs`](tools/make-snapshot.mjs):

  ```bash
  node tools/make-snapshot.mjs --repo-dir . --base 2a755fb --head 89aea87 \
    --name Jone4865/specs-lens --export SNAPSHOT_SPECS_LENS_BUILD \
    --out Assets/Scripts/CodeCity/Data/SnapshotSpecsLensBuild.ts \
    --exclude Plugins/ --exclude Packages/ --exclude Workspaces/ \
    --exclude PluginsUserPreferences/ --exclude Support/ --exclude Cache/ --exclude-suffix .meta
  ```

  Register a new module with one import and one entry in `Assets/Scripts/CodeCitySnapshots.ts`.
- **`liveFetch`** (off by default) refreshes the same range from the public GitHub REST API at start (InternetModule, unauthenticated, ≤ 12 requests). Data is swapped only while the plate is still being placed; any failure keeps the bundled snapshot. Preview internet requires the SPECS 27 device.

## Tests (LEAF)

One scenario per done criterion of the brief, all passing in the preview. Expectations are derived from whichever snapshot is active.

| Done criterion | Scenario |
|---|---|
| 1. Plate follows gaze, drops left of the laptop, screen never covered | `codecity-c1-place` |
| 2. City matches the data (districts, buildings, markers, brightness, no overlaps) | `codecity-c2-city` |
| 3. Card unfolds with file / ± lines / commit, moves, folds on a second pinch | `codecity-c3-card` |
| 4. 확인하기 removes the marker and decrements 남은 공사 | `codecity-c4-check` |
| 5. District zoom and 전체 | `codecity-c5-zoom-busiest`, `codecity-c5-zoom-nested` |
| Extra: all changed files checked → 리뷰 완료 | `codecity-extra-review-complete` |
| Extra (informational): a simulated full arm reaching small targets | `codecity-extra-ik-reach` — fails; real-hand feel is unproven |

Run them from Lens Studio's **LEAF** panel (preview target). Sources are in `Assets/LeafTests/`.

## How it was built

1. **Plan** — the `plan-lens` interview (in `.claude/skills/plan-lens`) produced [`devpost/design-brief.md`](devpost/design-brief.md): one spatial moment, placement in centimeters, interactions, five preview-checkable done criteria.
2. **Build** — CLAD's step agents (plan, scripts, UI, SFX, icons, scene bootstrap, static/runtime audits) worked through the Lens Studio MCP. Without signing in to Lens Studio there was no AI asset generation, so all geometry is built at runtime with MeshBuilder and the three sounds are synthesized locally.
3. **Verify and fix** — preview captures and simulated pinches drove the fix cycles (pinch targets, legibility, dense layouts); after trying it, the card was redesigned to unfold/fold with a Confirm button.

## Project layout

```
Assets/Scripts/CodeCity*.ts        lens scripts (entry: CodeCityMain.ts; UI modules: *UI.ts)
Assets/Scripts/CodeCity/Data/      bundled repository snapshots
Assets/LeafTests/                  LEAF scenarios
Assets/GeneratedSFX/, Assets/Icons/, Assets/Materials/
tools/make-snapshot.mjs            git range → snapshot module
devpost/                           design brief, story draft, video script, captures
```

## Known limits

- Built and tested only in Lens Studio's preview; comfort and pinching 2–3 cm targets with real hand tracking are **feel unproven**.
- On dense data the whole-city view shrinks buildings (changed 2.4 cm on the default data) instead of overlapping them; zoom in for full size (3.2 cm).
- Two-hand zoom is out of scope (the preview cannot show it).

## Credits

- `plan-lens` skill from [challengepost/learn-specs](https://github.com/challengepost/learn-specs).
- Spectacles Interaction Kit, UI Kit, Motion and LEAF packages by Snap Inc.
- Icons: Material Symbols by Google (Apache License 2.0).
