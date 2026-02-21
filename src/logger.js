/**
 * Caption Fit - ログモジュール
 * 構造化されたログ出力を管理する
 */

const { LogLevel } = require('./constants');

class Logger {
  constructor() {
    this._entries = [];
    this._onUpdate = null;
  }

  /**
   * ログ更新時のコールバックを設定
   * @param {Function} callback
   */
  setOnUpdate(callback) {
    this._onUpdate = callback;
  }

  /**
   * ログエントリを追加
   * @param {string} level - LogLevel値
   * @param {string} message - メッセージ
   * @param {Object} [data] - 追加データ
   */
  add(level, message, data = null) {
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      message,
      data,
    };
    this._entries.push(entry);
    if (this._onUpdate) {
      this._onUpdate(entry);
    }
  }

  info(message, data) {
    this.add(LogLevel.INFO, message, data);
  }

  warn(message, data) {
    this.add(LogLevel.WARN, message, data);
  }

  error(message, data) {
    this.add(LogLevel.ERROR, message, data);
  }

  success(message, data) {
    this.add(LogLevel.SUCCESS, message, data);
  }

  /**
   * すべてのログエントリを取得
   * @returns {Array}
   */
  getEntries() {
    return [...this._entries];
  }

  /**
   * ログをクリア
   */
  clear() {
    this._entries = [];
  }

  /**
   * ログエントリをHTML文字列に整形
   * @param {boolean} [detailed=false] - 詳細モード
   * @returns {string}
   */
  formatAsHtml(detailed = false) {
    if (this._entries.length === 0) {
      return '<p class="log-empty">ログはありません</p>';
    }

    return this._entries
      .map((entry) => {
        const levelClass = `log-${entry.level}`;
        const time = entry.timestamp.substring(11, 19);
        let line = `<div class="${levelClass}">[${time}] ${escapeHtml(entry.message)}`;
        if (detailed && entry.data) {
          line += ` <span class="log-data">${escapeHtml(JSON.stringify(entry.data))}</span>`;
        }
        line += '</div>';
        return line;
      })
      .join('\n');
  }
}

/**
 * HTML特殊文字をエスケープ
 * @param {string} str
 * @returns {string}
 */
function escapeHtml(str) {
  if (typeof str !== 'string') return String(str);
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

module.exports = { Logger };
