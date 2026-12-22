import { memo, useRef, useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import type { Nodes, Root } from 'mdast';
import { safeSourceUrl } from '../web-search-contract';
import { Check, Copy } from '../icons';
import { useIsMobileUI } from '../mobile-ui-v3/context';
import { replyParts } from '../sensitive-content';
import { SensitiveContent } from './SensitiveContent';
import { useCopy } from '../workspace-language';
import 'katex/dist/katex.min.css';

function displayStandaloneMath() {
  return (tree: Root, file: { toString(): string }) => {
    const lines = file.toString().split(/\r?\n/u);
    function visit(node: Nodes) {
      if (node.type === 'inlineMath' && node.position) {
        const { start, end } = node.position;
        const line = lines[start.line - 1];
        if (line && start.line === end.line && line.trim() === line.slice(start.column - 1, end.column - 1)
            && line.trim().startsWith('$$')) {
          node.data = { ...node.data, hProperties: { className: ['language-math', 'math-display'] } };
        }
      }
      if ('children' in node) for (const child of node.children) visit(child);
    }
    visit(tree);
  };
}

const languageLabels: Record<string, string> = {
  js: 'JavaScript', javascript: 'JavaScript', jsx: 'JSX', ts: 'TypeScript', typescript: 'TypeScript',
  tsx: 'TSX', py: 'Python', python: 'Python', sh: 'Shell', bash: 'Bash', shell: 'Shell',
  html: 'HTML', css: 'CSS', xml: 'XML', json: 'JSON', sql: 'SQL', yaml: 'YAML', yml: 'YAML',
  cpp: 'C++', csharp: 'C#', cs: 'C#',
};

/** Phones have no easy way to select a whole block, so the installed app offers a copy button. */
function CopyCode() {
  const t = useCopy();
  const mobile = useIsMobileUI();
  const button = useRef<HTMLButtonElement>(null);
  const [copied, setCopied] = useState(false);
  if (!mobile) return null;
  return <button type="button" ref={button} aria-label={t(copied ? 'Copied' : 'Copy code')} onClick={() => {
    const code = button.current?.closest('.code-block')?.querySelector('pre')?.textContent ?? '';
    void navigator.clipboard.writeText(code).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }).catch(() => undefined);
  }}>{copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}</button>;
}

const components: Components = {
  table({ node, ...props }) {
    const t = useCopy();
    return <div className="markdown-table-scroll" role="region" aria-label={t('Comparison or data table')} tabIndex={0}><table {...props} /></div>;
  },
  a({ node, children, href, ...props }) {
    const url = typeof children === 'string' && /^Source (?:[1-9]|10)$/u.test(children) && safeSourceUrl(href);
    return url
      ? <a href={url} className="source-citation" target="_blank" rel="noopener noreferrer" title={new URL(url).hostname}>{children}</a>
      : <a href={href} {...props}>{children}</a>;
  },
  pre({ node, children }) {
    const code = node?.children.find((child) => child.type === 'element' && child.tagName === 'code');
    const classes = code?.type === 'element' ? code.properties.className : undefined;
    const language = (Array.isArray(classes) ? classes : [classes])
      .find((name): name is string => typeof name === 'string' && name.startsWith('language-'))
      ?.slice('language-'.length);
    return (
      <figure className="code-block">
        <figcaption>{language ? languageLabels[language] ?? language : 'Code'}<CopyCode /></figcaption>
        <pre>{children}</pre>
      </figure>
    );
  },
};

function Markdown({ text, streaming = false }: { text: string; streaming?: boolean }) {
  return (
    <div className="markdown-content">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath, displayStandaloneMath]}
        rehypePlugins={[
          [rehypeKatex, { trust: false, maxSize: 20, maxExpand: 100 }],
          ...(streaming ? [] : [rehypeHighlight]),
        ]}
        components={components}
        disallowedElements={['img']}
        skipHtml
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

function ReplyMarkdown({ text, streaming }: { text: string; streaming?: boolean }) {
  return replyParts(text).map((part, index) => part.covered
    ? <SensitiveContent key={index}>{part.text && <Markdown text={part.text} streaming={streaming} />}</SensitiveContent>
    : <Markdown key={index} text={part.text} streaming={streaming} />);
}

export default memo(ReplyMarkdown);
