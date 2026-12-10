import { memo, useMemo } from 'react';
import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified, type PluggableList } from 'unified';
import { visit } from 'unist-util-visit';
import type { Root as MarkdownRoot, RootContent } from 'mdast';
import type { Root as HtmlRoot, Element, Text } from 'hast';
import { Lightbulb, BookOpen, Info, TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';

interface RichTextBlockProps {
  text?: string | null;
  emptyText?: string;
  dense?: boolean;
  className?: string;
  headingIdPrefix?: string;
  highlightQuery?: string;
}

export interface RichTextHeading {
  id: string;
  level: number;
  text: string;
  chapter?: number;
}

export function extractDisplayText(text: string) {
  const trimmed = text.trim();
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && 'content' in parsed) {
      const content = (parsed as { content?: unknown }).content;
      if (typeof content === 'string') return content;
    }
  } catch { /* Legacy lectures may contain plain Markdown. */ }
  return trimmed;
}

function normalizeRichText(text: string) {
  const content = extractDisplayText(text);
  // Decode old, fully escaped Markdown only. Normal Markdown can contain
  // literal Python escapes (\\n, \\r) that must remain unchanged inside code.
  if (!content.includes('\n') && /\\n(?:\\n|#{1,6} |[-*] |```)/.test(content)) {
    return content.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\\r/g, '\n');
  }
  return content;
}

function nodeText(node: RootContent): string {
  if ('value' in node) return node.value;
  if ('children' in node) return node.children.map((child) => nodeText(child as RootContent)).join('');
  return '';
}

function headingId(prefix: string, offset?: number) {
  return `${prefix}-${offset ?? 0}`;
}

export function extractRichTextHeadings(text?: string | null, prefix = 'heading'): RichTextHeading[] {
  if (!text?.trim()) return [];
  const tree = unified().use(remarkParse).parse(normalizeRichText(text));
  const headings: RichTextHeading[] = [];
  let chapter = 0;
  visit(tree, 'heading', (node) => {
    headings.push({ id: headingId(prefix, node.position?.start.offset), level: node.depth, text: nodeText(node), chapter: node.depth <= 2 ? ++chapter : undefined });
  });
  return headings;
}

function remarkLecture({ prefix }: { prefix?: string }) {
  return (tree: MarkdownRoot) => {
    visit(tree, 'heading', (node) => {
      if (prefix) {
        node.data = { ...node.data, hProperties: { id: headingId(prefix, node.position?.start.offset) } };
      }
    });
    visit(tree, 'blockquote', (node) => {
      const paragraph = node.children[0];
      const first = paragraph?.type === 'paragraph' ? paragraph.children[0] : undefined;
      if (first?.type !== 'text') return;
      const marker = first.value.match(/^\[!(NOTE|TIP|WARNING|EXAMPLE)\]\s*/i);
      if (!marker) return;
      first.value = first.value.slice(marker[0].length);
      node.data = { ...node.data, hProperties: { 'data-callout': marker[1].toLowerCase() } };
    });
  };
}

function rehypeSearch({ query }: { query?: string }) {
  return (tree: HtmlRoot) => {
    const search = query?.trim().toLowerCase();
    if (!search) return;
    visit(tree, 'text', (node: Text, index, parent) => {
      if (index === undefined || !parent || !node.value.toLowerCase().includes(search)) return;
      const parts: (Text | Element)[] = [];
      let cursor = 0;
      let match = node.value.toLowerCase().indexOf(search);
      while (match !== -1) {
        if (match > cursor) parts.push({ type: 'text', value: node.value.slice(cursor, match) });
        parts.push({ type: 'element', tagName: 'mark', properties: { 'data-search-hit': 'true' },
          children: [{ type: 'text', value: node.value.slice(match, match + search.length) }] });
        cursor = match + search.length;
        match = node.value.toLowerCase().indexOf(search, cursor);
      }
      if (cursor < node.value.length) parts.push({ type: 'text', value: node.value.slice(cursor) });
      parent.children.splice(index, 1, ...parts);
      return index + parts.length;
    });
  };
}

const components: Components = {
  blockquote({ node, children }) {
    const kind = String(node?.properties?.['data-callout'] ?? '');
    const Icon = kind === 'example' ? BookOpen : kind === 'warning' ? TriangleAlert : kind === 'tip' ? Lightbulb : Info;
    return <blockquote data-callout={kind || undefined}>
      {kind && <Icon className="rich-callout-icon" aria-hidden="true" />}
      <div>{children}</div>
    </blockquote>;
  },
  table({ children }) {
    return <div className="rich-table-wrap" role="region" aria-label="Table" tabIndex={0}><table>{children}</table></div>;
  },
  a({ href, children }) {
    return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
  },
};

export const RichTextBlock = memo(function RichTextBlock({
  text, emptyText = 'No content available', dense = false, className, headingIdPrefix, highlightQuery,
}: RichTextBlockProps) {
  const content = useMemo(() => text?.trim() ? normalizeRichText(text) : '', [text]);
  const remarkPlugins = useMemo(() => [remarkGfm, [remarkLecture, { prefix: headingIdPrefix }]] as PluggableList, [headingIdPrefix]);
  const rehypePlugins = useMemo(() => [[rehypeSearch, { query: highlightQuery }]] as PluggableList, [highlightQuery]);
  if (!content) return <p className="text-sm text-muted-foreground">{emptyText}</p>;
  return <div className={cn('rich-text', dense && 'rich-text-dense', className)}>
    <Markdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} components={components} skipHtml>{content}</Markdown>
  </div>;
});
