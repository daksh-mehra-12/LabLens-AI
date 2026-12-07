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
          className="font-semibold text-white"
        >
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
      nodes.push(
        <em
          key={`i-${keyIdx++}`}
          className={tone === 'inverted' ? 'italic text-zinc-300' : 'italic text-zinc-200/90 font-medium'}
        >
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`c-${keyIdx++}`}
          className="px-1.5 py-0.5 rounded bg-white/[0.08] border border-white/[0.1] font-mono text-[11px] text-zinc-200 font-medium"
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
        } pl-5 space-y-1.5 ${compact ? 'my-1.5' : 'my-2'} text-zinc-200 marker:text-zinc-300`}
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

    if (/^[-*_]{3,}$/.test(trimmed)) {
      flushList();
      blocks.push(
        <hr
          key={`hr-${blockKey++}`}
          className="border-white/[0.1] my-2.5"
        />
      );
      continue;
    }

    const h1 = trimmed.match(/^#\s+(.+)$/);
    if (h1) {
      flushList();
      blocks.push(
        <h2
          key={`h1-${blockKey++}`}
          className={`${compact ? 'text-[13.5px]' : 'text-[15px]'} font-semibold tracking-tight mt-2.5 first:mt-0 mb-1.5 pb-1 border-b text-white border-white/[0.1]`}
        >
          {renderInlineSegments(h1[1], tone)}
        </h2>
      );
      continue;
    }

    const h2 = trimmed.match(/^##\s+(.+)$/);
    if (h2) {
      flushList();
      blocks.push(
        <h3
          key={`h2-${blockKey++}`}
          className={`${compact ? 'text-[13px]' : 'text-[14px]'} font-semibold tracking-tight mt-3 first:mt-0 mb-1.5 text-white`}
        >
          {renderInlineSegments(h2[1], tone)}
        </h3>
      );
      continue;
    }

    const h3 = trimmed.match(/^#{3,4}\s+(.+)$/);
    if (h3) {
      flushList();
      blocks.push(
        <h4
          key={`h3-${blockKey++}`}
          className={`${compact ? 'text-[11.5px]' : 'text-[12px]'} font-semibold uppercase tracking-wide mt-2.5 first:mt-0 mb-1 text-zinc-200`}
        >
          {renderInlineSegments(h3[1], tone)}
        </h4>
      );
      continue;
    }

    const standaloneBold = trimmed.match(/^\*\*([^*]{3,80})\*\*:?$/);
    if (standaloneBold) {
      flushList();
      blocks.push(
        <h4
          key={`sb-${blockKey++}`}
          className={`${compact ? 'text-[12px]' : 'text-[13px]'} font-semibold mt-2.5 first:mt-0 mb-1 text-zinc-200`}
        >
          {standaloneBold[1]}
        </h4>
      );
      continue;
    }

    const bullet = trimmed.match(/^[-*•]\s+(.+)$/);
    if (bullet) {
      if (listItems.length > 0 && listItems[0].ordered) flushList();
      listItems.push({ ordered: false, text: bullet[1] });
      continue;
    }

    const ordered = trimmed.match(/^\d+[.)]\s+(.+)$/);
    if (ordered) {
      if (listItems.length > 0 && !listItems[0].ordered) flushList();
      listItems.push({ ordered: true, text: ordered[1] });
      continue;
    }

    const quote = trimmed.match(/^>\s+(.+)$/);
    if (quote) {
      flushList();
      blocks.push(
        <div
          key={`q-${blockKey++}`}
          className="my-2 px-3 py-2 border border-white/[0.09] bg-white/[0.03] text-zinc-300 rounded-lg text-[11.5px] leading-relaxed"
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
        className={`leading-relaxed ${compact ? 'my-1' : 'my-1.5'} first:mt-0 last:mb-0 text-zinc-200`}
      >
        {renderInlineSegments(trimmed, tone)}
      </p>
    );
  }

  flushList();

  return <div className="rich-clinical-message space-y-0.5">{blocks}</div>;
};
