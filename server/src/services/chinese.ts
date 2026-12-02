const CJK_CHAR_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
// Match contiguous Chinese phrases (including Chinese punctuation/spaces between Han characters)
const CJK_SEGMENT_RE =
  /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+(?:[\s，。！？、；：“”‘’（）《》【】—…·]*[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+)*/g;

export interface ChineseDetectionResult {
  hasChinese: boolean;
  segments: string[];
}

export function containsChinese(text: string): boolean {
  return CJK_CHAR_RE.test(text);
}

export function detectChineseSegments(text: string): ChineseDetectionResult {
  if (!text || !CJK_CHAR_RE.test(text)) {
    return { hasChinese: false, segments: [] };
  }

  const matches = text.match(CJK_SEGMENT_RE) ?? [];
  const cleaned = matches
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  return {
    hasChinese: cleaned.length > 0,
    segments: cleaned,
  };
}
