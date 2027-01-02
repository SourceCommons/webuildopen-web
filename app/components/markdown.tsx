import type { Token } from "marked";
import { markdownTokens, type MarkdownToken } from "~/lib/views/markdown";
import { Fragment, type ReactNode } from "react";
import type { ItemFields } from "~/lib/domain/types";
import { parseHttpsUrl } from "~/lib/domain/urls";
import type { ItemRef } from "~/lib/views/present";
import { asListMarkdown, lookupIn, resolve } from "~/lib/views/rich-text";
import { WebLink } from "./shell";
import { RichText } from "./items";

interface MarkdownOptions {
	names?: (readonly [string, ItemRef])[];
	lang?: string;
	seen?: Set<string>;
}

/** Only the description gets the introductory type size. An overview is ordinary text. */
export function PageDescription({ text: { summary, body }, lead, ...options }: MarkdownOptions & {
	text: Pick<ItemFields, "summary" | "body">;
	lead?: string;
}) {
	return <>
		{summary && <Markdown value={summary} lead={lead} {...options} />}
		{body && body !== summary && <Markdown value={body} {...options} />}
	</>;
}

/** Only render known elements. Never insert raw HTML or load a third-party image. */
export function Markdown({ value, names = [], lang, seen, list, lead, linkLabel }: MarkdownOptions & {
	value: string;
	list?: boolean;
	linkLabel?: boolean;
	lead?: string;
}) {
	const lookup = lookupIn(names);
	const source = list ? asListMarkdown(value) : value;
	const blocks = markdownTokens(source);

	function render(tokens: Token[], depth = 0, label = false, bold?: string): ReactNode {
		return tokens.map((entry, index) => {
			const token = entry as MarkdownToken;
			const first = depth === 0 && index === 0;
			const language = depth === 0 ? lang : undefined;
			const nested = (children: Token[]) => render(children, depth + 1, label);
			function element(): ReactNode {
				if (depth > 24) return token.raw;
				switch (token.type) {
					case "space": case "def": return null;
					case "paragraph": return linkLabel ? render(token.tokens, depth + 1, true) : <p lang={language} className={first && lead ? "lead" : undefined}>{render(token.tokens, depth + 1, false, first ? lead : undefined)}</p>;
					// Only the site creates headings. Keep the words at the size of the surrounding text.
					case "heading": return <p lang={language}><strong>{nested(token.tokens)}</strong></p>
					case "br": return <br />;
					case "hr": return <hr />;
					case "strong": return <strong>{nested(token.tokens)}</strong>;
					case "em": return <em>{nested(token.tokens)}</em>;
					case "del": return <del>{nested(token.tokens)}</del>;
					case "underline": return <u>{nested(token.tokens)}</u>;
					case "blockquote": return <blockquote lang={language}>{nested(token.tokens)}</blockquote>;
					case "code": return <pre lang={language}><code>{token.text}</code></pre>;
					case "codespan": return <code>{token.text}</code>;
					case "list": return token.ordered
						? <ol className="list" lang={language} start={Number(token.start)}>{nested(token.items)}</ol>
						: <ul className="list" lang={language}>{nested(token.items)}</ul>;
					case "list_item": return <li className={token.task ? "task" : undefined}>{nested(token.tokens)}</li>;
					case "checkbox": return token.checked ? "☑ " : "☐ ";
					case "table": return <p lang={language}>{token.raw}</p>;
					case "link": {
						const href = /^(?:#|\/(?![/\\\s]))/.test(token.href) ? token.href : parseHttpsUrl(token.href);
						if (!href || label) return render(token.tokens, depth + 1, true);
						if (token.text === token.href && href.startsWith("https:")) return <RichText segments={[{ kind: "url", href }]} />;
						return <WebLink href={href}>{render(token.tokens, depth + 1, true)}</WebLink>;
					}
					case "text":
						if (token.tokens) return nested(token.tokens);
						return label ? token.text : <RichText segments={resolve(token.text, lookup)} seen={seen}
							bold={index === 0 ? bold : undefined} />;
					case "image": case "escape": return token.text;
					default: return token.raw;
				}
			}
			return <Fragment key={index}>{element()}</Fragment>;
		});
	}
	return render(blocks, 0, linkLabel);
}
