import { useState, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import remarkGfm from 'remark-gfm'
import { Check, Copy, Eye } from 'lucide-react'
import { parseChart } from '@shared/chartSpec'
import { asLocalUrl } from '@shared/preview'
import { alignNumberColumns } from '../lib/tableAlign'
import { Chart } from './Chart'
import { usePreviewActions } from './previewContext'
import { MESSAGE_ACTION } from './ui/chip'

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    await navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <button type="button" onClick={copy} aria-label={copied ? 'Copied' : label} className={MESSAGE_ACTION}>
      {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
      <span>{copied ? 'Copied' : label}</span>
    </button>
  )
}

function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (node && typeof node === 'object' && 'props' in node) {
    return textOf((node.props as { children?: ReactNode }).children)
  }
  return ''
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const { showHtml } = usePreviewActions()
  const code = Array.isArray(children) ? children[0] : children
  const className = (code as { props?: { className?: string } })?.props?.className ?? ''
  const language = /language-(\w+)/.exec(className)?.[1] ?? 'text'
  const source = textOf(children).replace(/\n$/, '')
  const isPage = language === 'html' && /<\w+/.test(source)
  // A chart block is drawn. While it is still being written it is not JSON yet, so it shows as the code it is; one that is whole but
  // wrong shows as code too, with what is wrong with it, so nothing Code Puppy wrote ever goes missing.
  const drawn = language === 'chart' ? parseChart(source) : null
  if (drawn?.ok) return <Chart chart={drawn.chart} />
  const problem = drawn && !drawn.ok && !drawn.syntax ? drawn.reason : null
  return (
    <div className="not-prose my-4 overflow-hidden rounded-xl border border-line bg-surface">
      <div className="flex items-center justify-between border-b border-line px-3 py-1">
        <span className="font-mono text-xs text-muted">{language}</span>
        <span className="flex items-center gap-1">
          {isPage && (
            <button type="button" onClick={() => showHtml(source)} className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted hover:bg-raised hover:text-ink">
              <Eye size={14} aria-hidden />
              <span>Preview</span>
            </button>
          )}
          <CopyButton text={source} />
        </span>
      </div>
      <pre className="selectable overflow-x-auto p-4 font-mono text-[13px] leading-relaxed">{children}</pre>
      {problem && <p className="border-t border-line px-3 py-2 text-xs text-muted">Could not draw this as a chart: {problem}</p>}
    </div>
  )
}

/** Links to a local dev server open in the preview panel; everything else leaves the app as before. */
function MessageLink({ href, children }: { href?: string; children?: ReactNode }) {
  const { showUrl } = usePreviewActions()
  const local = href ? asLocalUrl(href) : null
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      onClick={
        local
          ? (event) => {
              event.preventDefault()
              showUrl(local)
            }
          : undefined
      }
    >
      {children}
    </a>
  )
}

/** A table that scrolls sideways inside its own card when it is wider than the chat, and can be scrolled from the keyboard. */
function ScrollTable({ children }: { children?: ReactNode }) {
  return (
    <div role="region" aria-label="Table" tabIndex={0} className="my-4 overflow-x-auto rounded-xl border border-line">
      <table>{children}</table>
    </div>
  )
}

export function Markdown({ text }: { text: string }) {
  return (
    <div className="prose prose-neutral max-w-none text-[15px] leading-7">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, alignNumberColumns]}
        rehypePlugins={[[rehypeHighlight, { detect: true, ignoreMissing: true }]]}
        components={{
          pre: CodeBlock,
          a: MessageLink,
          table: ScrollTable,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  )
}
