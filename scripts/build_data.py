# -*- coding: utf-8 -*-
"""
SSS Prompt Studio 数据深度清洗与结构化提炼脚本

升级特性：
1. 精准去重（自动剔除完全重复的提示词副本）并清理空残片与孤立碎片
2. 保留原始全文（content）与去外壳纯净正文（cleanContent）
3. 深度语义与结构解析：
   - tags：自动提炼 2–4 个风格/运镜/题材创作标签（可点击聚合筛选）
   - shots & totalSec：解析视频分镜时间轴轨道（逐镜秒数与画面动作）
   - refs：提取多图联动占位符（@图片1、@图片2 等）
   - dims：解析【构图】【造型】【光影】等多维度模块，支持弹窗内勾选拼装
   - quotes：提取双引号内台词/气泡文字，支持弹窗内一键改词替换
   - featured：自动识别高信息密度/结构完整的精选提示词用于首屏 3D 主推轮播
"""

import json
import re
import sys
from collections import Counter
from pathlib import Path

# 12 大分类与高定电光微光色盘
CATEGORIES = [
    {"name": "视频分镜", "color": "#6e9bff"},
    {"name": "通用提示词", "color": "#94a3b8"},
    {"name": "游戏角色", "color": "#ff8f50"},
    {"name": "写实摄影", "color": "#38e8c6"},
    {"name": "图生图适配", "color": "#38d2ff"},
    {"name": "卡牌卡面", "color": "#f6c453"},
    {"name": "分镜脚本", "color": "#a982ff"},
    {"name": "书法水墨", "color": "#d184ff"},
    {"name": "图片编辑", "color": "#ff6b8b"},
    {"name": "音乐配乐", "color": "#4ce88a"},
    {"name": "漫画", "color": "#ff70bc"},
    {"name": "SD 系列", "color": "#5ea2ff"},
]

INNER_FIELD_TAGS = {
    "构图", "造型", "风格", "光影", "动作", "视角", "质感", "参考", "背景",
    "题材", "画面内容", "主体", "氛围", "细节", "镜头", "运镜", "场景",
    "色彩", "人物", "服装", "表情", "环境", "特效", "材质", "道具", "配乐",
    "音频", "声音", "台词", "文字", "排版", "构图参考", "画风", "比例",
    "画面", "内容", "要求", "总要求", "注意", "禁止", "负面", "正向",
    "角色", "武器", "姿势", "构图与视角", "光影与氛围", "角色设定",
    "但不是海浪", "没有人",
}

# 语义标签自动提取规则：(展示标签名, 匹配关键词列表)
AUTO_TAG_RULES = [
    ("一镜到底", ["一镜到底", "一键到底", "不要切镜头"]),
    ("手持运镜", ["手持拍摄", "呼吸感", "镜头跟随", "拉高到"]),
    ("MAPPA赛璐璐", ["MAPPA", "赛璐璐"]),
    ("UE5 3A级", ["虚幻引擎", "UE5", "UE4", "3A", "PS5游戏"]),
    ("黑白网点", ["黑白漫画", "网点纸", "周刊少年Jump"]),
    ("胶片纪实", ["BBC纪录片", "柯达相机", "胶片", "普利策摄影", "DV拍摄"]),
    ("低饱和电影", ["低饱和度", "张艺谋电影", "电影风格", "电影质感"]),
    ("国风古韵", ["国风", "中国古代", "汉服", "仙侠", "水墨", "书法", "古风"]),
    ("高能打斗", ["打斗", "挥砍", "砍刀", "镰刀", "飞踢", "对抗", "功夫", "枪斗术"]),
    ("暗黑奇幻", ["暗黑", "诡异", "恐怖", "地狱", "玄幻", "堕落", "压迫感"]),
    ("科幻赛博", ["科幻", "赛博", "机械", "机甲", "未来科技", "太空", "宇宙"]),
    ("低角度仰拍", ["仰视角", "低角度仰", "仰拍"]),
    ("上帝俯视角", ["俯视角", "上帝俯瞰", "垂直俯"]),
    ("过肩特写", ["过肩视角", "近景特写", "大特写"]),
    ("逆光光影", ["逆光", "侧逆光", "斑驳光影", "轮廓光"]),
    ("三视图设定", ["三视图", "双视图", "45度视图"]),
    ("像素复古", ["像素画", "像素化"]),
    ("4K高清", ["高清电影4K", "4K电影", "高清4K"]),
]


def is_pure_separator(line: str) -> bool:
    s = line.strip()
    return bool(s) and bool(re.match(r"^[=\-—_~*#·]{2,}$", s))


def parse_section_header(line: str):
    s = line.strip()
    if not s or is_pure_separator(s):
        return False, "", False

    if re.match(r"^[=\-]{2,}.+[=\-]{2,}$", s):
        is_end = "↑" in s
        cleaned = re.sub(r"^[=\-\s【】↓↑]+|[=\-\s【】↓↑]+$", "", s).strip()
        cleaned = re.sub(r"[=]{2,}|[-]{3,}", " ", cleaned).strip()
        if cleaned.upper() in {"AAA", "BBB", "CCC", "DDD", "HHH", "VVV", "N", "UP", "COOL"}:
            return True, "", False
        return True, cleaned, is_end

    if re.match(r"^&\s*[^&]{1,20}\s*&$", s):
        return True, "", False

    if re.match(r"^《[^》]{1,24}》$", s):
        return True, s.strip("《》").strip(), False

    return False, "", False


def is_standalone_tag_line(line: str) -> bool:
    s = line.strip()
    if not (s.startswith("【") and s.endswith("】")):
        return False
    if "】【" in s:
        return False
    inner = s[1:-1].strip()
    if not inner or len(inner) > 36:
        return False
    if inner in INNER_FIELD_TAGS:
        return False
    if any(p in inner for p in ["，", "。", "；", "：", "!", "！", "？", "?", "、"]) and len(inner) > 14:
        return False
    return True


def is_new_prefixed_entry(line: str) -> bool:
    s = line.strip()
    m = re.match(r"^【([^】\n]{1,50})】\s*【", s)
    if not m:
        return False
    return m.group(1).strip() not in INNER_FIELD_TAGS


def parse_raw_blocks(text: str):
    lines = text.splitlines()
    blocks = []
    cur_section = ""
    cur_lines = []
    depth = 0

    header_title = "SSS-提示词"
    header_subtitle = "仅供参考"
    start_idx = 0
    for i in range(min(10, len(lines))):
        s = lines[i].strip()
        if s.startswith("SSS-") or "提示词" in s:
            header_title = s
        elif s == "仅供参考":
            header_subtitle = s
        elif is_pure_separator(s):
            start_idx = i + 1
            break

    def flush():
        nonlocal cur_lines, depth
        joined = "\n".join(cur_lines).strip()
        cur_lines = []
        depth = 0
        if not joined:
            return
        stripped_sym = re.sub(r"[\s【】=\-—_~*#·]+", "", joined)
        if not stripped_sym:
            return
        if len(joined) <= 22 and joined.endswith("：") and "【" not in joined:
            return
        blocks.append((cur_section, joined))

    i = start_idx
    n = len(lines)
    while i < n:
        raw_line = lines[i]
        s = raw_line.strip()

        if not s:
            if depth == 0:
                if len(cur_lines) == 1 and is_standalone_tag_line(cur_lines[0]):
                    j = i + 1
                    while j < n and not lines[j].strip():
                        j += 1
                    if j < n and lines[j].strip().startswith("【") and not is_new_prefixed_entry(lines[j]):
                        cur_lines.append("")
                        i += 1
                        continue
                flush()
            else:
                j = i + 1
                while j < n and not lines[j].strip():
                    j += 1
                next_s = lines[j].strip() if j < n else ""
                is_sec, _, _ = parse_section_header(next_s)
                if is_sec or is_new_prefixed_entry(next_s) or (is_pure_separator(next_s) and "=" in next_s and len(next_s) >= 5):
                    flush()
                else:
                    cur_lines.append("")
            i += 1
            continue

        is_sec, sec_name, is_end = parse_section_header(s)
        if is_sec and (depth == 0 or s.startswith("==")):
            flush()
            cur_section = "" if is_end else sec_name
            i += 1
            continue

        if is_pure_separator(s):
            if depth == 0:
                flush()
                if "=" in s and len(s) >= 8 and not cur_section.endswith("区"):
                    cur_section = ""
            else:
                if "=" in s and len(s) >= 5:
                    flush()
                else:
                    lookahead_close = False
                    for k in range(i + 1, min(n, i + 15)):
                        ks = lines[k].strip()
                        if "】" in ks:
                            lookahead_close = True
                            break
                        if is_new_prefixed_entry(ks) or (is_pure_separator(ks) and "=" in ks):
                            break
                    if lookahead_close:
                        cur_lines.append(raw_line.rstrip())
                    else:
                        flush()
            i += 1
            continue

        if cur_lines and is_new_prefixed_entry(s):
            flush()

        if depth == 0 and cur_lines and is_standalone_tag_line(s):
            if not (len(cur_lines) == 1 and is_standalone_tag_line(cur_lines[0])):
                flush()

        cur_lines.append(raw_line.rstrip())
        depth = max(0, depth + raw_line.count("【") - raw_line.count("】"))
        i += 1

    flush()
    return header_title, header_subtitle, blocks


def strip_outer_brackets(text: str) -> str:
    s = text.strip()
    if not (s.startswith("【") and s.endswith("】")):
        return s
    depth = 0
    for idx, ch in enumerate(s):
        if ch == "【":
            depth += 1
        elif ch == "】":
            depth -= 1
            if depth == 0:
                return s[1:-1].strip() if idx == len(s) - 1 else s
    return s


def normalize_clean_text(text: str) -> str:
    """规范化纯净正文中的多余连续空行与尾随空白"""
    lines = [ln.rstrip() for ln in text.splitlines()]
    out = []
    blank_run = 0
    for ln in lines:
        if not ln.strip():
            blank_run += 1
            if blank_run <= 1:
                out.append("")
        else:
            blank_run = 0
            out.append(ln)
    return "\n".join(out).strip()


def extract_model_and_clean_body(content: str, section: str):
    text = content.strip()

    m = re.match(r"^【([^】\n]{1,50})】\s*(【[\s\S]*)$", text)
    if m and m.group(1).strip() not in INNER_FIELD_TAGS:
        model = m.group(1).strip()
        rest = m.group(2).strip()
        score_match = re.match(r"^【([\s\S]+?)】【(\d+分)】$", rest)
        if score_match:
            clean_body = f"{score_match.group(1).strip()}（参考评分：{score_match.group(2)}）"
            return model, normalize_clean_text(clean_body)
        clean_body = strip_outer_brackets(rest)
        if clean_body.startswith("【") and clean_body.count("【") > clean_body.count("】"):
            clean_body = clean_body[1:].strip()
        if clean_body.endswith("】") and clean_body.count("】") > clean_body.count("【"):
            clean_body = clean_body[:-1].strip()
        return model, normalize_clean_text(clean_body)

    lines = text.splitlines()
    if len(lines) >= 2 and is_standalone_tag_line(lines[0]):
        model = lines[0].strip()[1:-1].strip()
        rest = "\n".join(lines[1:]).strip()
        clean_body = strip_outer_brackets(rest)
        if clean_body.startswith("【") and clean_body.count("【") > clean_body.count("】"):
            clean_body = clean_body[1:].strip()
        if clean_body.endswith("】") and clean_body.count("】") > clean_body.count("【"):
            clean_body = clean_body[:-1].strip()
        return model, normalize_clean_text(clean_body)

    clean_body = strip_outer_brackets(text)
    if clean_body.startswith("【") and clean_body.count("【") > clean_body.count("】"):
        clean_body = clean_body[1:].strip()
    if clean_body.endswith("】") and clean_body.count("】") > clean_body.count("【"):
        clean_body = clean_body[:-1].strip()
    clean_body = normalize_clean_text(clean_body)

    sec_clean = section.strip()
    if sec_clean:
        for kw, label in [
            ("SD2.5", "SD2.5"),
            ("SD", "SD"),
            ("minimax music", "minimax music-3"),
            ("Gim2.5", "Gim2.5"),
            ("QIM2.1", "QIM2.1"),
            ("QI2.1", "QI2.1"),
            ("MOSS", "MOSS"),
            ("BLENDER", "BLENDER"),
            ("UE-POSE", "UE-POSE"),
            ("句哥", "句哥基底"),
            ("小满", "小满"),
            ("情景分镜", "情景分镜"),
            ("水墨", "水墨"),
            ("像素画", "像素画"),
            ("卡牌", "卡牌卡面"),
        ]:
            if kw.lower() in sec_clean.lower():
                return label, clean_body

    if re.search(r"((^|\n)\s*\d+\s*[-~～]?\s*\d*\s*秒\s*[:：]|第\s*\d+\s*[-~～]?\s*\d*\s*秒|视频一[镜键]到底|作为视频首帧)", text):
        return "视频分镜", clean_body
    if "赛璐璐" in text or "MAPPA" in text:
        return "二次元动画", clean_body
    if "BBC纪录片" in text or "柯达相机" in text or "普利策摄影" in text or "张艺谋电影风格" in text:
        return "写实摄影", clean_body
    if "虚幻引擎5渲染的游戏" in text or "即时战略游戏" in text or "标准三视图" in text:
        return "游戏设计", clean_body
    if "黑白漫画" in text or "网点纸" in text:
        return "黑白漫画", clean_body
    if "书法" in text or "狂草" in text or "水墨" in text:
        return "书法水墨", clean_body
    if "@图" in text or "@Image" in text:
        return "多图参考", clean_body

    return "通用提示词", clean_body


def polish_title_text(raw: str, max_len: int = 30) -> str:
    s = raw.strip()
    without_parens = re.sub(r"[（(][^（）()]*[）)]", "", s).strip()
    if len(without_parens) >= 6:
        s = without_parens
    for lp, rp in [("（", "）"), ("(", ")"), ("【", "】")]:
        if s.count(lp) > s.count(rp):
            idx = s.rfind(lp)
            s = s[:idx] if idx >= 4 else s.replace(lp, "")
        if s.count(rp) > s.count(lp):
            s = s.replace(rp, "")
    s = re.sub(r"\s+", " ", s).strip(" ，,。：:;；、·-—\"“”'‘’")
    if len(s) > max_len:
        s = s[:max_len].rstrip(" ，,。：:;；、的了和与在") + "…"
    return s


def extract_title(model: str, clean_body: str, section: str) -> str:
    for field in ["画面内容", "主体", "核心场景", "场景"]:
        m = re.search(rf"【{field}】\s*([^\n【】]{{4,80}})", clean_body)
        if m:
            polished = polish_title_text(m.group(1), 30)
            if len(polished) >= 4:
                return polished

    parts = [p.strip() for p in re.split(r"[-—_/]", model) if p.strip()]
    if len(parts) == 2 and parts[0].upper() == "MOSS" and len(parts[1]) >= 2 and parts[1] not in {"漫画", "游戏", "打斗", "写实", "现实", "书法", "玄"}:
        return parts[1]

    timeline_match = re.search(r"(?:^|\n)\s*(?:第?\s*\d+\s*[-~～]?\s*\d*\s*秒)\s*[:：]\s*([^\n]{6,90})", clean_body)
    if timeline_match:
        tl_raw = re.sub(r"^(镜头直接从@图片\d+\s*(这张图)?\s*(直接)?开始(作为视频首帧)?[，,。\s]*)", "", timeline_match.group(1)).strip()
        tl_no_paren = re.sub(r"[（(][^（）()]{0,80}[）)]", "", tl_raw)
        tl_clauses = [c.strip() for c in re.split(r"[，,。；;]", tl_no_paren) if len(c.strip()) >= 5]
        if tl_clauses:
            polished = polish_title_text(tl_clauses[0], 30)
            if len(polished) >= 5:
                return polished

    clean = re.sub(r"【[^】]{1,12}】", " ", clean_body)
    clean = re.sub(r"\s+", " ", clean).strip()
    clean_no_paren = re.sub(r"[（(][^（）()]{0,80}[）)]", "", clean)
    clauses = [c.strip() for c in re.split(r"[，,。\n；;！!？?]", clean_no_paren) if c.strip()]

    skip_exact = {
        "仰视角", "俯视角", "近景", "近景特写", "特写", "中景", "全景", "远景",
        "斜侧面视角", "高清", "电影", "冷色调", "暖色调", "唯美", "古代", "中国古代",
        "汉服", "时尚", "前卫", "个性", "悬疑", "深海中", "森林中", "总要求",
        "浅景深", "截图", "低饱和度", "暗色调", "竖版比例", "竖屏尺寸", "去噪点",
        "黑色背景", "白色背景", "实拍照片", "瞬间镜头", "高清4K", "高清电影4K",
        "不要定格的画面", "角色动作快准狠", "不要背景音乐", "视频没有背景音乐",
        "铅笔线条保持", "不要穿模", "场景保持", "场景不要变形",
        "光影对比强烈", "精致风格", "流畅的线条", "更流畅", "是动画", "剧场版", "TV动画",
        "8090年老动画", "pixiv热门作品", "是中国造型画法", "带有手绘的灵活感", "灵动感",
        "电影风格", "立体感", "富有层次", "不规则设计", "简约造型", "抽象美感", "视觉冲击力",
        "简化精炼结构", "不是3D的", "不是三渲二的", "不是动画",
    }
    skip_prefix = (
        "总要求", "注意", "BBC纪录片", "画风的黑线", "高清", "角色的质感和光影",
        "赛璐璐", "MAPPA", "普利策", "谷歌搜索", "张艺谋", "柯达相机", "日剧截图",
        "80年代", "90年代", "低角度", "虚幻引擎", "PS5游戏", "镜头带有手持",
        "不要高速", "不要慢放", "不要切镜头", "视频一键到底", "视频一镜到底",
        "物体不要", "材质", "纹理粗糙", "角色按照", "保持@", "严格按照@",
        "事物要有", "角色的状态", "铅笔线条", "画面中有大面积", "结构细节",
        "结构只有", "线条流畅", "轮廓变化", "好菜坞", "好莱坞", "美院毕业",
        "后现代抽象", "超现实主义", "宣传片设计", "游戏过场动画", "4K电影",
        "摄影大奖", "韩国电影色调", "没有化妆", "紧张的情况", "中国造型画法",
        "国产动画夸张", "笔触是飞白", "粗细变化", "大比例大透视", "暗色网点",
        "简化精炼", "极简结构",
    )

    for c in clauses[:28]:
        c_strip = re.sub(r"^(第?\s*\d+\s*[-~～]?\s*\d*\s*秒\s*[:：]|镜头直接从|贴地视角非常低的低角度仰拍视角[:：]?)", "", c).strip()
        if len(c_strip) < 5 or c_strip in skip_exact or c_strip.startswith(skip_prefix):
            continue
        polished = polish_title_text(c_strip, 30)
        if len(polished) >= 4:
            return polished

    if len(parts) >= 3:
        tail = parts[1:] if parts[0].upper() in {"MOSS", "H3", "GIM2.5", "GIM2", "MJ", "QIM", "QI2.1", "SD", "N"} else parts
        return " · ".join(tail)[:30]

    if clauses:
        return polish_title_text(clauses[0], 30)
    return section[:30] if section else model


def classify_prompt(model: str, content: str, section: str) -> str:
    m_low = model.lower()
    s_low = section.lower()
    c_low = content.lower()
    head = f"{model} {section}".lower()

    if any(k in head for k in ["music", "suno", "纯音乐", "音乐", "配乐", "伴奏"]):
        return "音乐配乐"
    if re.search(r"(唱诗班|英雄颂歌|上海爵士|脉动式贝斯|打碟|rap伴奏|纯音乐|埙\s+侘寂风)", c_low):
        return "音乐配乐"

    if re.search(r"(^|[^a-z])sd(\s*2\.[05]|\s*系列)?($|[^a-z])", m_low) or s_low in {"sd", "sd2.5", "sd2.0"}:
        if not re.search(r"((^|\n)\s*\d+\s*[-~～]?\s*\d*\s*秒\s*[:：]|第\s*\d+\s*[-~～]?\s*\d*\s*秒)", content):
            return "SD 系列"

    if any(k in head for k in ["书法", "水墨", "狂草", "国画", "毛笔"]):
        return "书法水墨"
    if any(k in content[:240] for k in ["飞白书法", "狂草", "泼墨风格", "浓墨，纯黑", "水墨画风", "水墨晕染", "日本著名的书法家", "书法，浓墨"]):
        return "书法水墨"

    if any(k in head for k in ["卡牌", "卡面", "牌面"]):
        return "卡牌卡面"
    if "moss-" in m_low and len(model) <= 12 and "赛璐璐平涂风格的日本动画风格" in content and "MAPPA" in content and len(content) < 280:
        idiom_hints = [
            "计", "打尽", "救赵", "为主", "茅庐", "皆兵", "作气", "破釜", "卧薪",
            "四面", "借刀", "声东", "无中", "暗度", "隔岸", "笑里", "李代", "顺手",
            "打草", "借尸", "调虎", "欲擒", "抛砖", "擒贼", "釜底", "混水", "金蝉",
            "关门", "远交", "假途", "偷梁", "指桑", "假痴", "上屋", "树上", "美人",
            "连环", "走为",
        ]
        if any(k in model for k in idiom_hints):
            return "卡牌卡面"

    if any(k in head for k in ["图片编辑", "改图", "编辑"]):
        return "图片编辑"
    stripped = content.strip()
    if re.match(r"^【?(把这个角色改为|改为黑白矢量线|转换成立体的线稿|头上加蓝色的十字|两边小臂都有十字线|把\s*@图片\d+\s*的|去掉图中|将图中|把图中)", stripped):
        return "图片编辑"
    if len(stripped) < 120 and any(k in stripped for k in ["C4D布线拓扑", "改为老年状态", "改为斜侧面，武器改为", "全改为韭菜叶"]):
        return "图片编辑"

    if any(k in head for k in ["视频", "h3", "15s", "20s", "10s", "30s", "15秒", "gs-2", "飙车", "无关镜联动", "无限流适配"]):
        return "视频分镜"
    if re.search(r"((^|\n)\s*\d+\s*[-~～]?\s*\d*\s*秒\s*[:：]|第\s*\d+\s*[-~～]?\s*\d*\s*秒\s*[:：]|视频一[镜键]到底|作为视频首帧|视频没有背景音乐|不要背景音乐|镜头跟随@)", content):
        return "视频分镜"

    if any(k in head for k in ["漫画", "条漫", "日漫"]):
        return "漫画"
    if any(k in content for k in ["黑白漫画风格", "周刊少年Jump", "週刊少年ジャンプ", "网点纸", "椭圆形气泡框", "竖排文字：“"]):
        return "漫画"

    if any(k in head for k in ["分镜", "多子镜", "多小图", "故事板", "竖屏大头-对话", "四格", "九宫格"]):
        return "分镜脚本"
    if any(k in content[:260] for k in ["三个分镜", "四个分镜", "六个分镜", "九宫格", "4宫格", "多子镜", "分镜草图", "画面分为", "分镜图"]):
        return "分镜脚本"

    if any(k in head for k in ["适配", "迁移", "m用g改", "转二次元", "演绎原设", "图生图", "gim2.5", "gim2", "qim", "qi2.1"]):
        return "图生图适配"
    if re.search(r"(严格按照@图片|保持@图片\d+\s*的画风|按照@图\d+\s*的(风格|示意图)|材质迁移|动作迁移|参考@图)", content[:200]):
        return "图生图适配"

    if any(k in head for k in ["游戏", "角色", "三视图", "双视图", "rts", "ue-", "blender", "打斗", "像素", "四足", "生物", "侠鹿斗", "pose", "神话"]):
        return "游戏角色"
    if any(k in content[:260] for k in ["标准三视图", "斜侧面45度视图", "RTS单位", "即时战略游戏", "虚幻引擎5渲染的游戏", "PS5游戏大作", "像素化", "游戏过场动画", "魔兽争霸CG", "艾尔登法环", "黑神话：悟空"]) and "写实" not in head and "现实" not in head:
        return "游戏角色"

    if any(k in head for k in ["写实", "现实", "摄影", "真人", "实拍", "室内", "动物", "纪录片", "拟真", "照片", "电影", "朦胧"]):
        return "写实摄影"
    if any(k in content[:300] for k in ["BBC纪录片", "普利策摄影", "柯达相机", "实拍照片", "生活照", "普通手机拍摄的照片", "DV拍摄", "电影质感", "张艺谋电影风格", "胶片相机", "胶片摄影", "写实摄影"]):
        return "写实摄影"

    return "通用提示词"


def extract_auto_tags(clean_body: str, model: str) -> list:
    """自动提炼最多 3 个高辨识度创作风格/镜头标签"""
    haystack = f"{model} {clean_body}".lower()
    tags = []
    for tag_name, keywords in AUTO_TAG_RULES:
        if any(kw.lower() in haystack for kw in keywords):
            tags.append(tag_name)
            if len(tags) >= 3:
                break
    return tags


def extract_timeline_shots(clean_body: str):
    """
    解析视频时间轴脚本，返回 (preface, shots, total_sec)
    支持：'3秒：...'、'第0-3秒：...'、'1-4秒：...'
    """
    lines = clean_body.splitlines()
    pattern = re.compile(r"^\s*(第?\s*(\d+)\s*(?:[-~～]\s*(\d+))?\s*秒)\s*[:：]\s*(.*)$")
    preface_lines = []
    shots = []

    for ln in lines:
        m = pattern.match(ln)
        if m:
            label = m.group(1).strip()
            a = int(m.group(2))
            b = int(m.group(3)) if m.group(3) else None
            # 如果是范围（如 5-8秒），时长为 b-a；否则为单镜秒数 a
            dur = max(1, b - a) if b is not None and b > a else max(1, a)
            shots.append({"label": label, "dur": dur, "text": m.group(4).strip()})
        else:
            if shots:
                if ln.strip():
                    shots[-1]["text"] = (shots[-1]["text"] + "\n" + ln.strip()).strip()
            else:
                if ln.strip():
                    preface_lines.append(ln.strip())

    if len(shots) < 2:
        return "", [], 0

    # 计算总时长：若是范围递增（如 第0-3秒 / 第25-30秒）取末尾秒数，否则累加
    has_ranges = any(re.search(r"[-~～]", s["label"]) for s in shots)
    if has_ranges:
        nums = [int(n) for s in shots for n in re.findall(r"\d+", s["label"])]
        total_sec = max(nums) if nums else sum(s["dur"] for s in shots)
    else:
        total_sec = sum(s["dur"] for s in shots)

    return "\n".join(preface_lines), shots, total_sec


def extract_dimensions(clean_body: str):
    """解析多维度模块（【构图】...【造型】...【光影】...），返回模块列表"""
    dim_pattern = re.compile(
        r"^(【(?:构图|造型|风格|光影|动作|视角|质感|参考|背景|题材|画面内容|主体|氛围|细节|镜头|运镜|场景|色彩|人物|服装|表情|环境|特效|材质|道具)】)\s*(.*)$"
    )
    dims = []
    intro = []
    for ln in clean_body.splitlines():
        s = ln.strip()
        if not s:
            continue
        m = dim_pattern.match(s)
        if m:
            dims.append({"name": m.group(1).strip("【】"), "text": m.group(2).strip()})
        else:
            if dims:
                dims[-1]["text"] = (dims[-1]["text"] + " " + s).strip()
            else:
                intro.append(s)

    if len(dims) < 3:
        return "", []
    return "\n".join(intro), dims


def extract_refs(clean_body: str) -> list:
    """提取去重后的 @图片1 / @图2 / @Image 1 引用列表"""
    found = re.findall(r"@(?:图片|图|Image|image)\s*\d+", clean_body)
    seen = []
    for r in found:
        norm = re.sub(r"\s+", "", r)
        if norm not in seen:
            seen.append(norm)
    return seen[:8]


def extract_quotes(clean_body: str) -> list:
    """提取双引号内可替换台词/文字（长度 2–28 字）"""
    found = re.findall(r"“([^”\n]{2,28})”", clean_body)
    seen = []
    for q in found:
        if q not in seen:
            seen.append(q)
    return seen[:4]


def infer_model_family(model: str, category: str) -> str:
    """将零散前缀归纳为 6 大清晰模型族群，方便非原作者按工具检索"""
    m = model.lower()
    if "moss" in m:
        return "MOSS"
    if "h3" in m or "gs-2" in m or "无限流" in m or category == "视频分镜":
        return "H3 视频"
    if any(k in m for k in ["gim", "qim", "qi2", "m用g改"]):
        return "GIM·QIM"
    if "mj" in m:
        return "MJ"
    if re.search(r"(^|[^a-z])sd(\s*2|\s*系列|$)", m) or category == "SD 系列":
        return "SD"
    if any(k in m for k in ["music", "suno"]) or category == "音乐配乐":
        return "MiniMax 音乐"
    return "通用生态"


def infer_modality(category: str, has_timeline: bool, has_refs: bool) -> str:
    """标注适用创作模态"""
    if category == "音乐配乐":
        return "AI 配乐"
    if category == "视频分镜" or has_timeline:
        return "图生视频"
    if category in {"图片编辑", "图生图适配"} or has_refs:
        return "图生图 / 编辑"
    return "文生图"


def build():
    root = Path(__file__).resolve().parent.parent
    src_file = root / "data" / "【SSS-提示词-20261126】.txt"
    if not src_file.exists():
        print(f"未找到原始提示词文件: {src_file}", file=sys.stderr)
        sys.exit(1)

    text = src_file.read_text(encoding="utf-8-sig")
    header_title, header_subtitle, raw_blocks = parse_raw_blocks(text)

    prompts = []
    seen_fingerprints = set()
    dup_skipped = 0
    noise_skipped = 0

    for section, content in raw_blocks:
        model, clean_body = extract_model_and_clean_body(content, section)

        # 过滤空内容与极短无意义残片（音乐配乐短标签保留）
        category = classify_prompt(model, content, section)
        if len(clean_body.strip()) < 10 or (len(clean_body.strip()) < 14 and category != "音乐配乐"):
            noise_skipped += 1
            continue

        # 按正文指纹精准去重（保留首次出现的完整版本）
        fp = re.sub(r"\s+", "", clean_body)
        if fp in seen_fingerprints:
            dup_skipped += 1
            continue
        seen_fingerprints.add(fp)

        title = extract_title(model, clean_body, section)
        tags = extract_auto_tags(clean_body, model)
        preface, shots, total_sec = extract_timeline_shots(clean_body)
        dim_intro, dims = extract_dimensions(clean_body)
        refs = extract_refs(clean_body)
        quotes = extract_quotes(clean_body)

        # 计算精选标记（多镜时间轴 / 多维度结构 / 高表现力漫画与摄影）
        is_featured = (
            len(shots) >= 4
            or len(dims) >= 5
            or (len(tags) >= 3 and 140 <= len(clean_body) <= 750)
            or (len(quotes) >= 1 and len(clean_body) >= 150)
        )

        family = infer_model_family(model, category)
        modality = infer_modality(category, bool(shots), bool(refs))

        item = {
            "id": len(prompts) + 1,
            "model": model,
            "family": family,
            "modality": modality,
            "category": category,
            "title": title,
            "section": section,
            "content": content,
            "cleanContent": clean_body,
            "chars": len(clean_body),
            "rawChars": len(content),
            "tags": tags,
            "refs": refs,
            "quotes": quotes,
            "featured": is_featured,
        }
        if shots:
            item["timeline"] = {
                "preface": preface,
                "totalSec": total_sec,
                "shots": shots,
            }
        if dims:
            item["dimensions"] = {
                "intro": dim_intro,
                "items": dims,
            }

        prompts.append(item)

    # 计算「推荐混排」顺序（按 12 大场景轮询交错，高完整度精选优先，避免首屏全是同一分类）
    buckets = {}
    for p in prompts:
        buckets.setdefault(p["category"], []).append(p)
    for cat_name, arr in buckets.items():
        arr.sort(
            key=lambda x: (
                0 if x["featured"] else 1,
                0 if "timeline" in x or "dimensions" in x else 1,
                -min(len(x["tags"]), 3),
                abs(x["chars"] - 280),
            )
        )

    # 首屏交错展示最有视觉代表性的分类轮序
    showcase_order = [
        "视频分镜", "写实摄影", "游戏角色", "漫画",
        "卡牌卡面", "书法水墨", "图生图适配", "分镜脚本",
        "音乐配乐", "通用提示词", "图片编辑", "SD 系列",
    ]
    rank = 1
    pointers = {c: 0 for c in showcase_order}
    while True:
        progressed = False
        for c in showcase_order:
            arr = buckets.get(c, [])
            idx = pointers[c]
            if idx < len(arr):
                arr[idx]["rank"] = rank
                rank += 1
                pointers[c] += 1
                progressed = True
        if not progressed:
            break

    cat_counts = Counter(p["category"] for p in prompts)
    family_counts = Counter(p["family"] for p in prompts)
    tag_counts = Counter(t for p in prompts for t in p["tags"])
    total_chars = sum(p["chars"] for p in prompts)

    sorted_categories = sorted(
        [
            {
                "name": c["name"],
                "color": c["color"],
                "count": cat_counts.get(c["name"], 0),
            }
            for c in CATEGORIES
        ],
        key=lambda x: -x["count"],
    )

    family_order = ["MOSS", "H3 视频", "GIM·QIM", "MJ", "SD", "MiniMax 音乐", "通用生态"]
    families = [
        {"name": f, "count": family_counts.get(f, 0)}
        for f in family_order
        if family_counts.get(f, 0) > 0
    ]

    hot_tags = [{"name": k, "count": v} for k, v in tag_counts.most_common(14)]

    date_match = re.search(r"(\d{4})(\d{2})(\d{2})", header_title)
    edition = f"{date_match.group(1)}.{date_match.group(2)}" if date_match else "2026"

    payload = {
        "meta": {
            "brand": "SSS",
            "brandSub": "COSMIC ARCHIVE",
            "edition": f"ARCHIVE {edition} // 去重精编版",
            "title": "SSS 创意提示词工坊",
            "subtitle": "自动去重提炼的 12 场景视觉与分镜语料库 · 支持视频时间轴拆解、多维拼装、变量改词与本地图文对照",
            "sourceFile": src_file.name,
            "totalPrompts": len(prompts),
            "dedupedCount": dup_skipped,
            "totalCategories": len(sorted_categories),
            "totalChars": total_chars,
            "timelineCount": sum(1 for p in prompts if "timeline" in p),
            "refsCount": sum(1 for p in prompts if p["refs"]),
            "dimsCount": sum(1 for p in prompts if "dimensions" in p),
            "featuredCount": sum(1 for p in prompts if p["featured"]),
        },
        "categories": sorted_categories,
        "families": families,
        "hotTags": hot_tags,
        "prompts": prompts,
    }

    json_path = root / "data" / "prompts.json"
    json_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")

    js_path = root / "assets" / "prompts.js"
    js_content = "window.PROMPT_DATA = " + json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n"
    js_path.write_text(js_content, encoding="utf-8")

    print(f"精编构建成功！")
    print(f"有效提示词: {len(prompts)} 条（已自动去重 {dup_skipped} 条重复副本，清除 {noise_skipped} 条无效残片）")
    print(f"纯净总字数: {total_chars:,} 字 ({total_chars / 10000:.1f} 万)")
    print(f"特征统计: 视频时间轴={payload['meta']['timelineCount']}, 多图参考={payload['meta']['refsCount']}, 多维结构={payload['meta']['dimsCount']}, 精选={payload['meta']['featuredCount']}")
    print("热门自动标签 Top 10:", ", ".join(f"{t['name']}({t['count']})" for t in hot_tags[:10]))


if __name__ == "__main__":
    build()
