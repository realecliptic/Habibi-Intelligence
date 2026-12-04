import ReactMarkdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import type { Nodes, Root } from 'mdast';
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

export default function ReplyMarkdown({ text }: { text: string }) {
  return (
    <div className="markdown-content">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath, displayStandaloneMath]}
        rehypePlugins={[[rehypeKatex, { trust: false, maxSize: 20, maxExpand: 100 }]]}
        disallowedElements={['img']}
        skipHtml
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
