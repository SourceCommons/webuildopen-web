import { Marked, type MarkedToken, type Token } from "marked";
import { withoutBrackets } from "./rich-text";

// Underline has no standard Markdown delimiter. Accept ++text++ and the exact
// <u> pair, including nested emphasis. Code spans and fences stay literal.
const parser = new Marked({
	gfm: true, breaks: true,
	extensions: [{
		name: "underline", level: "inline",
		start: source => source.search(/\+\+|<u>/),
		tokenizer(source) {
			const match = /^(?:\+\+(?!\s)([\s\S]+?)(?<!\s)\+\+|<u>([\s\S]+?)<\/u>)/.exec(source);
			if (!match) return;
			return { type: "underline", raw: match[0], tokens: this.lexer.inlineTokens(match[1] ?? match[2] ?? "") };
		},
	}],
});

export type MarkdownToken = MarkedToken | { type: "underline"; raw: string; tokens: Token[] };

export function markdownTokens(source: string): Token[] {
	try {
		return parser.lexer(source);
	} catch {
		// Even malformed or excessively nested input should remain readable.
		return [{ type: "text", raw: source, text: source }];
	}
}

function words(tokens: Token[], depth = 0): string {
	return tokens.map(entry => {
		const token = entry as MarkdownToken;
		if (depth > 24) return token.raw;
		switch (token.type) {
			case "space": case "br": return token.raw;
			case "def": case "hr": return "";
			case "code": case "codespan": case "escape": case "image": return token.text;
			case "list": return words(token.items, depth + 1);
			case "list_item": return words(token.tokens, depth + 1) + "\n";
			case "text": if (!token.tokens) return withoutBrackets(token.text);
		}
		return "tokens" in token && token.tokens ? words(token.tokens, depth + 1) : token.raw;
	}).join("");
}

/** Plain labels for search engines, feed readers and share images. */
export function markdownText(source: string): string {
	return words(markdownTokens(source)).trim();
}
