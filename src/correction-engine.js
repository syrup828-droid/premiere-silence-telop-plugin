/**
 * Caption Fit - 補正エンジン
 * キャプションクリップを基準境界にスナップする中核ロジック
 */

const {
  ActionType,
  SkipReason,
  BoundaryType,
  CorrectionTarget,
  MIN_CLIP_DURATION_FRAMES,
} = require('./constants');
const api = require('./premiere-api');

/**
 * 補正結果
 * @typedef {Object} CorrectionResult
 * @property {string} clipName
 * @property {number} originalStartFrame
 * @property {number} originalEndFrame
 * @property {number|null} correctedStartFrame
 * @property {number|null} correctedEndFrame
 * @property {string} actionType - ActionType値
 * @property {string|null} reason - SkipReason値（スキップ時）
 */

/**
 * 全体実行サマリー
 * @typedef {Object} ExecutionSummary
 * @property {number} totalCount - 対象件数
 * @property {number} successCount - 補正成功件数
 * @property {number} skipCount - スキップ件数
 * @property {number} startOnlyCount - 開始点のみ補正件数
 * @property {number} endOnlyCount - 終了点のみ補正件数
 * @property {number} bothCount - 両点補正件数
 * @property {CorrectionResult[]} results - 個別結果
 */

/**
 * 最も近い境界を検索する
 * @param {number} targetFrame - 対象フレーム位置
 * @param {import('./boundary-extractor').Boundary[]} boundaries - 境界一覧
 * @param {number} maxFrameDiff - 最大フレーム差
 * @param {string} preferredBoundaryType - 優先する境界種別（BoundaryType.START or END）
 * @returns {{ boundary: import('./boundary-extractor').Boundary|null, frameDiff: number }}
 */
function findNearestBoundary(targetFrame, boundaries, maxFrameDiff, preferredBoundaryType) {
  let bestBoundary = null;
  let bestDiff = Infinity;

  for (const b of boundaries) {
    const diff = Math.abs(b.timeFrame - targetFrame);

    // しきい値超過はスキップ
    if (diff > maxFrameDiff) continue;

    if (diff < bestDiff) {
      // より近い境界が見つかった
      bestDiff = diff;
      bestBoundary = b;
    } else if (diff === bestDiff && bestBoundary) {
      // 等距離の場合の優先ルール
      // 第1優先: 同種境界（開始点→開始境界、終了点→終了境界）
      if (b.boundaryType === preferredBoundaryType && bestBoundary.boundaryType !== preferredBoundaryType) {
        bestBoundary = b;
      }
      // 第2優先: 時間的に前方の境界
      else if (b.boundaryType === bestBoundary.boundaryType && b.timeFrame < bestBoundary.timeFrame) {
        bestBoundary = b;
      }
    }
  }

  return { boundary: bestBoundary, frameDiff: bestDiff };
}

/**
 * 単一キャプションの補正を計算（実際の適用はしない）
 * @param {import('./caption-detector').CaptionClip} caption
 * @param {import('./boundary-extractor').Boundary[]} boundaries
 * @param {number} maxFrameDiff
 * @param {string} correctionTarget - CorrectionTarget値
 * @returns {CorrectionResult}
 */
function calculateCorrection(caption, boundaries, maxFrameDiff, correctionTarget) {
  const result = {
    clipName: caption.clipName,
    originalStartFrame: caption.startFrame,
    originalEndFrame: caption.endFrame,
    correctedStartFrame: null,
    correctedEndFrame: null,
    actionType: ActionType.NONE,
    reason: null,
  };

  const shouldCorrectStart =
    correctionTarget === CorrectionTarget.BOTH ||
    correctionTarget === CorrectionTarget.START_ONLY;

  const shouldCorrectEnd =
    correctionTarget === CorrectionTarget.BOTH ||
    correctionTarget === CorrectionTarget.END_ONLY;

  let newStartFrame = caption.startFrame;
  let newEndFrame = caption.endFrame;
  let startCorrected = false;
  let endCorrected = false;

  // 開始点の補正
  if (shouldCorrectStart) {
    const { boundary } = findNearestBoundary(
      caption.startFrame,
      boundaries,
      maxFrameDiff,
      BoundaryType.START
    );
    if (boundary && boundary.timeFrame !== caption.startFrame) {
      newStartFrame = boundary.timeFrame;
      startCorrected = true;
    }
  }

  // 終了点の補正
  if (shouldCorrectEnd) {
    const { boundary } = findNearestBoundary(
      caption.endFrame,
      boundaries,
      maxFrameDiff,
      BoundaryType.END
    );
    if (boundary && boundary.timeFrame !== caption.endFrame) {
      newEndFrame = boundary.timeFrame;
      endCorrected = true;
    }
  }

  // 補正不要（どちらも変更なし）
  if (!startCorrected && !endCorrected) {
    result.actionType = ActionType.NONE;
    return result;
  }

  // 不正な長さチェック
  const newDuration = newEndFrame - newStartFrame;
  if (newDuration < MIN_CLIP_DURATION_FRAMES) {
    // 両方補正で不正になる場合
    if (startCorrected && endCorrected) {
      // 開始点のみで再試行
      const startOnlyDuration = caption.endFrame - newStartFrame;
      if (startOnlyDuration >= MIN_CLIP_DURATION_FRAMES && startCorrected) {
        result.correctedStartFrame = newStartFrame;
        result.actionType = ActionType.START_ONLY;
        return result;
      }
      // 終了点のみで再試行
      const endOnlyDuration = newEndFrame - caption.startFrame;
      if (endOnlyDuration >= MIN_CLIP_DURATION_FRAMES && endCorrected) {
        result.correctedEndFrame = newEndFrame;
        result.actionType = ActionType.END_ONLY;
        return result;
      }
    }

    // いずれも不正 → スキップ
    result.actionType = ActionType.SKIPPED;
    result.reason = SkipReason.INVALID_DURATION;
    return result;
  }

  // 正常な補正結果
  if (startCorrected) result.correctedStartFrame = newStartFrame;
  if (endCorrected) result.correctedEndFrame = newEndFrame;

  if (startCorrected && endCorrected) {
    result.actionType = ActionType.BOTH;
  } else if (startCorrected) {
    result.actionType = ActionType.START_ONLY;
  } else {
    result.actionType = ActionType.END_ONLY;
  }

  return result;
}

/**
 * 補正結果を実際にクリップへ適用する
 * @param {import('./caption-detector').CaptionClip} caption
 * @param {CorrectionResult} correction
 * @param {number} fps
 * @param {import('./logger').Logger} logger
 * @returns {Promise<boolean>}
 */
async function applyCorrection(caption, correction, fps, logger) {
  try {
    const clip = caption.clipRef;

    // 開始点の補正適用
    if (correction.correctedStartFrame !== null) {
      const startTicks = api.framesToTicks(correction.correctedStartFrame, fps);
      const success = await api.setClipStartTime(clip, startTicks);
      if (!success) {
        logger.error(`"${caption.clipName}" の開始点更新に失敗`);
        return false;
      }
    }

    // 終了点の補正適用
    if (correction.correctedEndFrame !== null) {
      const endTicks = api.framesToTicks(correction.correctedEndFrame, fps);
      const success = await api.setClipEndTime(clip, endTicks);
      if (!success) {
        logger.error(`"${caption.clipName}" の終了点更新に失敗`);
        return false;
      }
    }

    return true;
  } catch (e) {
    logger.error(`"${caption.clipName}" の補正適用エラー: ${e.message}`);
    return false;
  }
}

/**
 * 全キャプションの補正を一括実行
 * @param {import('./caption-detector').CaptionClip[]} captions
 * @param {import('./boundary-extractor').Boundary[]} boundaries
 * @param {number} maxFrameDiff
 * @param {string} correctionTarget
 * @param {number} fps
 * @param {import('./logger').Logger} logger
 * @returns {Promise<ExecutionSummary>}
 */
async function executeCorrections(captions, boundaries, maxFrameDiff, correctionTarget, fps, logger) {
  const summary = {
    totalCount: captions.length,
    successCount: 0,
    skipCount: 0,
    startOnlyCount: 0,
    endOnlyCount: 0,
    bothCount: 0,
    noneCount: 0,
    results: [],
  };

  for (const caption of captions) {
    const correction = calculateCorrection(caption, boundaries, maxFrameDiff, correctionTarget);

    if (correction.actionType === ActionType.NONE) {
      summary.noneCount++;
      logger.info(`"${caption.clipName}" - 補正不要（しきい値内のズレなし）`);
      summary.results.push(correction);
      continue;
    }

    if (correction.actionType === ActionType.SKIPPED) {
      summary.skipCount++;
      const reasonText = getSkipReasonText(correction.reason);
      logger.warn(`"${caption.clipName}" - スキップ: ${reasonText}`);
      summary.results.push(correction);
      continue;
    }

    // 補正を適用
    const applied = await applyCorrection(caption, correction, fps, logger);

    if (applied) {
      summary.successCount++;
      switch (correction.actionType) {
        case ActionType.START_ONLY:
          summary.startOnlyCount++;
          break;
        case ActionType.END_ONLY:
          summary.endOnlyCount++;
          break;
        case ActionType.BOTH:
          summary.bothCount++;
          break;
      }

      const detail = formatCorrectionDetail(correction);
      logger.success(`"${caption.clipName}" - 補正完了: ${detail}`);
    } else {
      correction.actionType = ActionType.SKIPPED;
      correction.reason = SkipReason.UNKNOWN_ERROR;
      summary.skipCount++;
      logger.error(`"${caption.clipName}" - 補正適用に失敗`);
    }

    summary.results.push(correction);
  }

  return summary;
}

/**
 * スキップ理由を日本語テキストに変換
 * @param {string} reason
 * @returns {string}
 */
function getSkipReasonText(reason) {
  switch (reason) {
    case SkipReason.THRESHOLD_EXCEEDED:
      return 'しきい値超過';
    case SkipReason.INVALID_DURATION:
      return '不正な長さ（補正後にクリップ長が不正になるため）';
    case SkipReason.UNSUPPORTED_CLIP:
      return '非対応クリップ';
    case SkipReason.LOCKED_TRACK:
      return 'トラックがロックされています';
    case SkipReason.UNKNOWN_ERROR:
      return '予期しないエラー';
    default:
      return reason || '不明';
  }
}

/**
 * 補正内容の詳細テキストを生成
 * @param {CorrectionResult} correction
 * @returns {string}
 */
function formatCorrectionDetail(correction) {
  const parts = [];
  if (correction.correctedStartFrame !== null) {
    const diff = correction.correctedStartFrame - correction.originalStartFrame;
    const sign = diff >= 0 ? '+' : '';
    parts.push(`開始点 ${sign}${diff}f`);
  }
  if (correction.correctedEndFrame !== null) {
    const diff = correction.correctedEndFrame - correction.originalEndFrame;
    const sign = diff >= 0 ? '+' : '';
    parts.push(`終了点 ${sign}${diff}f`);
  }
  return parts.join(', ');
}

module.exports = {
  findNearestBoundary,
  calculateCorrection,
  applyCorrection,
  executeCorrections,
  getSkipReasonText,
  formatCorrectionDetail,
};
