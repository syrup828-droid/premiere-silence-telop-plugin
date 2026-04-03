#!/usr/bin/env python3
"""
Premiere Pro XML 無音・雑音カットスクリプト

処理内容:
1. 00:00:00:05（5フレーム）以上の無音部分をカット
2. 前後に 00:00:00:02（2フレーム）のマージンを残す
3. 雑音・環境音と判断できるクリップを自動カット
4. ビデオ・オーディオ両トラックを同期して処理
"""

import xml.etree.ElementTree as ET
import copy
import re
import sys

# === 設定 ===
SILENCE_THRESHOLD_FRAMES = 5   # この値以上の無音ギャップをカット
MARGIN_FRAMES = 2              # カット前後に残すマージン（フレーム）

# 雑音・環境音と判断するクリップ名パターン
NOISE_PATTERNS = [
    r'雑音', r'ノイズ', r'noise', r'環境音', r'ambient',
    r'エアコン', r'マイク.*タッチ', r'マイク.*ノイズ',
    r'風切り', r'ハム', r'hum', r'buzz', r'click',
    r'pop', r'hiss', r'rumble', r'タッチノイズ',
]


def is_noise_clip(clip_name):
    """クリップ名から雑音・環境音かどうかを判定"""
    if not clip_name:
        return False
    for pattern in NOISE_PATTERNS:
        if re.search(pattern, clip_name, re.IGNORECASE):
            return True
    return False


def frames_to_timecode(frames, timebase=30):
    """フレーム数をタイムコード文字列に変換"""
    total_seconds = frames // timebase
    remaining_frames = frames % timebase
    hours = total_seconds // 3600
    minutes = (total_seconds % 3600) // 60
    seconds = total_seconds % 60
    return f"{hours:02d}:{minutes:02d}:{seconds:02d}:{remaining_frames:02d}"


def get_clip_info(clipitem):
    """clipitemから情報を取得"""
    name_el = clipitem.find('name')
    start_el = clipitem.find('start')
    end_el = clipitem.find('end')
    in_el = clipitem.find('in')
    out_el = clipitem.find('out')

    name = name_el.text if name_el is not None else ''
    start = int(start_el.text) if start_el is not None and start_el.text else 0
    end = int(end_el.text) if end_el is not None and end_el.text else 0
    in_point = int(in_el.text) if in_el is not None and in_el.text else 0
    out_point = int(out_el.text) if out_el is not None and out_el.text else 0

    return {
        'name': name,
        'start': start,
        'end': end,
        'in': in_point,
        'out': out_point,
        'element': clipitem,
    }


def analyze_timeline(clips_info, timebase):
    """タイムラインを解析して、無音ギャップと雑音クリップを検出"""
    cuts = []  # (start_frame, end_frame, reason) のリスト

    # 1. 雑音クリップを検出
    noise_clips = []
    for clip in clips_info:
        if is_noise_clip(clip['name']):
            noise_clips.append(clip)
            cuts.append({
                'start': clip['start'],
                'end': clip['end'],
                'reason': f"雑音クリップ除去: 「{clip['name']}」",
                'type': 'noise',
            })

    # 2. 無音ギャップを検出（雑音クリップを除外した通常クリップ間）
    normal_clips = [c for c in clips_info if not is_noise_clip(c['name'])]
    normal_clips.sort(key=lambda c: c['start'])

    for i in range(len(normal_clips) - 1):
        current_end = normal_clips[i]['end']
        next_start = normal_clips[i + 1]['start']
        gap = next_start - current_end

        if gap >= SILENCE_THRESHOLD_FRAMES:
            # マージンを考慮したカット範囲
            cut_start = current_end + MARGIN_FRAMES
            cut_end = next_start - MARGIN_FRAMES

            if cut_end > cut_start:
                cuts.append({
                    'start': cut_start,
                    'end': cut_end,
                    'reason': f"無音カット: {frames_to_timecode(current_end, timebase)}〜{frames_to_timecode(next_start, timebase)} (ギャップ {gap}フレーム)",
                    'type': 'silence',
                })

    # カット範囲をソート
    cuts.sort(key=lambda c: c['start'])
    return cuts, noise_clips


def build_offset_map(cuts):
    """カット範囲からオフセットマップを構築（各位置でどれだけ前に詰めるか）"""
    offsets = []
    cumulative = 0
    for cut in cuts:
        duration = cut['end'] - cut['start']
        offsets.append({
            'cut_start': cut['start'],
            'cut_end': cut['end'],
            'offset_before': cumulative,
            'offset_after': cumulative + duration,
        })
        cumulative += duration
    return offsets, cumulative


def apply_offset(frame, offsets):
    """指定フレーム位置にオフセットを適用"""
    cumulative_offset = 0
    for o in offsets:
        if frame <= o['cut_start']:
            return frame - cumulative_offset
        elif frame <= o['cut_end']:
            # カット範囲内 → カット開始位置に詰める
            return o['cut_start'] - cumulative_offset
        else:
            cumulative_offset = o['offset_after']
    return frame - cumulative_offset


def process_track(track_element, cuts, offsets, noise_clips, timebase, track_type):
    """トラック内のクリップを処理"""
    noise_names = {c['name'] for c in noise_clips}
    clipitems = track_element.findall('clipitem')
    to_remove = []
    modified_count = 0

    for clipitem in clipitems:
        info = get_clip_info(clipitem)

        # 雑音クリップは削除
        if info['name'] in noise_names:
            to_remove.append(clipitem)
            print(f"  [除去] {track_type} クリップ「{info['name']}」"
                  f" ({frames_to_timecode(info['start'], timebase)}〜{frames_to_timecode(info['end'], timebase)})")
            continue

        # カット範囲と重なるクリップがないか確認
        clip_in_cut = False
        for cut in cuts:
            if cut['type'] == 'noise':
                continue
            if info['start'] >= cut['start'] and info['end'] <= cut['end']:
                to_remove.append(clipitem)
                clip_in_cut = True
                break

        if clip_in_cut:
            continue

        # オフセット適用
        new_start = apply_offset(info['start'], offsets)
        new_end = apply_offset(info['end'], offsets)
        new_duration = new_end - new_start

        if new_start != info['start'] or new_end != info['end']:
            start_el = clipitem.find('start')
            end_el = clipitem.find('end')
            duration_el = clipitem.find('duration')

            if start_el is not None:
                start_el.text = str(new_start)
            if end_el is not None:
                end_el.text = str(new_end)
            if duration_el is not None:
                duration_el.text = str(new_duration)

            modified_count += 1
            print(f"  [移動] {track_type} クリップ「{info['name']}」: "
                  f"{frames_to_timecode(info['start'], timebase)}→{frames_to_timecode(new_start, timebase)} "
                  f"〜 {frames_to_timecode(info['end'], timebase)}→{frames_to_timecode(new_end, timebase)}")

    # 雑音クリップを削除
    for item in to_remove:
        track_element.remove(item)

    return len(to_remove), modified_count


def process_xml(input_path, output_path):
    """メイン処理: XMLを読み込み、無音・雑音をカットして出力"""
    print(f"=== Premiere Pro XML 無音・雑音カット処理 ===")
    print(f"入力: {input_path}")
    print(f"出力: {output_path}")
    print(f"無音閾値: {SILENCE_THRESHOLD_FRAMES}フレーム以上")
    print(f"マージン: 前後{MARGIN_FRAMES}フレーム")
    print()

    # XML解析
    tree = ET.parse(input_path)
    root = tree.getroot()

    sequence = root.find('.//sequence')
    if sequence is None:
        print("エラー: <sequence>要素が見つかりません")
        sys.exit(1)

    # タイムベース取得
    rate_el = sequence.find('rate/timebase')
    timebase = int(rate_el.text) if rate_el is not None else 30
    print(f"タイムベース: {timebase} fps")

    # ビデオトラックからクリップ情報を収集（メイン解析用）
    video_tracks = sequence.findall('.//media/video/track')
    audio_tracks = sequence.findall('.//media/audio/track')

    all_clips_info = []
    for track in video_tracks:
        for clipitem in track.findall('clipitem'):
            all_clips_info.append(get_clip_info(clipitem))

    if not all_clips_info:
        print("警告: クリップが見つかりません")
        sys.exit(1)

    print(f"検出クリップ数: {len(all_clips_info)}")
    print()

    # タイムライン解析
    cuts, noise_clips = analyze_timeline(all_clips_info, timebase)

    if not cuts:
        print("カット対象が見つかりませんでした。")
        tree.write(output_path, encoding='UTF-8', xml_declaration=True)
        return

    # カット情報表示
    print("--- 検出されたカット対象 ---")
    total_cut_frames = 0
    for cut in cuts:
        duration = cut['end'] - cut['start']
        total_cut_frames += duration
        print(f"  {cut['reason']}")
        print(f"    カット範囲: {frames_to_timecode(cut['start'], timebase)}〜{frames_to_timecode(cut['end'], timebase)} ({duration}フレーム)")
    print()

    # オフセットマップ構築
    offsets, total_offset = build_offset_map(cuts)

    # 各トラックを処理
    print("--- ビデオトラック処理 ---")
    total_removed = 0
    total_modified = 0
    for i, track in enumerate(video_tracks):
        removed, modified = process_track(track, cuts, offsets, noise_clips, timebase, f"V{i+1}")
        total_removed += removed
        total_modified += modified

    print()
    print("--- オーディオトラック処理 ---")
    for i, track in enumerate(audio_tracks):
        removed, modified = process_track(track, cuts, offsets, noise_clips, timebase, f"A{i+1}")
        total_removed += removed
        total_modified += modified

    # シーケンスdurationを更新
    duration_el = sequence.find('duration')
    if duration_el is not None:
        old_duration = int(duration_el.text)
        new_duration = old_duration - total_offset
        duration_el.text = str(new_duration)
        print(f"\nシーケンス長: {frames_to_timecode(old_duration, timebase)} → {frames_to_timecode(new_duration, timebase)}")

    # XML出力
    tree.write(output_path, encoding='UTF-8', xml_declaration=True)

    # サマリー
    print()
    print("=== 処理結果サマリー ===")
    print(f"除去クリップ数: {total_removed}")
    print(f"移動クリップ数: {total_modified}")
    print(f"総カットフレーム数: {total_cut_frames} ({frames_to_timecode(total_cut_frames, timebase)})")
    print(f"出力ファイル: {output_path}")
    print("処理完了!")


if __name__ == '__main__':
    input_file = 'テスト.xml'
    output_file = 'テスト_カット済み.xml'

    if len(sys.argv) >= 3:
        input_file = sys.argv[1]
        output_file = sys.argv[2]
    elif len(sys.argv) == 2:
        input_file = sys.argv[1]

    process_xml(input_file, output_file)
