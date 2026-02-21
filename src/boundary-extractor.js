/**
 * Caption Fit - 境界抽出モジュール
 * 基準トラック上のクリップ境界（開始点・終了点）をフレーム単位で抽出する
 */

const { BoundaryType } = require('./constants');
const api = require('./premiere-api');

/**
 * 基準境界データ
 * @typedef {Object} Boundary
 * @property {number} timeFrame - フレーム位置
 * @property {string} boundaryType - 'start' or 'end'
 * @property {string} sourceTrackType - 'video' or 'audio'
 * @property {number} sourceTrackIndex - トラック番号（1-based）
 * @property {string} sourceClipName - クリップ名（ログ用）
 */

/**
 * 指定トラックからクリップ境界一覧を抽出
 * @param {Object} sequence - Premiereシーケンスオブジェクト
 * @param {string} trackType - TrackType.VIDEO or TrackType.AUDIO
 * @param {number} trackIndex - 1-based トラック番号
 * @param {number} fps - シーケンスFPS
 * @param {import('./logger').Logger} logger
 * @returns {Promise<{ boundaries: Boundary[], error: string|null }>}
 */
async function extractBoundaries(sequence, trackType, trackIndex, fps, logger) {
  const { clips, track, error } = await api.getTrackClips(sequence, trackType, trackIndex);

  if (error) {
    return { boundaries: [], error };
  }

  if (!clips || clips.length === 0) {
    return { boundaries: [], error: null };
  }

  // トラックロック確認（読み取りは可能だが警告を出す）
  if (track) {
    const locked = await api.isTrackLocked(track);
    if (locked) {
      logger.warn(
        `基準トラック（${trackType} ${trackIndex}）はロックされていますが、読み取りは続行します`
      );
    }
  }

  const boundaries = [];

  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    try {
      const { startTicks, endTicks } = await api.getClipTimeRange(clip);
      const clipName = await api.getClipName(clip);
      const startFrame = api.ticksToFrames(startTicks, fps);
      const endFrame = api.ticksToFrames(endTicks, fps);

      boundaries.push({
        timeFrame: startFrame,
        boundaryType: BoundaryType.START,
        sourceTrackType: trackType,
        sourceTrackIndex: trackIndex,
        sourceClipName: clipName,
      });

      boundaries.push({
        timeFrame: endFrame,
        boundaryType: BoundaryType.END,
        sourceTrackType: trackType,
        sourceTrackIndex: trackIndex,
        sourceClipName: clipName,
      });
    } catch (e) {
      logger.warn(`基準クリップ ${i + 1} の境界取得に失敗: ${e.message}`);
    }
  }

  // フレーム位置でソート
  boundaries.sort((a, b) => a.timeFrame - b.timeFrame);

  // 重複除去（同一フレーム・同一種別の境界）
  const unique = [];
  const seen = new Set();
  for (const b of boundaries) {
    const key = `${b.timeFrame}_${b.boundaryType}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(b);
    }
  }

  return { boundaries: unique, error: null };
}

module.exports = { extractBoundaries };
