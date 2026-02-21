/**
 * Caption Fit - 設定管理モジュール
 * JSON形式で設定を保存・復元する
 */

const { DefaultSettings } = require('./constants');

const STORAGE_KEY = 'captionFitSettings';

class Settings {
  constructor() {
    this._values = { ...DefaultSettings };
  }

  /**
   * 設定値を取得
   * @param {string} key
   * @returns {*}
   */
  get(key) {
    return this._values[key];
  }

  /**
   * すべての設定値を取得
   * @returns {Object}
   */
  getAll() {
    return { ...this._values };
  }

  /**
   * 設定値を更新
   * @param {string} key
   * @param {*} value
   */
  set(key, value) {
    this._values[key] = value;
  }

  /**
   * 複数の設定値を一括更新
   * @param {Object} values
   */
  update(values) {
    Object.assign(this._values, values);
  }

  /**
   * ローカルストレージへ保存
   */
  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this._values));
    } catch (e) {
      console.warn('Caption Fit: 設定の保存に失敗しました', e);
    }
  }

  /**
   * ローカルストレージから復元
   */
  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        // デフォルト値とマージして欠落キーを補完
        this._values = { ...DefaultSettings, ...parsed };
      }
    } catch (e) {
      console.warn('Caption Fit: 設定の復元に失敗しました', e);
      this._values = { ...DefaultSettings };
    }
  }

  /**
   * 設定をデフォルトにリセット
   */
  reset() {
    this._values = { ...DefaultSettings };
  }
}

module.exports = { Settings };
