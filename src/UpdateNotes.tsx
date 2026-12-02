import { Fragment, type ReactNode } from 'react';

const INLINE_PATTERN = /(`[^`\n]+`|!?\[[^\]\n]*\]\([^)\n]*\)|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|\*[^*\n]+\*|(?<![\w])_[^_\n]+_(?![\w]))/g;
const HEADING_PATTERN = /^(#{1,6})\s+(.*)$/;
const UNORDERED_PATTERN = /^\s*[-*+]\s+(.*)$/;
const ORDERED_PATTERN = /^\s*\d{1,9}[.)]\s+(.*)$/;
const RULE_PATTERN = /^\s*([-*_])\1{2,}\s*$/;

function renderInline(source: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let key = 0;
  for (const match of source.matchAll(INLINE_PATTERN)) {
    const start = match.index ?? 0;
    if (start > cursor) nodes.push(source.slice(cursor, start));
    const token = match[0];
    cursor = start + token.length;
    if (token.startsWith('`')) {
      nodes.push(<code key={key++}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith('![')) {
      const alt = token.slice(2, token.indexOf(']('));
      if (alt) nodes.push(alt);
    } else if (token.startsWith('[')) {
      const label = token.slice(1, token.indexOf(']('));
      nodes.push(<Fragment key={key++}>{renderInline(label)}</Fragment>);
    } else if (token.startsWith('**') || token.startsWith('__')) {
      nodes.push(<strong key={key++}>{renderInline(token.slice(2, -2))}</strong>);
    } else if (token.startsWith('~~')) {
      nodes.push(<del key={key++}>{renderInline(token.slice(2, -2))}</del>);
    } else {
      nodes.push(<em key={key++}>{renderInline(token.slice(1, -1))}</em>);
    }
  }
  if (cursor < source.length) nodes.push(source.slice(cursor));
  return nodes;
}

function renderHeading(level: number, content: string, key: number): ReactNode {
  const children = renderInline(content);
  switch (level) {
    case 1: return <h1 key={key}>{children}</h1>;
    case 2: return <h2 key={key}>{children}</h2>;
    case 3: return <h3 key={key}>{children}</h3>;
    case 4: return <h4 key={key}>{children}</h4>;
    case 5: return <h5 key={key}>{children}</h5>;
    default: return <h6 key={key}>{children}</h6>;
  }
}

export function UpdateNotes({ notes }: { notes: string }) {
  const lines = notes.replace(/\r\n?/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let index = 0;
  let key = 0;

  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) { index++; continue; }

    if (line.trimStart().startsWith('```')) {
      index++;
      const codeLines: string[] = [];
      while (index < lines.length && !lines[index].trimStart().startsWith('```')) {
        codeLines.push(lines[index++]);
      }
      if (index < lines.length) index++;
      blocks.push(<pre key={key++}><code>{codeLines.join('\n')}</code></pre>);
      continue;
    }

    const heading = line.match(HEADING_PATTERN);
    if (heading) {
      blocks.push(renderHeading(heading[1].length, heading[2].trim(), key++));
      index++;
      continue;
    }

    if (RULE_PATTERN.test(line)) {
      blocks.push(<hr key={key++} />);
      index++;
      continue;
    }

    if (UNORDERED_PATTERN.test(line)) {
      const items: ReactNode[] = [];
      while (index < lines.length) {
        const match = lines[index].match(UNORDERED_PATTERN);
        if (!match) break;
        items.push(<li key={items.length}>{renderInline(match[1])}</li>);
        index++;
      }
      blocks.push(<ul key={key++}>{items}</ul>);
      continue;
    }

    if (ORDERED_PATTERN.test(line)) {
      const items: ReactNode[] = [];
      while (index < lines.length) {
        const match = lines[index].match(ORDERED_PATTERN);
        if (!match) break;
        items.push(<li key={items.length}>{renderInline(match[1])}</li>);
        index++;
      }
      blocks.push(<ol key={key++}>{items}</ol>);
      continue;
    }

    const paragraphLines: string[] = [];
    while (
      index < lines.length &&
      lines[index].trim() &&
      !lines[index].trimStart().startsWith('```') &&
      !HEADING_PATTERN.test(lines[index]) &&
      !RULE_PATTERN.test(lines[index]) &&
      !UNORDERED_PATTERN.test(lines[index]) &&
      !ORDERED_PATTERN.test(lines[index])
    ) {
      paragraphLines.push(lines[index++].trim());
    }
    blocks.push(<p key={key++}>{renderInline(paragraphLines.join(' '))}</p>);
  }

  return <div className="update-notes">{blocks}</div>;
}
