import { describe, expect, it } from "vitest";
import { openIssues, parseMention, repositoryPath } from "~/lib/domain/mentions";

describe("mentions", () => {
	it("recognise accounts, posts and repositories", () => {
		const read = (address: string) => {
			const mention = parseMention(address);
			return mention && `${mention.kind} ${mention.name} ${mention.site}`;
		};
		expect(read("https://x.com/ruth_archer")).toBe("account @ruth_archer X");
		expect(read("https://twitter.com/ruth/status/1234?s=20")).toBe("post @ruth X");
		expect(read("https://huggingface.co/ruth")).toBe("account @ruth Hugging Face");
		expect(read("https://huggingface.co/datasets/ruth/letters")).toBe("repository ruth/letters Hugging Face");
		expect(read("https://hf.co/ruth/reader-7b")).toBe("repository ruth/reader-7b Hugging Face");
		expect(read("https://github.com/ruth/letters.git")).toBe("repository ruth/letters GitHub");
	});

	it("leave every other address as it is", () => {
		for (const address of [
			"https://x.com/home", "https://x.com/ruth/likes", "https://x.com.evil.example/ruth", "https://evil.example/x.com/ruth",
			"https://user@x.com/ruth", "https://github.com/ruth/letters/issues/4", "https://huggingface.co/datasets/ruth", "https://github.com/",
			"https://huggingface.co/docs/hub", "http://x.com/ruth", "https://x.com/%40ruth", "nothing",
		]) expect(parseMention(address), address).toBeNull();
	});
});

describe("the path of a repository", () => {
	it("reads the same on every host", () => {
		for (const [address, path] of [
			["https://github.com/example-1/atlas.maps", "/example-1/atlas.maps"],
			["https://www.github.com/ruth/letters.git", "/ruth/letters"],
			["https://github.com/ruth/letters/blob/main/README.md?plain=1#top", "/ruth/letters"],
			["https://gitlab.com/archives/old/letters/-/tree/main", "/archives/old/letters"],
			["https://gitlab.example.org/ruth/letters/", "/ruth/letters"],
			["https://codeberg.org/ruth/letters/issues", "/ruth/letters"],
			["https://git.example.org/archives/old/letters/-/tree/main", "/archives/old/letters"],
			["https://git.example.org/ruth/letters.git", "/ruth/letters"],
			["https://git.sr.ht/~ruth/letters", "/~ruth/letters"],
			["https://huggingface.co/datasets/ruth/letters", "/ruth/letters"],
			["https://huggingface.co/ruth/reader-7b", "/ruth/reader-7b"],
		] as const) expect(repositoryPath(address), address).toBe(path);
	});

	it("leaves other addresses alone", () => {
		for (const address of [
			"https://github.com/ruth", "https://github.com/orgs/ruth/projects", "https://huggingface.co/docs/hub", "https://example.org/ruth/letters",
			"https://github.com.example.org/ruth/letters", "http://github.com/ruth/letters", "nothing",
			"https://git.kernel.org/pub/scm/linux/kernel/git/torvalds/linux.git", "https://gitlab.com/explore/projects", "https://codeberg.org/explore/repos",
		]) expect(repositoryPath(address), address).toBeNull();
	});

	it("finds the open tasks of a GitHub repository only", () => {
		expect(openIssues("https://github.com/Ruth/letters/blob/main/a.md")).toBe("https://github.com/Ruth/letters/issues");
		for (const other of ["https://github.com/ruth", "https://gitlab.com/ruth/letters", "https://github.com.example.org/a/b", "nothing"]) {
			expect(openIssues(other), other).toBeNull();
		}
	});
});
