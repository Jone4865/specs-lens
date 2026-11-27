/**
 * CodeCityAudio — plays the three generated SFX for Code City:
 * select tick (building / district / overview pinch), check confirm
 * (file marked checked), and city rise (after placement).
 * Creates its own AudioComponents at runtime. No music in this lens.
 * Does not reference any other component.
 */
import { NAMES } from "./CodeCitySceneContracts";

const SELECT_TICK_FALLBACK = requireAsset("../GeneratedSFX/SelectTick.wav") as AudioTrackAsset;
const CHECK_CONFIRM_FALLBACK = requireAsset("../GeneratedSFX/CheckConfirm.wav") as AudioTrackAsset;
const CITY_RISE_FALLBACK = requireAsset("../GeneratedSFX/CityRise.wav") as AudioTrackAsset;

@component
export class CodeCityAudio extends BaseScriptComponent {
  @input @allowUndefined @hint("SelectTick.wav — building / district / overview pinch") selectTick: AudioTrackAsset;
  @input @allowUndefined @hint("CheckConfirm.wav — file marked checked") checkConfirm: AudioTrackAsset;
  @input @allowUndefined @hint("CityRise.wav — city rises after placement") cityRise: AudioTrackAsset;
  @input @widget(new SliderWidget(0, 1, 0.05)) @hint("SFX volume") sfxVolume: number = 0.7;

  private selectAudio: AudioComponent | null = null;
  private checkAudio: AudioComponent | null = null;
  private riseAudio: AudioComponent | null = null;

  onAwake(): void {
    this.selectAudio = this.createAudio(NAMES.audioSelect, this.resolve(this.selectTick, SELECT_TICK_FALLBACK));
    this.checkAudio = this.createAudio(NAMES.audioCheck, this.resolve(this.checkConfirm, CHECK_CONFIRM_FALLBACK));
    this.riseAudio = this.createAudio(NAMES.audioRise, this.resolve(this.cityRise, CITY_RISE_FALLBACK));
  }

  playSelect(): void {
    this.playOn(this.selectAudio);
  }

  playCheck(): void {
    this.playOn(this.checkAudio);
  }

  playRise(): void {
    this.playOn(this.riseAudio);
  }

  private resolve(track: AudioTrackAsset, fallback: AudioTrackAsset): AudioTrackAsset | null {
    if (track && !isNull(track)) return track;
    if (fallback && !isNull(fallback)) return fallback;
    return null;
  }

  private createAudio(name: string, track: AudioTrackAsset | null): AudioComponent | null {
    if (!track) {
      print("[CodeCityAudio] no audio track for " + name + "; cue disabled");
      return null;
    }
    try {
      const obj = global.scene.createSceneObject(name);
      obj.setParent(this.getSceneObject());
      const audio = obj.createComponent("Component.AudioComponent") as AudioComponent;
      audio.audioTrack = track;
      const vol = typeof this.sfxVolume === "number" ? this.sfxVolume : 0.7;
      audio.volume = Math.max(0, Math.min(1, vol));
      audio.playbackMode = Audio.PlaybackMode.LowLatency;
      return audio;
    } catch (e) {
      print("[CodeCityAudio] failed to create " + name + ": " + e);
      return null;
    }
  }

  private playOn(audio: AudioComponent | null): void {
    if (!audio || isNull(audio) || !audio.audioTrack || isNull(audio.audioTrack)) return;
    try {
      if (audio.isPlaying()) audio.stop(false);
      audio.play(1);
    } catch (e) {
      print("[CodeCityAudio] play failed: " + e);
    }
  }
}
