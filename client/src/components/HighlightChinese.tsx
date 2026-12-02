import React from 'react';

const CJK_SPLIT_RE =
  /([\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+(?:[\s，。！？、；：“”‘’（）《》【】—…·]*[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+)*)/g;

interface Props {
  text: string;
  inverted?: boolean;
}

export const HighlightChinese: React.FC<Props> = ({ text, inverted = false }) => {
  const parts = text.split(CJK_SPLIT_RE);
  return (
    <>
      {parts.map((part, idx) => {
        if (!part) return null;
        const isChinese = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(part);
        if (!isChinese) {
          return <React.Fragment key={idx}>{part}</React.Fragment>;
        }
        return (
          <span
            key={idx}
            className={
              inverted
                ? 'mx-0.5 inline-block rounded px-1.5 py-0.5 bg-amber-300/25 text-amber-100 font-medium underline decoration-amber-300/70 underline-offset-2'
                : 'mx-0.5 inline-block rounded px-1.5 py-0.5 bg-amber-100 text-amber-900 font-medium border border-amber-200'
            }
          >
            {part}
          </span>
        );
      })}
    </>
  );
};
