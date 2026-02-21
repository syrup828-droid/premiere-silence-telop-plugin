/**
 * Caption Fit - メインモジュール
 * パネルUI操作とモジュール統合
 */

const { TrackType, CorrectionTarget, Validation, DefaultSettings, LogLevel } = require('./constants');
const { Logger } = require('./logger');
const { Settings } = require('./settings');
const { extractBoundaries } = require('./boundary-extractor');
const { detectCaptions } = require('./caption-detector');
const { executeCorrections } = require('./correction-engine');
const api = require('./premiere-api');

// グローバルインスタンス
const logger = new Logger();
const settings = new Settings();

/** 実行中フラグ */
let isRunning = false;

// ----- UI要素参照 -----
let elSequenceName;
let elFps;
let elRefTrackType;
let elRefTrackIndex;
let elCaptionTrackIndex;
let elMaxFrameDiff;
let elCorrectionTarget;
let elExecuteBtn;
let elLogOutput;
let elLogDetail;
let elStatus;

/**
 * パネル初期化
 */
function initPanel() {
  // UI要素を取得
  elSequenceName = document.getElementById('sequence-name');
  elFps = document.getElementById('sequence-fps');
  elRefTrackType = document.getElementById('ref-track-type');
  elRefTrackIndex = document.getElementById('ref-track-index');
  elCaptionTrackIndex = document.getElementById('caption-track-index');
  elMaxFrameDiff = document.getElementById('max-frame-diff');
  elCorrectionTarget = document.getElementById('correction-target');
  elExecuteBtn = document.getElementById('execute-btn');
  elLogOutput = document.getElementById('log-output');
  elLogDetail = document.getElementById('log-detail');
  elStatus = document.getElementById('status-bar');

  // 設定復元
  settings.load();
  restoreSettingsToUI();

  // ログコールバック設定
  logger.setOnUpdate((entry) => {
    appendLogEntry(entry);
  });

  // イベントリスナー
  elExecuteBtn.addEventListener('click', onExecute);

  // 入力バリデーション
  elRefTrackIndex.addEventListener('input', validateInputs);
  elCaptionTrackIndex.addEventListener('input', validateInputs);
  elMaxFrameDiff.addEventListener('input', validateInputs);

  // 設定変更時の自動保存
  elRefTrackType.addEventListener('change', saveCurrentSettings);
  elRefTrackIndex.addEventListener('change', saveCurrentSettings);
  elCaptionTrackIndex.addEventListener('change', saveCurrentSettings);
  elMaxFrameDiff.addEventListener('change', saveCurrentSettings);
  elCorrectionTarget.addEventListener('change', saveCurrentSettings);

  // リフレッシュボタン
  const refreshBtn = document.getElementById('refresh-btn');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', refreshSequenceInfo);
  }

  // 初期バリデーション
  validateInputs();

  // シーケンス情報取得
  refreshSequenceInfo();
}

/**
 * シーケンス情報をUIに表示
 */
async function refreshSequenceInfo() {
  try {
    const sequence = await api.getActiveSequence();
    if (!sequence) {
      elSequenceName.textContent = '（シーケンスなし）';
      elFps.textContent = '-';
      return;
    }

    const name = await api.getSequenceName(sequence);
    const fps = await api.getSequenceFps(sequence);
    elSequenceName.textContent = name;
    elFps.textContent = `${fps.toFixed(2)} fps`;
  } catch (e) {
    elSequenceName.textContent = '（取得エラー）';
    elFps.textContent = '-';
    console.error('refreshSequenceInfo error:', e);
  }
}

/**
 * 入力バリデーション
 * @returns {boolean}
 */
function validateInputs() {
  const errors = [];

  const refIdx = parseInt(elRefTrackIndex.value, 10);
  if (isNaN(refIdx) || refIdx < Validation.MIN_TRACK_INDEX) {
    errors.push('基準トラック番号は1以上の整数を入力してください');
    elRefTrackIndex.classList.add('input-error');
  } else {
    elRefTrackIndex.classList.remove('input-error');
  }

  const capIdx = parseInt(elCaptionTrackIndex.value, 10);
  if (isNaN(capIdx) || capIdx < Validation.MIN_TRACK_INDEX) {
    errors.push('キャプショントラック番号は1以上の整数を入力してください');
    elCaptionTrackIndex.classList.add('input-error');
  } else {
    elCaptionTrackIndex.classList.remove('input-error');
  }

  const maxDiff = parseInt(elMaxFrameDiff.value, 10);
  if (isNaN(maxDiff) || maxDiff < Validation.MIN_FRAME_DIFF || maxDiff > Validation.MAX_FRAME_DIFF) {
    errors.push(`最大フレーム差は${Validation.MIN_FRAME_DIFF}〜${Validation.MAX_FRAME_DIFF}の整数を入力してください`);
    elMaxFrameDiff.classList.add('input-error');
  } else {
    elMaxFrameDiff.classList.remove('input-error');
  }

  const isValid = errors.length === 0;
  elExecuteBtn.disabled = !isValid || isRunning;

  if (!isValid) {
    setStatus(errors[0], 'error');
  } else {
    setStatus('実行可能', 'ready');
  }

  return isValid;
}

/**
 * 現在のUI値を設定として保存
 */
function saveCurrentSettings() {
  settings.update({
    referenceTrackType: elRefTrackType.value,
    referenceTrackIndex: parseInt(elRefTrackIndex.value, 10) || DefaultSettings.referenceTrackIndex,
    captionTrackIndex: parseInt(elCaptionTrackIndex.value, 10) || DefaultSettings.captionTrackIndex,
    maxFrameDiff: parseInt(elMaxFrameDiff.value, 10) || DefaultSettings.maxFrameDiff,
    correctionTarget: elCorrectionTarget.value,
  });
  settings.save();
}

/**
 * 設定値をUIに復元
 */
function restoreSettingsToUI() {
  const s = settings.getAll();
  elRefTrackType.value = s.referenceTrackType || DefaultSettings.referenceTrackType;
  elRefTrackIndex.value = s.referenceTrackIndex || DefaultSettings.referenceTrackIndex;
  elCaptionTrackIndex.value = s.captionTrackIndex || DefaultSettings.captionTrackIndex;
  elMaxFrameDiff.value = s.maxFrameDiff || DefaultSettings.maxFrameDiff;
  elCorrectionTarget.value = s.correctionTarget || DefaultSettings.correctionTarget;
}

/**
 * 整列実行
 */
async function onExecute() {
  if (isRunning) return;
  if (!validateInputs()) return;

  isRunning = true;
  elExecuteBtn.disabled = true;
  setStatus('処理中...', 'running');
  logger.clear();
  clearLogDisplay();

  try {
    // パラメータ取得
    const refTrackType = elRefTrackType.value;
    const refTrackIndex = parseInt(elRefTrackIndex.value, 10);
    const captionTrackIndex = parseInt(elCaptionTrackIndex.value, 10);
    const maxFrameDiff = parseInt(elMaxFrameDiff.value, 10);
    const correctionTarget = elCorrectionTarget.value;
    const isDetailedLog = elLogDetail && elLogDetail.checked;

    // バージョン情報ログ
    const version = api.getVersion();
    logger.info(`Premiere Pro バージョン: ${version}`);
    logger.info(`Caption Fit v1.0.0 - 整列処理開始`);

    // アクティブシーケンス取得
    const sequence = await api.getActiveSequence();
    if (!sequence) {
      logger.error('アクティブシーケンスがありません。シーケンスを開いてください。');
      setStatus('エラー: シーケンスなし', 'error');
      return;
    }

    const seqName = await api.getSequenceName(sequence);
    const fps = await api.getSequenceFps(sequence);
    logger.info(`シーケンス: "${seqName}" (${fps.toFixed(2)} fps)`);

    // 基準境界の抽出
    logger.info(`基準トラック: ${refTrackType === TrackType.VIDEO ? 'ビデオ' : 'オーディオ'} ${refTrackIndex}`);
    const { boundaries, error: boundaryError } = await extractBoundaries(
      sequence,
      refTrackType,
      refTrackIndex,
      fps,
      logger
    );

    if (boundaryError) {
      logger.error(`基準境界抽出エラー: ${boundaryError}`);
      setStatus('エラー: 基準トラック', 'error');
      return;
    }

    if (boundaries.length === 0) {
      logger.warn('基準トラックにクリップがありません。処理を終了します。');
      setStatus('警告: 基準境界0件', 'warn');
      return;
    }

    logger.info(`基準境界: ${boundaries.length} 件抽出`);

    // キャプション検出
    logger.info(`キャプショントラック: V${captionTrackIndex}`);
    const { captions, error: captionError } = await detectCaptions(
      sequence,
      captionTrackIndex,
      fps,
      logger
    );

    if (captionError) {
      logger.error(`キャプション検出エラー: ${captionError}`);
      setStatus('エラー: キャプショントラック', 'error');
      return;
    }

    if (captions.length === 0) {
      logger.warn('補正対象のキャプションが見つかりません。処理を終了します。');
      setStatus('警告: 対象0件', 'warn');
      return;
    }

    logger.info(`補正対象キャプション: ${captions.length} 件検出`);

    // 補正パラメータログ
    const targetLabel =
      correctionTarget === CorrectionTarget.BOTH
        ? '開始点＋終了点'
        : correctionTarget === CorrectionTarget.START_ONLY
          ? '開始点のみ'
          : '終了点のみ';
    logger.info(`補正設定: 最大フレーム差=${maxFrameDiff}, 対象=${targetLabel}`);

    // 補正実行
    logger.info('--- 補正処理開始 ---');
    const summary = await executeCorrections(
      captions,
      boundaries,
      maxFrameDiff,
      correctionTarget,
      fps,
      logger
    );

    // サマリーログ
    logger.info('--- 処理結果サマリー ---');
    logger.info(`対象件数: ${summary.totalCount}`);
    logger.success(`補正成功: ${summary.successCount} 件`);
    if (summary.bothCount > 0) logger.info(`  両点補正: ${summary.bothCount} 件`);
    if (summary.startOnlyCount > 0) logger.info(`  開始点のみ: ${summary.startOnlyCount} 件`);
    if (summary.endOnlyCount > 0) logger.info(`  終了点のみ: ${summary.endOnlyCount} 件`);
    if (summary.noneCount > 0) logger.info(`補正不要: ${summary.noneCount} 件`);
    if (summary.skipCount > 0) logger.warn(`スキップ: ${summary.skipCount} 件`);

    setStatus(
      `完了: ${summary.successCount}/${summary.totalCount} 件補正`,
      summary.skipCount > 0 ? 'warn' : 'success'
    );
  } catch (e) {
    logger.error(`予期しないエラー: ${e.message}`);
    setStatus('エラー発生', 'error');
    console.error('Caption Fit execution error:', e);
  } finally {
    isRunning = false;
    elExecuteBtn.disabled = false;
    validateInputs();
  }
}

/**
 * ステータスバーを更新
 * @param {string} message
 * @param {string} type - 'ready' | 'running' | 'success' | 'warn' | 'error'
 */
function setStatus(message, type) {
  if (!elStatus) return;
  elStatus.textContent = message;
  elStatus.className = `status-bar status-${type}`;
}

/**
 * ログ表示をクリア
 */
function clearLogDisplay() {
  if (elLogOutput) {
    elLogOutput.innerHTML = '';
  }
}

/**
 * ログエントリをUI表示に追加
 * @param {Object} entry
 */
function appendLogEntry(entry) {
  if (!elLogOutput) return;
  const div = document.createElement('div');
  div.className = `log-${entry.level}`;
  const time = entry.timestamp.substring(11, 19);
  div.textContent = `[${time}] ${entry.message}`;
  elLogOutput.appendChild(div);
  // スクロールを最下部へ
  elLogOutput.scrollTop = elLogOutput.scrollHeight;
}

module.exports = { initPanel };
