/**
 * Caption Fit - キャプション検出モジュール
 * 指定ビデオトラック上のグラフィッククリップを検出する
 */

const { TrackType } = require('./constants');
const api = require('./premiere-api');

/**
 * キャプションクリップデータ
 * @typedef {Object} CaptionClip
 * @property {Object} clipRef - Premiereクリップオブジェクト参照
 * @property {string} clipName - クリップ名
 * @property {number} trackIndex - トラック番号（1-based）
 * @property {number} startFrame - 開始フレーム
 * @property {number} endFrame - 終了フレーム
 * @property {number} durationFrames - 長さ（フレーム）
 * @property {number} startTicks - 開始Ticks
 * @property {number} endTicks - 終了Ticks
 * @property {boolean} isGraphicCaption - グラフィッククリップ判定結果
 */

/**
 * 指定ビデオトラック上のグラフィックキャプションを検出
 * @param {Object} sequence - Premiereシーケンスオブジェクト
 * @param {number} trackIndex - 1-based ビデオトラック番号
 * @param {number} fps - シーケンスFPS
 * @param {import('./logger').Logger} logger
 * @returns {Promise<{ captions: CaptionClip[], error: string|null }>}
 */
async function detectCaptions(sequence, trackIndex, fps, logger) {
  const { clips, track, error } = await api.getTrackClips(
    sequence,
    TrackType.VIDEO,
    trackIndex
  );

  if (error) {
    return { captions: [], error };
  }

  if (!clips || clips.length === 0) {
    return { captions: [], error: null };
  }

  // 対象トラックがロックされていないか確認
  if (track) {
    const locked = await api.isTrackLocked(track);
    if (locked) {
      return {
        captions: [],
        error: `キャプショントラック（V${trackIndex}）がロックされています。ロックを解除してください`,
      };
    }
  }

  const captions = [];

  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    try {
      const { startTicks, endTicks } = await api.getClipTimeRange(clip);
      const clipName = await api.getClipName(clip);
      const startFrame = api.ticksToFrames(startTicks, fps);
      const endFrame = api.ticksToFrames(endTicks, fps);
      const durationFrames = endFrame - startFrame;

      // グラフィッククリップ判定
      // ビデオトラック上のクリップはグラフィックキャプション候補とする
      // 字幕トラック（C1等）のクリップは対象外（この関数はビデオトラックのみ対象）
      const isGraphic = await isGraphicClip(clip);

      if (!isGraphic) {
        logger.info(`クリップ "${clipName}" は対象外（非グラフィック）としてスキップ`);
        continue;
      }

      captions.push({
        clipRef: clip,
        clipName,
        trackIndex,
        startFrame,
        endFrame,
        durationFrames,
        startTicks,
        endTicks,
        isGraphicCaption: true,
      });
    } catch (e) {
      logger.warn(`キャプションクリップ ${i + 1} の取得に失敗: ${e.message}`);
    }
  }

  return { captions, error: null };
}

/**
 * クリップがグラフィッククリップかどうか判定
 * Premiere ProのUXP APIで取得できるmediaTypeを基に判定する
 * @param {Object} clip
 * @returns {Promise<boolean>}
 */
async function isGraphicClip(clip) {
  try {
    // UXP API ではビデオトラック上のクリップはすべてビデオメディアとして扱われる
    // グラフィッククリップかどうかはprojectItemのタイプやクリップの種類で判定
    // ビデオトラック上に存在する時点で基本的にグラフィックキャプション候補
    // 初期版では、ビデオトラック上のすべてのクリップを対象とする
    // 将来的にはmogrt判定等を追加する
    return true;
  } catch (e) {
    return false;
  }
}

module.exports = { detectCaptions };
