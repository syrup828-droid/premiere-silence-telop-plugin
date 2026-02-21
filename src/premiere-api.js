/**
 * Caption Fit - Premiere Pro API統合レイヤー
 * UXP経由でPremiere Proのシーケンス・トラック・クリップ情報にアクセスする
 */

const { TrackType, BoundaryType } = require('./constants');

/**
 * Premiere Proアプリケーション情報を取得
 * @returns {{ version: string, name: string }}
 */
function getAppInfo() {
  const app = require('premierepro');
  return {
    version: app.version || 'unknown',
    name: app.name || 'Premiere Pro',
  };
}

/**
 * Premiere Proバージョン文字列を取得
 * @returns {string}
 */
function getVersion() {
  try {
    const info = getAppInfo();
    return info.version;
  } catch (e) {
    return 'unknown';
  }
}

/**
 * アクティブシーケンスを取得
 * @returns {Promise<Object|null>} シーケンスオブジェクトまたはnull
 */
async function getActiveSequence() {
  const ppro = require('premierepro');
  const project = await ppro.Project.getActiveProject();
  if (!project) return null;
  const sequence = await project.getActiveSequence();
  return sequence || null;
}

/**
 * シーケンスのFPSを取得（Ticks精度）
 * @param {Object} sequence
 * @returns {Promise<number>} FPS値
 */
async function getSequenceFps(sequence) {
  const settings = await sequence.getSettings();
  if (settings && settings.videoFrameRate) {
    const ticksPerSecond = 254016000000;
    const ticks = settings.videoFrameRate.ticks;
    if (ticks && ticks > 0) {
      return ticksPerSecond / ticks;
    }
  }
  // フォールバック: 一般的な値
  return 29.97;
}

/**
 * Ticks値をフレーム番号に変換
 * @param {number|string} ticks
 * @param {number} fps
 * @returns {number}
 */
function ticksToFrames(ticks, fps) {
  const ticksPerSecond = 254016000000;
  const ticksNum = typeof ticks === 'string' ? parseInt(ticks, 10) : ticks;
  const seconds = ticksNum / ticksPerSecond;
  return Math.round(seconds * fps);
}

/**
 * フレーム番号をTicks値に変換
 * @param {number} frames
 * @param {number} fps
 * @returns {number}
 */
function framesToTicks(frames, fps) {
  const ticksPerSecond = 254016000000;
  const seconds = frames / fps;
  return Math.round(seconds * ticksPerSecond);
}

/**
 * シーケンス名を取得
 * @param {Object} sequence
 * @returns {Promise<string>}
 */
async function getSequenceName(sequence) {
  return (await sequence.name) || 'Untitled';
}

/**
 * 指定トラックのクリップ一覧を取得
 * @param {Object} sequence
 * @param {string} trackType - TrackType.VIDEO or TrackType.AUDIO
 * @param {number} trackIndex - 1-based
 * @returns {Promise<{ clips: Array, track: Object, error: string|null }>}
 */
async function getTrackClips(sequence, trackType, trackIndex) {
  try {
    let tracks;
    if (trackType === TrackType.VIDEO) {
      tracks = await sequence.videoTracks;
    } else {
      tracks = await sequence.audioTracks;
    }

    if (!tracks || tracks.length === 0) {
      return { clips: [], track: null, error: '指定種別のトラックが存在しません' };
    }

    // trackIndex は 1-based、配列は 0-based
    const zeroIndex = trackIndex - 1;
    if (zeroIndex < 0 || zeroIndex >= tracks.length) {
      return {
        clips: [],
        track: null,
        error: `トラック番号 ${trackIndex} は範囲外です（最大: ${tracks.length}）`,
      };
    }

    const track = tracks[zeroIndex];
    const clips = await track.clips;
    return { clips: clips || [], track, error: null };
  } catch (e) {
    return { clips: [], track: null, error: `トラック取得エラー: ${e.message}` };
  }
}

/**
 * トラック数を取得
 * @param {Object} sequence
 * @param {string} trackType
 * @returns {Promise<number>}
 */
async function getTrackCount(sequence, trackType) {
  try {
    const tracks =
      trackType === TrackType.VIDEO
        ? await sequence.videoTracks
        : await sequence.audioTracks;
    return tracks ? tracks.length : 0;
  } catch (e) {
    return 0;
  }
}

/**
 * クリップの開始・終了Ticks値を取得
 * @param {Object} clip
 * @returns {Promise<{ startTicks: number, endTicks: number }>}
 */
async function getClipTimeRange(clip) {
  const startTime = await clip.startTime;
  const endTime = await clip.endTime;
  const startTicks = startTime ? startTime.ticks : 0;
  const endTicks = endTime ? endTime.ticks : 0;
  return { startTicks, endTicks };
}

/**
 * クリップのタイプを取得（グラフィッククリップ判定用）
 * @param {Object} clip
 * @returns {Promise<number>} クリップタイプ値
 */
async function getClipType(clip) {
  try {
    return await clip.mediaType;
  } catch (e) {
    return -1;
  }
}

/**
 * クリップの名前を取得
 * @param {Object} clip
 * @returns {Promise<string>}
 */
async function getClipName(clip) {
  try {
    return (await clip.name) || '';
  } catch (e) {
    return '';
  }
}

/**
 * トラックがロックされているか確認
 * @param {Object} track
 * @returns {Promise<boolean>}
 */
async function isTrackLocked(track) {
  try {
    return (await track.isLocked()) || false;
  } catch (e) {
    return false;
  }
}

/**
 * クリップの開始時間を設定（Ticks）
 * @param {Object} clip
 * @param {number} ticks
 * @returns {Promise<boolean>}
 */
async function setClipStartTime(clip, ticks) {
  try {
    const ppro = require('premierepro');
    const time = new ppro.TickTime();
    time.ticks = ticks;
    await clip.setStartTime(time);
    return true;
  } catch (e) {
    console.error('setClipStartTime failed:', e);
    return false;
  }
}

/**
 * クリップの終了時間を設定（Ticks）
 * @param {Object} clip
 * @param {number} ticks
 * @returns {Promise<boolean>}
 */
async function setClipEndTime(clip, ticks) {
  try {
    const ppro = require('premierepro');
    const time = new ppro.TickTime();
    time.ticks = ticks;
    await clip.setEndTime(time);
    return true;
  } catch (e) {
    console.error('setClipEndTime failed:', e);
    return false;
  }
}

module.exports = {
  getAppInfo,
  getVersion,
  getActiveSequence,
  getSequenceFps,
  getSequenceName,
  getTrackClips,
  getTrackCount,
  getClipTimeRange,
  getClipType,
  getClipName,
  isTrackLocked,
  setClipStartTime,
  setClipEndTime,
  ticksToFrames,
  framesToTicks,
};
