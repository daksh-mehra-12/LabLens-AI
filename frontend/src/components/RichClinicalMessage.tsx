import React from 'react';

interface RichClinicalMessageProps {
  content: string;
  compact?: boolean;
  tone?: 'light' | 'inverted';
}

function renderInlineSegments(text: string, tone: 'light' | 'inverted'): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Matches **bold**, *italic*, or `code` safely without HTML injection
  const tokenRegex = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong
          key={`b-${keyIdx++}`}
          className={tone === 'inverted' ? 'font-bold text-white' : 'font-bold text-[#10241F]'}
        >
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
      nodes.push(
        <em
          key={`i-${keyIdx++}`}
          className={tone === 'inverted' ? 'italic text-teal-100' : 'italic text-[#2C4A42] font-medium'}
        >
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`c-${keyIdx++}`}
          className={
            tone === 'inverted'
              ? 'px-1 py-0.5 rounded bg-white/15 font-mono text-[11px] text-teal-100'
              : 'px-1.5 py-0.5 rounded bg-[#E6F2EE] font-mono text-[11px] text-[#0F5C4D] font-semibold'
          }
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

export const RichClinicalMessage: React.FC<RichClinicalMessageProps> = ({
  content,
  compact = false,
  tone = 'light',
}) => {
  const lines = (content || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];

  let listItems: Array<{ ordered: boolean; text: string }> = [];
  let blockKey = 0;

  const flushList = () => {
    if (listItems.length === 0) return;
    const isOrdered = listItems[0].ordered;
    const Tag = isOrdered ? 'ol' : 'ul';
    blocks.push(
      <Tag
        key={`list-${blockKey++}`}
        className={`${
          isOrdered ? 'list-decimal' : 'list-disc'
        } pl-5 space-y-1.5 ${compact ? 'my-1.5' : 'my-2'} ${
          tone === 'inverted' ? 'text-white/95 marker:text-teal-200' : 'text-[#213530] marker:text-[#0F5C4D]'
        }`}
      >
        {listItems.map((item, idx) => (
          <li key={idx} className="leading-relaxed">
            {renderInlineSegments(item.text, tone)}
          </li>
        ))}
      </Tag>
    );
    listItems = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      flushList();
      continue;
    }

    // Horizontal divider
    if (/^[-*_]{3,}$/.test(trimmed)) {
      flushList();
      blocks.push(
        <hr
          key={`hr-${blockKey++}`}
          className={tone === 'inverted' ? 'border-white/20 my-2.5' : 'border-[#C7DDD4] my-3'}
        />
      );
      continue;
    }

    // H1 heading
    const h1 = trimmed.match(/^#\s+(.+)$/);
    if (h1) {
      flushList();
      blocks.push(
        <h2
          key={`h1-${blockKey++}`}
          className={`${compact ? 'text-[13.5px]' : 'text-[15px]'} font-extrabold tracking-tight mt-2.5 first:mt-0 mb-1.5 pb-1 border-b ${
            tone === 'inverted'
              ? 'text-white border-white/20'
              : 'text-[#0B3D33] border-[#CBE0D8]'
          }`}
        >
          {renderInlineSegments(h1[1], tone)}
        </h2>
      );
      continue;
    }

    // H2 heading
    const h2 = trimmed.match(/^##\s+(.+)$/);
    if (h2) {
      flushList();
      blocks.push(
        <h3
          key={`h2-${blockKey++}`}
          className={`${compact ? 'text-[13px]' : 'text-[14px]'} font-extrabold tracking-tight mt-3 first:mt-0 mb-1.5 flex items-center gap-2 ${
            tone === 'inverted' ? 'text-teal-100' : 'text-[#0F5C4D]'
          }`}
        >
          <span
            className={`w-1.5 h-3.5 rounded-full shrink-0 ${
              tone === 'inverted' ? 'bg-teal-300' : 'bg-[#0F5C4D]'
            }`}
          />
          <span>{renderInlineSegments(h2[1], tone)}</span>
        </h3>
      );
      continue;
    }

    // H3 / H4 subheading
    const h3 = trimmed.match(/^#{3,4}\s+(.+)$/);
    if (h3) {
      flushList();
      blocks.push(
        <h4
          key={`h3-${blockKey++}`}
          className={`${compact ? 'text-[12px]' : 'text-[12.5px]'} font-bold uppercase tracking-wide mt-2.5 first:mt-0 mb-1 ${
            tone === 'inverted' ? 'text-teal-200' : 'text-[#1F4A3F]'
          }`}
        >
          {renderInlineSegments(h3[1], tone)}
        </h4>
      );
      continue;
    }

    // Standalone bold subheading line like "**What This Means:**"
    const standaloneBold = trimmed.match(/^\*\*([^*]{3,80})\*\*:?$/);
    if (standaloneBold) {
      flushList();
      blocks.push(
        <h4
          key={`sb-${blockKey++}`}
          className={`${compact ? 'text-[12px]' : 'text-[13px]'} font-bold mt-2.5 first:mt-0 mb-1 ${
            tone === 'inverted' ? 'text-teal-200' : 'text-[#0F5C4D]'
          }`}
        >
          {standaloneBold[1]}
        </h4>
      );
      continue;
    }

    // Bullet item
    const bullet = trimmed.match(/^[-*•]\s+(.+)$/);
    if (bullet) {
      if (listItems.length > 0 && listItems[0].ordered) flushList();
      listItems.push({ ordered: false, text: bullet[1] });
      continue;
    }

    // Numbered item
    const ordered = trimmed.match(/^\d+[.)]\s+(.+)$/);
    if (ordered) {
      if (listItems.length > 0 && !listItems[0].ordered) flushList();
      listItems.push({ ordered: true, text: ordered[1] });
      continue;
    }

    // Blockquote / clinical note
    const quote = trimmed.match(/^>\s+(.+)$/);
    if (quote) {
      flushList();
      blocks.push(
        <div
          key={`q-${blockKey++}`}
          className={`my-2 pl-3 py-1.5 border-l-2 rounded-r-lg text-[11.5px] leading-relaxed ${
            tone === 'inverted'
              ? 'border-teal-300 bg-white/10 text-teal-50'
              : 'border-[#0F5C4D] bg-[#EAF4F0] text-[#173A32]'
          }`}
        >
          {renderInlineSegments(quote[1], tone)}
        </div>
      );
      continue;
    }

    flushList();
    blocks.push(
      <p
        key={`p-${blockKey++}`}
        className={`leading-relaxed ${compact ? 'my-1' : 'my-1.5'} first:mt-0 last:mb-0 ${
          tone === 'inverted' ? 'text-white/95' : 'text-[#213530]'
        }`}
      >
        {renderInlineSegments(trimmed, tone)}
      </p>
    );
  }

  flushList();

  return <div className="rich-clinical-message space-y-0.5">{blocks}</div>;
};
