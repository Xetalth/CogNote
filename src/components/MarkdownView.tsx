import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { openUrl } from "@tauri-apps/plugin-opener";

/**
 * Markdown'ı gösterir (GFM: tablo, üstü çizili, yapılacak listesi, çıplak bağlantılar). Bağlantılar uygulamanın içinde açılmaz (sayfayı bozardı);
 * yalnızca http/https adresleri varsayılan tarayıcıda açılır.
 */
export function MarkdownView({ children, className = "" }: { children: string; className?: string }) {
  return (
    <div className={className}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children: label }) => (
            <a
              href={href}
              title={href}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (href && /^https?:\/\//i.test(href)) void openUrl(href).catch(() => undefined);
              }}
            >
              {label}
            </a>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
