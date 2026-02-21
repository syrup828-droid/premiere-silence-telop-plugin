/**
 * Caption Fit - 定数定義
 */

/** 補正アクション種別 */
const ActionType = Object.freeze({
  NONE: 'none',
  START_ONLY: 'startOnly',
  END_ONLY: 'endOnly',
  BOTH: 'both',
  SKIPPED: 'skipped',
});

/** スキップ理由 */
const SkipReason = Object.freeze({
  THRESHOLD_EXCEEDED: 'thresholdExceeded',
  INVALID_DURATION: 'invalidDuration',
  UNSUPPORTED_CLIP: 'unsupportedClip',
  LOCKED_TRACK: 'lockedTrack',
  UNKNOWN_ERROR: 'unknownError',
});

/** 境界種別 */
const BoundaryType = Object.freeze({
  START: 'start',
  END: 'end',
});

/** トラック種別 */
const TrackType = Object.freeze({
  VIDEO: 'video',
  AUDIO: 'audio',
});

/** 補正対象 */
const CorrectionTarget = Object.freeze({
  START_ONLY: 'startOnly',
  END_ONLY: 'endOnly',
  BOTH: 'both',
});

/** ログレベル */
const LogLevel = Object.freeze({
  INFO: 'info',
  WARN: 'warn',
  ERROR: 'error',
  SUCCESS: 'success',
});

/** 設定デフォルト値 */
const DefaultSettings = Object.freeze({
  referenceTrackType: TrackType.VIDEO,
  referenceTrackIndex: 1,
  captionTrackIndex: 2,
  maxFrameDiff: 5,
  correctionTarget: CorrectionTarget.BOTH,
  logDetail: 'standard',
});

/** バリデーション制約 */
const Validation = Object.freeze({
  MIN_TRACK_INDEX: 1,
  MIN_FRAME_DIFF: 1,
  MAX_FRAME_DIFF: 999,
});

/** 最小クリップ長（フレーム） */
const MIN_CLIP_DURATION_FRAMES = 1;

module.exports = {
  ActionType,
  SkipReason,
  BoundaryType,
  TrackType,
  CorrectionTarget,
  LogLevel,
  DefaultSettings,
  Validation,
  MIN_CLIP_DURATION_FRAMES,
};
